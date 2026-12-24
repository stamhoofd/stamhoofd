import { logs, SeverityNumber } from '@opentelemetry/api';
import { column } from '@stamhoofd/node-database';
import type { PlainObject } from '@stamhoofd/common-encoding';
import { ArrayDecoder, StringDecoder } from '@stamhoofd/common-encoding';
import { errorDiagnostics, reportException, SimpleError } from '@stamhoofd/common-errors';
import { QueryableModel } from '@stamhoofd/node-sql';
import { MollieRequiredScopes } from '@stamhoofd/structures/MollieScopes.js';
import type { IncomingMessage } from 'http';
import https from 'https';

import {
    paymentProviderHttpOutcome,
    paymentProviderTransportOutcome,
    startPaymentProviderRequest,
} from '../helpers/paymentProviderRequest.js';
import type { Organization } from './Organization.js';

const logger = logs.getLogger('@stamhoofd/models');

function sleep(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/** OAuth fields checked before saving a new or rotated token. */
type TokenResponse = { access_token?: string; refresh_token?: string; scope?: unknown };

export class MollieError extends Error {
    constructor(
        readonly invalidGrant: boolean,
        readonly statusCode?: number,
    ) {
        super('Mollie request failed');
    }
}

export class MollieToken extends QueryableModel {
    static table = 'mollie_tokens';

    get id() {
        return this.organizationId;
    }

    @column({ primary: true, type: 'string' })
    organizationId!: string;

    @column({ type: 'string' })
    accessToken: string;

    @column({ type: 'string' })
    refreshToken: string;

    @column({ type: 'datetime' })
    expiresOn: Date;

    /**
     * The OAuth permissions Mollie granted this token, null when unknown.
     */
    @column({ type: 'json', decoder: new ArrayDecoder(StringDecoder), nullable: true })
    scopes: string[] | null = null;

    @column({
        type: 'datetime',
        beforeSave(old?: any) {
            if (old !== undefined) {
                return old;
            }
            const date = new Date();
            date.setMilliseconds(0);
            return date;
        },
    })
    createdAt: Date;

    static knownTokens: Map<string, MollieToken> = new Map();

    static async getTokenFor(organizationId: string) {
        const existing = this.knownTokens.get(organizationId);
        if (existing) {
            return existing;
        }
        const tokens = await MollieToken.where({ organizationId });
        if (tokens.length == 0) {
            return undefined;
        }
        this.knownTokens.set(organizationId, tokens[0]);
        return tokens[0];
    }

    async delete() {
        await super.delete();
        MollieToken.knownTokens.delete(this.organizationId);
    }

    /**
     * Required permissions this token was not granted. An unknown scope counts as missing.
     */
    get missingScopes(): string[] {
        const granted = this.scopes ?? [];
        return MollieRequiredScopes.filter((scope) => !granted.includes(scope));
    }

    /**
     * Mollie reports the granted permissions as a space separated `scope` string.
     */
    private static parseScopes(scope: unknown): string[] | null {
        if (typeof scope !== 'string') {
            return null;
        }
        return scope.split(' ').filter((s) => s.length > 0);
    }

    private static objectToQueryString(obj: Record<string, string>) {
        const str: string[] = [];

        for (const p in obj)
            // eslint-disable-next-line no-prototype-builtins
            if (obj.hasOwnProperty(p)) {
                str.push(encodeURIComponent(p) + '=' + encodeURIComponent(obj[p]));
            }
        return str.join('&');
    }

    async getAccessToken() {
        if (this.expiresOn < new Date()) {
            await this.refresh();
            await sleep(200);
        }
        return this.accessToken;
    }

    async refreshIfNeeded() {
        if (this.expiresOn < new Date()) {
            await this.refresh();
            await sleep(200);
        }
    }

    /**
     * Whether the organization revoked our access. Only a refresh can tell, and deletes the token in that case.
     */
    async refreshAndCheckRevoked(): Promise<boolean> {
        try {
            await this.refresh();
            return false;
        } catch (e) {
            return e instanceof MollieError && e.invalidGrant;
        }
    }

    /** Refresh credentials first so the authenticated call has its own request duration. */
    async authRequest<T = PlainObject>(
        method: string,
        path: string,
        data: PlainObject = {},
    ): Promise<T | undefined> {
        await this.refreshIfNeeded();
        return await MollieToken.request<T>(method, path, data, 'json', this.accessToken);
    }

    /**
     * Measure one native HTTPS attempt without recording the URL or tokens.
     */
    private static request<T = TokenResponse>(
        method: string,
        path: string,
        data: PlainObject = {},
        type: 'json' | 'urlencoded' = 'json',
        auth: string | null = null,
    ): Promise<T | undefined> {
        return new Promise((resolve, reject) => {
            let jsonData: string;
            if (type == 'json') {
                jsonData = JSON.stringify(data);
            } else {
                jsonData = this.objectToQueryString(data as Record<string, string>);
            }

            const finish = startPaymentProviderRequest('mollie');
            const req = https.request(
                {
                    hostname: 'api.mollie.com',
                    path: path,
                    method: method,
                    headers:
                        method === 'GET'
                            ? {
                                  Authorization: auth
                                      ? 'Bearer ' + auth
                                      : 'Basic ' +
                                        Buffer.from(
                                            (STAMHOOFD.MOLLIE_CLIENT_ID ?? '') +
                                                ':' +
                                                (STAMHOOFD.MOLLIE_SECRET ?? ''),
                                            'ascii',
                                        ).toString('base64'),
                              }
                            : {
                                  'Content-Type':
                                      type == 'json'
                                          ? 'application/json'
                                          : 'application/x-www-form-urlencoded',
                                  'Content-Length': Buffer.byteLength(jsonData),
                                  Authorization: auth
                                      ? 'Bearer ' + auth
                                      : 'Basic ' +
                                        Buffer.from(
                                            (STAMHOOFD.MOLLIE_CLIENT_ID ?? '') +
                                                ':' +
                                                (STAMHOOFD.MOLLIE_SECRET ?? ''),
                                            'ascii',
                                        ).toString('base64'),
                              },
                    timeout: 10000,
                },
                (response: IncomingMessage) => {
                    finish?.(paymentProviderHttpOutcome(response.statusCode ?? 0));
                    const chunks: Buffer[] = [];

                    response.on('data', (chunk: Buffer) => {
                        chunks.push(chunk);
                    });

                    response.on('end', () => {
                        try {
                            if (!response.statusCode) {
                                reject(new Error('Unexpected order of events'));
                                return;
                            }
                            const body = Buffer.concat(chunks).toString();

                            if (response.statusCode == 204) {
                                resolve(undefined);
                                return;
                            }

                            const failed = response.statusCode < 200 || response.statusCode >= 300;
                            let json: unknown;
                            try {
                                json = JSON.parse(body);
                            } catch {
                                // Parser errors can include the response body.
                                const message = failed
                                    ? 'Mollie request failed'
                                    : 'Invalid JSON from Mollie';
                                reject(
                                    Object.assign(new Error(message), {
                                        statusCode: response.statusCode,
                                    }),
                                );
                                return;
                            }

                            if (failed) {
                                if (response.statusCode >= 400 && response.statusCode < 500) {
                                    logger.emit({
                                        severityNumber: SeverityNumber.WARN,
                                        body: 'Mollie request failed',
                                        attributes: { statusCode: response.statusCode },
                                    });
                                }
                                const invalidGrant =
                                    typeof json === 'object' &&
                                    json !== null &&
                                    'error' in json &&
                                    json.error === 'invalid_grant';
                                reject(new MollieError(invalidGrant, response.statusCode));
                                return;
                            }

                            resolve(json as T);
                        } catch (error) {
                            reject(error);
                        }
                    });
                },
            );

            // use its "timeout" event to abort the request
            req.on('timeout', () => {
                finish?.('timeout');
                req.abort();
            });

            req.on('error', (error) => {
                finish?.(paymentProviderTransportOutcome(error));
                reject(error);
            });

            if (method !== 'GET') {
                req.write(jsonData);
            }
            req.end();
        });
    }

    private async getStored(): Promise<MollieToken | undefined> {
        return (await MollieToken.where({ organizationId: this.organizationId }))[0];
    }

    /**
     * Only deletes the given credentials, because the organization can connect again at any moment.
     */
    private async deleteCredentials(refreshToken: string): Promise<boolean> {
        const { affectedRows } = await MollieToken.delete()
            .where('organizationId', this.organizationId)
            .where('refreshToken', refreshToken);
        MollieToken.knownTokens.delete(this.organizationId);
        return affectedRows > 0;
    }

    /**
     * The organization connected again since this object was loaded, so its own credentials are outdated.
     */
    private async useCredentialsOf(stored: MollieToken): Promise<void> {
        this.refreshToken = stored.refreshToken;
        this.accessToken = stored.accessToken;
        this.scopes = stored.scopes;
        this.expiresOn = stored.expiresOn;
        MollieToken.knownTokens.set(this.organizationId, stored);
        await this.refreshIfNeeded();
    }

    /**
     * Refresh the token itself, without generating a new token. Everyone who had the token has a new token now
     */
    async refresh(): Promise<void> {
        const sentRefreshToken = this.refreshToken;
        try {
            const data = await MollieToken.request(
                'POST',
                '/oauth2/tokens',
                {
                    grant_type: 'refresh_token',
                    refresh_token: sentRefreshToken,
                },
                'urlencoded',
            );

            if (data && data.access_token && data.refresh_token) {
                const stored = await this.getStored();
                if (stored && stored.refreshToken !== this.refreshToken) {
                    return await this.useCredentialsOf(stored);
                }
                if (!stored) {
                    MollieToken.knownTokens.delete(this.organizationId);
                    throw new SimpleError({
                        code: 'mollie_disconnected',
                        message: 'Mollie was disconnected during the refresh',
                    });
                }
                this.refreshToken = data.refresh_token;
                this.accessToken = data.access_token;
                this.scopes = MollieToken.parseScopes(data.scope) ?? this.scopes;
                this.expiresOn = new Date(new Date().getTime() + 3600 * 1000 - 60 * 1000);
                await this.save();

                // Update shared tokens if this object was fetched directly
                MollieToken.knownTokens.set(this.organizationId, this);
                return;
            }
            throw new SimpleError({ code: '', message: 'Something went wrong in the response' });
        } catch (e) {
            if (e instanceof MollieError && e.invalidGrant) {
                if (this.refreshToken !== sentRefreshToken) {
                    // Another request refreshed this token in the meantime
                    return;
                }
                const isDeleted = await this.deleteCredentials(sentRefreshToken);
                const stored = await this.getStored();
                if (stored) {
                    return await this.useCredentialsOf(stored);
                }
                // Another request that was refused can already have deleted it
                if (isDeleted) {
                    logger.emit({
                        severityNumber: SeverityNumber.WARN,
                        body: 'Deleted Mollie Token because of an invalid refresh token',
                    });
                }
            }
            throw e;
        }
    }

    /**
     * Refresh the token itself, without generating a new token. Everyone who had the token has a new token now
     */
    async revoke(): Promise<void> {
        try {
            await MollieToken.request(
                'DELETE',
                '/oauth2/tokens',
                {
                    token_type_hint: 'refresh_token',
                    token: this.refreshToken,
                },
                'urlencoded',
            );
        } catch (error) {
            const { errorType, status: statusCode } = errorDiagnostics(error);
            void reportException({
                error,
                boundary: 'backend.mollie.revoke_token',
                logger,
                body: 'Failed to revoke Mollie token',
                attributes: { errorType, statusCode },
            });
        }
        await this.delete();
    }

    /**
     * Refresh the token itself, without generating a new token. Everyone who had the token has a new token now
     */
    static async create(organization: Organization, code: string): Promise<MollieToken> {
        const data = await MollieToken.request(
            'POST',
            '/oauth2/tokens',
            {
                grant_type: 'authorization_code',
                code: code,
            },
            'urlencoded',
        );

        if (data && data.access_token && data.refresh_token) {
            // Not an update: a refused refresh of the old token can delete that row before it is updated
            await MollieToken.delete().where('organizationId', organization.id);
            const token = new MollieToken();
            token.organizationId = organization.id;
            token.refreshToken = data.refresh_token;
            token.accessToken = data.access_token;
            token.scopes = MollieToken.parseScopes(data.scope);
            token.expiresOn = new Date(new Date().getTime() + 3600 * 1000 - 60 * 1000);
            await token.save();

            this.knownTokens.set(organization.id, token);

            return token;
        }
        throw new SimpleError({ code: '', message: 'Something went wrong in the response' });
    }

    /** Fetch the dashboard link for the authenticated Mollie account. */
    async getOnboardingLink(): Promise<string> {
        const response = await this.authRequest<{ _links: { dashboard: { href: string } } }>(
            'GET',
            '/v2/onboarding/me',
        );
        if (!response) throw new Error('Missing Mollie onboarding response');
        return response._links.dashboard.href ?? '';
    }
}
