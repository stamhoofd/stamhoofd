import { SimpleError } from '@stamhoofd/common-errors';
import { BelcotaxApiLogAction } from '@stamhoofd/models';
import type { CallbackParamsType, Client, GrantBody, GrantExtras, TokenSet } from 'openid-client';
import { custom, errors, generators } from 'openid-client';

import { BelcotaxClientKeys } from './BelcotaxClientKeys.js';
import { BelcotaxConfig, BelcotaxScopes } from './BelcotaxConfig.js';
import type { BelcotaxLogContext } from './BelcotaxHttp.js';
import { BelcotaxHttp } from './BelcotaxHttp.js';

export type BelcotaxTokenSet = {
    accessToken: string;
    accessTokenExpiresAt: Date;
    refreshToken: string;
    refreshTokenValidUntil: Date;
};

export type BelcotaxIdTokenClaims = {
    companyNumber: string;
    representativeName: string;
};

export type BelcotaxAuthorization = {
    state: string;
    nonce: string;
    codeVerifier: string;
};

/**
 * FOD returns no lifetime for the refresh token (Keycloak does, as refresh_expires_in). It is
 * documented as 7 days (§3.1.3).
 */
export const BelcotaxRefreshTokenLifetime = 7 * 24 * 60 * 60 * 1000;

/**
 * Margin so we never present a refresh token that is about to expire as valid
 */
const refreshTokenMargin = 10 * 60 * 1000;

export class BelcotaxTokenError extends SimpleError {
    fodError: string | null = null;
}

/**
 * OpenID Connect client for the authorization server of FOD Financiën, following "How to access
 * FPS Finances's APIs using the OIDC flow" (15/04/2026).
 */
export class BelcotaxOidcClient {
    static createAuthorization(): BelcotaxAuthorization {
        return {
            state: generators.state(),
            nonce: generators.nonce(),
            codeVerifier: generators.codeVerifier(),
        };
    }

    static async getAuthorizationUrl(
        { state, nonce, codeVerifier }: BelcotaxAuthorization,
        companyNumber: string,
    ): Promise<URL> {
        const issuer = await BelcotaxConfig.getIssuer();
        const client = new issuer.Client({ client_id: BelcotaxConfig.clientId });

        return new URL(
            client.authorizationUrl({
                response_type: 'code',
                scope: BelcotaxScopes.join(' '),
                redirect_uri: BelcotaxConfig.redirectUri,
                state,
                nonce,
                code_challenge_method: 'S256',
                code_challenge: generators.codeChallenge(codeVerifier),
                // Not the claims request of OpenID Connect, but what FOD documents. Keycloak ignores
                // it. A string, because the type only allows the standard claims.
                claims: JSON.stringify({ ecb: companyNumber }),
            }),
        );
    }

    /**
     * Exchanges the code of the callback for tokens, and validates the response and the ID token
     */
    static async completeLogin(
        context: BelcotaxLogContext,
        parameters: CallbackParamsType,
        { state, nonce, codeVerifier }: BelcotaxAuthorization,
    ): Promise<{ tokens: BelcotaxTokenSet; claims: BelcotaxIdTokenClaims }> {
        const client = await this.getClient(context, BelcotaxApiLogAction.TokenExchange);
        const tokenSet = await this.validate(() =>
            client.callback(
                BelcotaxConfig.redirectUri,
                parameters,
                { response_type: 'code', state, nonce, code_verifier: codeVerifier },
                this.getAssertionExtras(client),
            ),
        );

        return { tokens: this.getTokens(tokenSet), claims: this.getClaims(tokenSet) };
    }

    /**
     * Refresh tokens are single use, so `store` receives the new tokens before the ID token is
     * validated: if that fails, the connection has to keep working.
     */
    static async refresh(
        context: BelcotaxLogContext,
        refreshToken: string,
        store: (tokens: BelcotaxTokenSet) => Promise<void>,
    ): Promise<{ tokens: BelcotaxTokenSet; claims: BelcotaxIdTokenClaims | null }> {
        const client = await this.getClient(context, BelcotaxApiLogAction.TokenRefresh, store);
        const tokenSet = await this.validate(() =>
            client.refresh(refreshToken, this.getAssertionExtras(client)),
        );

        return {
            tokens: this.getTokens(tokenSet),
            claims: tokenSet.id_token ? this.getClaims(tokenSet) : null,
        };
    }

    /**
     * Client that logs its token request, and passes the tokens to `onTokens` as soon as FOD
     * returned them
     */
    private static async getClient(
        context: BelcotaxLogContext,
        action: BelcotaxApiLogAction,
        onTokens?: (tokens: BelcotaxTokenSet) => Promise<void>,
    ): Promise<Client> {
        const issuer = await BelcotaxConfig.getIssuer();
        const jwk = await BelcotaxClientKeys.getPrivateJwk();

        class LoggedClient extends issuer.Client {
            async grant(body: GrantBody, extras?: GrantExtras) {
                const tokenSet = await BelcotaxOidcClient.logTokenRequest(
                    context,
                    action,
                    issuer.metadata.token_endpoint ?? '',
                    () => super.grant(body, extras),
                );
                await onTokens?.(BelcotaxOidcClient.getTokens(tokenSet));
                return tokenSet;
            }
        }

        const client = new LoggedClient(
            {
                client_id: BelcotaxConfig.clientId,
                token_endpoint_auth_method: 'private_key_jwt',
                token_endpoint_auth_signing_alg: BelcotaxClientKeys.alg,
                id_token_signed_response_alg: 'RS256',
            },
            // Copied, because openid-client has the types of an older jose
            { keys: [{ ...jwk }] },
        );
        client[custom.clock_tolerance] = 60;
        client[custom.http_options] = () => ({ timeout: BelcotaxHttp.timeout });
        return client;
    }

