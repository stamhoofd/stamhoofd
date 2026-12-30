import { SimpleError } from '@stamhoofd/common-errors';
import { Issuer } from 'openid-client';

export type BelcotaxEnvironment = 'local' | 'acceptance' | 'production';

/**
 * From "How to access FPS Finances's APIs using the OIDC flow" (15/04/2026), §4 and §5.1, and the
 * Belcotax API documentation (03/04/2026). FOD only documents the Belcotax API URL of acceptance:
 * the production URL follows the pattern of the other APIs and can be overridden.
 */
const fodEnvironments: Record<
    Exclude<BelcotaxEnvironment, 'local'>,
    { issuer: string; apiUrl: string }
> = {
    acceptance: {
        issuer: 'https://fediamapi-a.minfin.be/sso/oauth2',
        apiUrl: 'https://wsapi-a.minfin.be/Belcotax/Bulk/OAU/v1',
    },
    production: {
        issuer: 'https://fediamapi.minfin.fgov.be/sso/oauth2',
        apiUrl: 'https://wsapi.minfin.fgov.be/Belcotax/Bulk/OAU/v1',
    },
};

/**
 * Registered for our client by FOD (registration email of 6 October 2026)
 */
export const BelcotaxScopes = ['openid', 'profile', 'belcotax-manage-api'];

/**
 * Client of the local Keycloak realm that `stam` generates
 */
export const BelcotaxLocalClientId = 'stamhoofd-belcotax';

export const BelcotaxMockApiPath = '/belcotax-mock/Belcotax/Bulk/OAU/v1';

export class BelcotaxConfig {
    private static issuers = new Map<string, Promise<Issuer>>();

    /**
     * BELCOTAX_ISSUER selects the local realm, which never runs in production. Otherwise the
     * client ID that FOD registered for us selects the FOD environment that matches this server.
     */
    static get environment(): BelcotaxEnvironment | null {
        if (STAMHOOFD.BELCOTAX_ISSUER) {
            return STAMHOOFD.environment === 'production' ? null : 'local';
        }
        if (STAMHOOFD.BELCOTAX_CLIENT_ID) {
            return STAMHOOFD.environment === 'production' ? 'production' : 'acceptance';
        }
        return null;
    }

    static get isLocal() {
        return this.environment === 'local';
    }

    static get isConfigured() {
        return this.environment !== null;
    }

    static get clientId(): string {
        if (STAMHOOFD.BELCOTAX_CLIENT_ID) {
            return STAMHOOFD.BELCOTAX_CLIENT_ID;
        }
        if (this.isLocal) {
            return BelcotaxLocalClientId;
        }
        throw this.notConfiguredError();
    }

    /**
     * FOD documents its endpoints and doesn't promise a discovery document with the same values,
     * so those are fixed. The local Keycloak has its own paths, which come from its discovery.
     */
    static async getIssuer(): Promise<Issuer> {
        const environment = this.environment;
        if (!environment) {
            throw this.notConfiguredError();
        }

        const url =
            environment === 'local'
                ? STAMHOOFD.BELCOTAX_ISSUER!
                : fodEnvironments[environment].issuer;
        // Cached because the issuer keeps the keys it downloaded
        let issuer = this.issuers.get(url);
        if (!issuer) {
            issuer =
                environment === 'local'
                    ? this.discover(url)
                    : Promise.resolve(
                          new Issuer({
                              issuer: url,
                              authorization_endpoint: url + '/authorize',
                              token_endpoint: url + '/access_token',
                              jwks_uri: url + '/connect/jwk_uri',
                          }),
                      );
            this.issuers.set(url, issuer);
        }
        return await issuer;
    }

    private static async discover(url: string): Promise<Issuer> {
        try {
            return await Issuer.discover(url);
        } catch (e) {
            this.issuers.delete(url);
            throw new SimpleError({
                code: 'belcotax_unreachable',
                message: `Discovery of ${url} failed (is \`stam sso start\` running?): ${e instanceof Error ? e.message : String(e)}`,
                human: $t('FOD Financiën is niet bereikbaar. Probeer het later opnieuw.'),
                statusCode: 503,
            });
        }
    }

    static clearCache() {
        this.issuers.clear();
    }

    /**
     * The mock of the Belcotax API is only registered for the local environment, outside production
     */
    static get servesMockApi() {
        return this.isLocal && STAMHOOFD.environment !== 'production';
    }

    static get apiUrl(): string {
        if (STAMHOOFD.BELCOTAX_API_URL) {
            return STAMHOOFD.BELCOTAX_API_URL;
        }
        const environment = this.environment;
        if (!environment) {
            throw this.notConfiguredError();
        }
        if (environment === 'local') {
            return 'https://' + STAMHOOFD.domains.api + BelcotaxMockApiPath;
        }
        return fodEnvironments[environment].apiUrl;
    }

    /**
     * Has to be registered at FOD ("Request to update information OIDC Client"), per environment.
     * One fixed URL on the API domain: the authorization code is only valid for 10 seconds, so it is
     * exchanged right here instead of after loading the dashboard.
     */
    static get redirectUri() {
        return 'https://' + STAMHOOFD.domains.api + '/oauth/belcotax';
    }

    /**
     * Same host as the redirect URI, which has to receive the cookie of the login
     */
    static get startUri() {
        return this.redirectUri + '/start';
    }

    /**
     * Has to be registered at FOD together with the redirect URI
     */
    static get ourJwksUri() {
        return 'https://' + STAMHOOFD.domains.api + '/belcotax/jwks';
    }

    static notConfiguredError() {
        return new SimpleError({
            code: 'belcotax_not_configured',
            message: 'The Belcotax API is not configured',
            human: $t('De koppeling met Belcotax is nog niet beschikbaar.'),
            statusCode: 400,
        });
    }
}
