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
    body: PlainObject;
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

                            let json: PlainObject;
                            try {
                                json = JSON.parse(body);
                            } catch (error) {
                                logger.emit({
                                    severityNumber: SeverityNumber.ERROR,
                                    body: 'Invalid JSON from Mollie',
                                    attributes: {
                                        errorType: errorDiagnostics(error).errorType,
                                        statusCode: response.statusCode,
                                    },
                                });

                                // invalid json
                                if (response.statusCode < 200 || response.statusCode >= 300) {
                                    if (body.length == 0) {
                                        reject(new Error('Status ' + response.statusCode));
                                        return;
                                    }
                                    reject(new Error(body));
                                    return;
                                } else {
                                    // something wrong: throw parse error
                                    reject(error);
                                    return;
                                }
                            }

                            if (response.statusCode < 200 || response.statusCode >= 300) {
                                logger.emit({
                                    severityNumber:
                                        response.statusCode >= 400 && response.statusCode < 500
                                            ? SeverityNumber.WARN
                                            : SeverityNumber.ERROR,
                                    body: 'Mollie request failed',
                                    attributes: { statusCode: response.statusCode },
                                });
                                const e = new MollieError(
                                    response.statusCode + ' ' + response.statusMessage,
                                );
                                e.body = json;
                                reject(e);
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
                logger.emit({
                    severityNumber: SeverityNumber.ERROR,
                    body: 'Mollie connection failed',
                    attributes: { errorType: errorDiagnostics(error).errorType },
                });
                reject(error);
            });

            if (method !== 'GET') {
                req.write(jsonData);
            }
            req.end();
        });
    }

    /**
     * Refresh the token itself, without generating a new token. Everyone who had the token has a new token now
     */
    async refresh(): Promise<void> {
        try {
            const data = await MollieToken.request(
                'POST',
                '/oauth2/tokens',
                {
                    grant_type: 'refresh_token',
                    refresh_token: this.refreshToken,
                },
                'urlencoded',
            );

            if (data && data.access_token && data.refresh_token) {
                // Delete token if exisitng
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
            if (e instanceof MollieError) {
                if (
                    e.body &&
                    typeof e.body === 'object' &&
                    'error' in e.body &&
                    e.body.error === 'invalid_grant'
                ) {
                    // Refresh token not valid.
                    logger.emit({
                        severityNumber: SeverityNumber.WARN,
                        body: 'Deleting Mollie Token because invalid refresh token',
                    });
                    await this.delete();

                    // Still throw
                    throw e;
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
            void reportException('backend.mollie.revoke_token', error);
            logger.emit({
                severityNumber: SeverityNumber.ERROR,
                body: 'Failed to revoke Mollie token',
                attributes: { errorType: errorDiagnostics(error).errorType },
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
            // Delete token if exisitng
            const existing = await MollieToken.where({ organizationId: organization.id });
            const token = existing[0] ?? new MollieToken();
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