    /**
     * FOD wants the token endpoint as the audience of the client assertion (§4.3.1.1), instead of
     * the issuer
     */
    private static getAssertionExtras(client: Client) {
        return { clientAssertionPayload: { aud: client.issuer.metadata.token_endpoint } };
    }

    private static async logTokenRequest(
        context: BelcotaxLogContext,
        action: BelcotaxApiLogAction,
        url: string,
        send: () => Promise<TokenSet>,
    ): Promise<TokenSet> {
        const start = Date.now();
        const log = async (result: { statusCode: number | null; error: string | null }) => {
            await BelcotaxHttp.log(context, {
                action,
                method: 'POST',
                url,
                statusCode: result.statusCode,
                success: result.error === null,
                error: result.error,
                durationMs: Date.now() - start,
            });
        };

        let tokenSet: TokenSet;
        try {
            tokenSet = await send();
        } catch (e) {
            const reason = e instanceof Error ? e.message : String(e);
            const statusCode = getStatusCode(e);
            await log({ statusCode, error: reason });

            if (e instanceof errors.OPError) {
                const error = new BelcotaxTokenError({
                    code: 'belcotax_token_error',
                    message: 'FOD Financiën refused the token request: ' + reason,
                    human: $t(
                        'FOD Financiën weigerde de aanmelding. Probeer opnieuw te verbinden.',
                    ),
                    statusCode: 400,
                });
                error.fodError = e.error ?? null;
                throw error;
            }
            if (statusCode !== null) {
                throw this.invalidResponseError('Unreadable token response: ' + reason);
            }
            throw new SimpleError({
                code: 'belcotax_unreachable',
                message: 'Could not reach FOD Financiën: ' + reason,
                human: $t('FOD Financiën is niet bereikbaar. Probeer het later opnieuw.'),
                statusCode: 503,
            });
        }

        await log({ statusCode: 200, error: null });
        return tokenSet;
    }

    private static async validate(run: () => Promise<TokenSet>): Promise<TokenSet> {
        try {
            return await run();
        } catch (e) {
            // The token request itself already throws a readable error
            if (e instanceof errors.RPError || e instanceof errors.OPError) {
                throw this.invalidResponseError(e.message);
            }
            throw e;
        }
    }

    private static getTokens(tokenSet: TokenSet): BelcotaxTokenSet {
        if (!tokenSet.access_token || !tokenSet.refresh_token) {
            throw this.invalidResponseError('No access or refresh token returned');
        }

        const expiresIn =
            tokenSet.expires_at !== undefined && tokenSet.expires_in ? tokenSet.expires_in : 299;
        const refreshLifetime =
            typeof tokenSet.refresh_expires_in === 'number' && tokenSet.refresh_expires_in > 0
                ? tokenSet.refresh_expires_in * 1000
                : BelcotaxRefreshTokenLifetime;

        return {
            accessToken: tokenSet.access_token,
            // A little shorter than the server says, so they don't expire on the way
            accessTokenExpiresAt: new Date(Date.now() + Math.max(0, expiresIn - 30) * 1000),
            refreshToken: tokenSet.refresh_token,
            refreshTokenValidUntil: new Date(Date.now() + refreshLifetime - refreshTokenMargin),
        };
    }

    /**
     * The company the ID token was issued for (§4.3.3.3)
     */
    private static getClaims(tokenSet: TokenSet): BelcotaxIdTokenClaims {
        const claims = tokenSet.claims();
        const companyNumber =
            typeof claims.customerEcb === 'string' ? claims.customerEcb.replace(/\D+/g, '') : '';
        if (!companyNumber) {
            throw this.invalidResponseError('The ID token has no customerEcb');
        }

        const representativeName = [claims.customerFirstname, claims.customerName]
            .filter((p): p is string => typeof p === 'string' && p.length > 0)
            .join(' ');

        return { companyNumber, representativeName };
    }

    private static invalidResponseError(reason: string) {
        return new SimpleError({
            code: 'belcotax_invalid_response',
            message: 'Invalid response from FOD Financiën: ' + reason,
            human: $t('FOD Financiën gaf een onverwacht antwoord. Probeer het later opnieuw.'),
            statusCode: 502,
        });
    }
}

/**
 * openid-client adds the response to its errors, also to those of an unreadable body
 */
function getStatusCode(e: unknown): number | null {
    if (e instanceof Error && 'response' in e) {
        const response = e.response as { statusCode?: number } | undefined;
        return response?.statusCode ?? null;
    }
    return null;
}
