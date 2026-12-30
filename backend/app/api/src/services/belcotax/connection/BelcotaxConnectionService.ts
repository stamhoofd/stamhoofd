import { logs, SeverityNumber } from '@opentelemetry/api';
import {
    errorDiagnostics,
    isSimpleError,
    isSimpleErrors,
    SimpleError,
} from '@stamhoofd/common-errors';
import { Response } from '@stamhoofd/node-endpoints';
import type { DocumentTemplate, Organization } from '@stamhoofd/models';
import {
    BelcotaxApiLogAction,
    BelcotaxConnection,
    BelcotaxOidcLogin,
    User,
} from '@stamhoofd/models';
import { QueueHandler } from '@stamhoofd/queues';
import { FiscalOrganiser } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { getBelcotaxCompanyNumber } from '@stamhoofd/structures/belcotax/BelcotaxConnection.js';
import type { BelcotaxConnectRequest } from '@stamhoofd/structures/belcotax/BelcotaxConnectRequest.js';
import { randomBytes } from 'node:crypto';

import { Context } from '../../../helpers/Context.js';
import type { ObjectWithHeaders } from '../../../helpers/CookieHelper.js';
import { CookieHelper } from '../../../helpers/CookieHelper.js';
import { BelcotaxDeveloperReport } from '../BelcotaxDeveloperReport.js';
import { isBelcotaxEnabled } from '../isBelcotaxEnabled.js';
import { BelcotaxConfig } from './BelcotaxConfig.js';
import type { BelcotaxHttpResponse, BelcotaxLogContext } from './BelcotaxHttp.js';
import { BelcotaxHttp } from './BelcotaxHttp.js';
import type { BelcotaxTokenSet } from './BelcotaxOidcClient.js';
import { BelcotaxOidcClient, BelcotaxTokenError } from './BelcotaxOidcClient.js';

const logger = logs.getLogger('@stamhoofd/backend');

export type BelcotaxCallbackQuery = {
    code?: string;
    state?: string;
    iss?: string;
    client_id?: string;
    error?: string;
    error_description?: string;
};

export type BelcotaxApi = {
    /**
     * Calls the Belcotax API with a valid access token, relative to its base URL
     */
    request(request: {
        method: string;
        path: string;
        headers?: Record<string, string>;
        body?: string | FormData;
        timeout?: number;
    }): Promise<BelcotaxHttpResponse>;
};

/**
 * Time a legal representative has to log in at FOD Financiën and come back
 */
const loginLifetime = 15 * 60 * 1000;

/**
 * The dashboard opens the link right away. Short, so it is hard to have someone else open it.
 */
const startLifetime = 60 * 1000;

export class BelcotaxConnectionService {
    /**
     * Full access to manage the documents of the organization, or full platform access for a
     * connection of the platform (when there is no organization)
     */
    static async authenticate() {
        const organization = await Context.setOptionalOrganizationScope();
        const { user } = await Context.authenticate();

        const allowed = organization
            ? await Context.auth.canManageDocuments(organization.id, PermissionLevel.Full)
            : Context.auth.hasPlatformFullAccess();
        if (!allowed) {
            throw Context.auth.error();
        }

        if (!(await isBelcotaxEnabled(organization))) {
            throw new SimpleError({
                code: 'not_available',
                message: 'The Belcotax API is not enabled',
                human: $t('De koppeling met Belcotax is nog niet beschikbaar.'),
                statusCode: 400,
            });
        }

        return { organization, user };
    }

    /**
     * Returns the link that sends the browser to FOD, see `handleStart`
     */
    static async startConnect(
        organization: Organization | null,
        user: User,
        request: BelcotaxConnectRequest,
    ): Promise<string> {
        if (!BelcotaxConfig.isConfigured) {
            throw BelcotaxConfig.notConfiguredError();
        }

        const companyNumber = this.getCompanyNumber(organization, request);
        this.validateRedirectUri(request.redirectUri);

        if (request.spaState.length < 10 || request.spaState.length > 255) {
            throw new SimpleError({
                code: 'invalid_state',
                message: 'Invalid state',
                statusCode: 400,
            });
        }

        const authorization = BelcotaxOidcClient.createAuthorization();

        const login = new BelcotaxOidcLogin();
        login.state = authorization.state;
        login.nonce = authorization.nonce;
        login.codeVerifier = authorization.codeVerifier;
        login.organizationId = organization?.id ?? null;
        login.companyNumber = companyNumber;
        login.userId = user.id;
        login.redirectUri = request.redirectUri;
        login.spaState = request.spaState;
        login.startTicket = randomBytes(32).toString('base64url');
        login.expiresAt = new Date(Date.now() + startLifetime);
        await login.save();

        const url = new URL(BelcotaxConfig.startUri);
        url.searchParams.set('ticket', login.startTicket);
        return url.href;
    }

    /**
     * The dashboard opened the link of `startConnect`. Remembers the browser in a cookie, so
     * `handleCallback` only accepts the same one, and sends it to FOD.
     */
    static async handleStart(ticket: string): Promise<Response<undefined>> {
        const login = await BelcotaxOidcLogin.getByStartTicket(ticket);
        const browserKey = randomBytes(32).toString('base64url');
        const expiresAt = new Date(Date.now() + loginLifetime);

        if (!login || !(await login.start(browserKey, expiresAt))) {
            return this.redirectUnusableLogin(login);
        }

        const context: BelcotaxLogContext = {
            organizationId: login.organizationId,
            companyNumber: login.companyNumber,
            userId: login.userId,
        };

        let url: URL;
        try {
            url = await BelcotaxOidcClient.getAuthorizationUrl(login, login.companyNumber);
        } catch (e) {
            return await this.handleLoginError(e, login, context, {
                action: BelcotaxApiLogAction.Authorize,
                url: BelcotaxConfig.startUri,
            });
        }
        await BelcotaxHttp.log(context, {
            action: BelcotaxApiLogAction.Authorize,
            method: 'GET',
            url: url.origin + url.pathname,
            success: true,
        });

        const response = new Response(undefined);
        response.status = 302;
        response.headers['location'] = url.href;
        this.setLoginCookie(response, login, browserKey, expiresAt);
        return response;
    }

    /**
     * Every login has its own cookie, because several can be open in other tabs. The prefix stops
     * other subdomains from setting it, and requires these options.
     */
    private static getLoginCookieName(login: BelcotaxOidcLogin) {
        return '__Host-belcotax-login-' + login.id;
    }

    private static setLoginCookie(
        response: Response<undefined>,
        login: BelcotaxOidcLogin,
        value: string,
        expires: Date,
    ) {
        CookieHelper.setCookie(response, this.getLoginCookieName(login), value, {
            httpOnly: true,
            secure: true,
            path: '/',
            // FOD returns with a normal link from another site, which strict would not allow
            sameSite: 'lax',
            expires,
        });
    }

    /**
     * An organization picks one of its companies. The platform has no list of companies, so it
     * names the KBO number itself.
     */
    private static getCompanyNumber(
        organization: Organization | null,
        request: BelcotaxConnectRequest,
    ): string {
        let companyNumber: string | null;
        if (organization) {
            const company = request.companyId
                ? organization.meta.companies.find((c) => c.id === request.companyId)
                : undefined;
            if (!company || request.companyNumber !== null) {
                throw new SimpleError({
                    code: 'invalid_field',
                    message: 'Unknown company',
                    field: 'companyId',
                    statusCode: 400,
                });
            }
            companyNumber = getBelcotaxCompanyNumber(company);
        } else {
            if (request.companyId !== null) {
                throw new SimpleError({
                    code: 'invalid_field',
                    message: 'The platform has no companies, pass companyNumber instead',
                    field: 'companyId',
                    statusCode: 400,
                });
            }
            companyNumber = getBelcotaxCompanyNumber({ companyNumber: request.companyNumber });
        }

        if (!companyNumber) {
            throw new SimpleError({
                code: 'belcotax_missing_company_number',
                message: 'The company has no valid KBO number',
                human: $t(
                    'Enkel een onderneming met een geldig ondernemingsnummer kan verbinden met Belcotax.',
                ),
                field: organization ? 'companyId' : 'companyNumber',
                statusCode: 400,
            });
        }
        return companyNumber;
    }

    private static validateRedirectUri(uri: string) {
        let parsed: URL | null = null;
        try {
            parsed = new URL(uri);
        } catch {
            // handled below
        }

        const hosts = [STAMHOOFD.domains.dashboard, STAMHOOFD.domains.admin].filter(
            (host): host is string => !!host,
        );
        if (
            !parsed ||
            uri.length > 1024 ||
            parsed.protocol !== 'https:' ||
            !hosts.includes(parsed.host)
        ) {
            throw new SimpleError({
                code: 'invalid_redirect_uri',
                message: 'Invalid redirect uri',
                field: 'redirectUri',
                statusCode: 400,
            });
        }
    }

    /**
     * The browser of the legal representative returns here from FOD. Always redirects back to the
     * dashboard, with a key to complete the connection or a human readable reason in the URL.
     */
    static async handleCallback(
        query: BelcotaxCallbackQuery,
        request: ObjectWithHeaders,
    ): Promise<Response<undefined>> {
        const login = await BelcotaxOidcLogin.getByState(query.state ?? '');

        if (!login || !(await login.claim())) {
            await BelcotaxHttp.log(
                {
                    organizationId: login?.organizationId ?? null,
                    companyNumber: login?.companyNumber ?? null,
                    userId: login?.userId,
                },
                {
                    action: BelcotaxApiLogAction.Callback,
                    method: 'GET',
                    url: BelcotaxConfig.redirectUri,
                    success: false,
                    error: 'Unknown, expired or used state',
                },
            );
            return this.redirectUnusableLogin(login);
        }

        const context: BelcotaxLogContext = {
            organizationId: login.organizationId,
            companyNumber: login.companyNumber,
            userId: login.userId,
        };

        try {
            // After the login is claimed, so the code can't be used in the right browser either
            const cookie = CookieHelper.getCookie(request, this.getLoginCookieName(login));
            if (!login.browserKey || cookie !== login.browserKey) {
                throw new SimpleError({
                    code: 'belcotax_other_browser',
                    message: 'The login came back in another browser than the one that started it',
                    human: $t(
                        'Je aanmelding bij FOD Financiën kwam terug in een andere browser dan waarin je begon. Probeer opnieuw te verbinden en blijf in dezelfde browser.',
                    ),
                    statusCode: 400,
                });
            }

            const completionKey = await this.completeAuthorization(login, context, query);
            await BelcotaxHttp.log(context, {
                action: BelcotaxApiLogAction.Callback,
                method: 'GET',
                url: BelcotaxConfig.redirectUri,
                success: true,
                representativeName: login.representativeName,
            });
            const response = this.redirect(login.redirectUri, login.spaState, { completionKey });
            this.setLoginCookie(response, login, '', new Date(0));
            return response;
        } catch (e) {
            return await this.handleLoginError(e, login, context, {
                action: BelcotaxApiLogAction.Callback,
                url: BelcotaxConfig.redirectUri,
            });
        }
    }

    private static redirectUnusableLogin(login: BelcotaxOidcLogin | null) {
        return this.redirect(
            login?.redirectUri ?? 'https://' + STAMHOOFD.domains.dashboard,
            login?.spaState ?? null,
            { error: this.unusableLoginError().getHuman() },
        );
    }

    /**
     * Logs why a login failed and returns the browser to the dashboard with a readable reason
     */
    private static async handleLoginError(
        e: unknown,
        login: BelcotaxOidcLogin,
        context: BelcotaxLogContext,
        request: { action: BelcotaxApiLogAction; url: string },
    ): Promise<Response<undefined>> {
        const expected = isSimpleError(e) || isSimpleErrors(e);
        const message = expected
            ? e.getHuman()
            : $t('Er ging iets mis bij het verbinden met Belcotax. Probeer het later opnieuw.');
        const reason = e instanceof Error ? e.message : String(e);
        if (expected) {
            // A refusal such as another company or no consent: the user sees why
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'Belcotax connection failed',
                attributes: { errorType: errorDiagnostics(e).errorType },
            });
        } else {
            await BelcotaxDeveloperReport.report(
                'verbinden mislukt door een onverwachte fout',
                { organizationId: login.organizationId },
                [BelcotaxDeveloperReport.describeError(e)],
            );
        }
        await BelcotaxHttp.log(context, {
            action: request.action,
            method: 'GET',
            url: request.url,
            success: false,
            error: reason,
        });
        return this.redirect(login.redirectUri, login.spaState, { error: message });
    }

    /**
     * FOD's code expires after 10 seconds, so it is exchanged before the dashboard loads. Returns
     * the key to complete the login with.
     */
    private static async completeAuthorization(
        login: BelcotaxOidcLogin,
        context: BelcotaxLogContext,
        query: BelcotaxCallbackQuery,
    ): Promise<string> {
        if (query.error) {
            throw this.authorizationError(
                query.error,
                query.error_description ?? '',
                login.companyNumber,
            );
        }

        // Mix-up protection (§4.2.2.1), together with the issuer that completeLogin checks
        if (query.client_id && query.client_id !== BelcotaxConfig.clientId) {
            throw new SimpleError({
                code: 'belcotax_invalid_callback',
                message: 'The callback came for another client: ' + query.client_id,
                statusCode: 400,
            });
        }

        const { tokens, claims } = await BelcotaxOidcClient.completeLogin(
            context,
            { code: query.code, state: query.state, iss: query.iss },
            login,
        );
        if (claims.companyNumber !== login.companyNumber) {
            throw new SimpleError({
                code: 'belcotax_wrong_company',
                message: `The ID token is for ${claims.companyNumber}, expected ${login.companyNumber}`,
                human: $t(
                    'Je meldde je bij FOD Financiën aan voor onderneming {received}. In #platform staat echter {expected}. Er werd niets gewijzigd. Probeer het opnieuw en selecteer de juiste onderneming of wijzig het nummer in #platform.',
                    {
                        received: formatCompanyNumber(claims.companyNumber),
                        expected: formatCompanyNumber(login.companyNumber),
                    },
                ),
                statusCode: 400,
            });
        }

        const completionKey = randomBytes(32).toString('base64url');
        login.representativeName =
            claims.representativeName || ((await User.getByID(login.userId))?.name ?? '');
        login.refreshToken = tokens.refreshToken;
        login.validUntil = tokens.refreshTokenValidUntil;
        login.completionKey = completionKey;
        // Logging in at FOD can take almost all of the time
        login.expiresAt = new Date(Date.now() + loginLifetime);
        await login.save();
        return completionKey;
    }

    /**
     * Turns a login that came back from FOD into a connection. Only for the user who started it:
     * otherwise an administrator could send the login to a representative of another company and
     * get the connection of that company.
     */
    static async completeConnect(
        organization: Organization | null,
        user: User,
        completionKey: string,
    ): Promise<BelcotaxConnection> {
        const login = await BelcotaxOidcLogin.complete(completionKey, {
            userId: user.id,
            organizationId: organization?.id ?? null,
        });
        const { refreshToken, validUntil } = login ?? {};
        if (!login || !refreshToken || !validUntil) {
            throw this.unusableLoginError();
        }

        const connection = await QueueHandler.schedule({
            ...this.getQueue(login.companyNumber),
            handler: async () => {
                // A new login replaces the tokens of an existing connection for the same company
                const connection =
                    (await BelcotaxConnection.getFor(login.organizationId, login.companyNumber)) ??
                    new BelcotaxConnection();
                connection.organizationId = login.organizationId;
                connection.companyNumber = login.companyNumber;
                connection.userId = login.userId;
                connection.representativeName = login.representativeName ?? '';
                connection.connectedAt = new Date();
                connection.refreshToken = refreshToken;
                connection.validUntil = validUntil;
                await connection.save();
                return connection;
            },
        });

        await BelcotaxHttp.log(
            {
                organizationId: connection.organizationId,
                companyNumber: connection.companyNumber,
                connectionId: connection.id,
                userId: user.id,
            },
            {
                action: BelcotaxApiLogAction.Connect,
                method: 'POST',
                url: 'https://' + STAMHOOFD.domains.api + '/belcotax/connect/complete',
                success: true,
                representativeName: connection.representativeName,
            },
        );
        return connection;
    }

    private static unusableLoginError() {
        return new SimpleError({
            code: 'belcotax_unusable_login',
            message: 'The login is unknown, expired, used or started by another user',
            human: $t(
                'Deze aanmelding is verlopen, werd al gebruikt of werd door iemand anders gestart. Probeer opnieuw te verbinden.',
            ),
            statusCode: 400,
        });
    }

    private static authorizationError(error: string, description: string, companyNumber: string) {
        const kbo = formatCompanyNumber(companyNumber);
        if (error === 'access_denied') {
            return new SimpleError({
                code: 'belcotax_access_denied',
                message: `FOD Financiën: ${error} ${description}`,
                human: $t(
                    'Er werd geen toestemming gegeven bij FOD Financiën. Er werd niets gewijzigd.',
                ),
                statusCode: 400,
            });
        }
        if (/no rights/i.test(description)) {
            return new SimpleError({
                code: 'belcotax_not_representative',
                message: `FOD Financiën: ${error} ${description}`,
                human: $t(
                    'FOD Financiën weigerde de verbinding: je bent volgens de KBO geen wettelijk vertegenwoordiger van onderneming {kbo}. Er werd niets gewijzigd. Een wettelijk vertegenwoordiger moet zelf verbinden, met een eigen account in #platform.',
                    { kbo },
                ),
                statusCode: 400,
            });
        }
        return new SimpleError({
            code: 'belcotax_authorization_error',
            message: `FOD Financiën: ${error} ${description}`,
            human: $t('FOD Financiën weigerde de verbinding ({reason}). Er werd niets gewijzigd.', {
                reason: description || error,
            }),
            statusCode: 400,
        });
    }

    private static redirect(
        redirectUri: string,
        spaState: string | null,
        result: { completionKey: string } | { error: string },
    ) {
        const url = new URL(redirectUri);
        if ('error' in result) {
            url.searchParams.set('belcotax_result', 'error');
            url.searchParams.set('belcotax_error', result.error);
        } else {
            url.searchParams.set('belcotax_result', 'approved');
            url.searchParams.set('belcotax_key', result.completionKey);
        }
        if (spaState) {
            url.searchParams.set('belcotax_state', spaState);
        }
        const response = new Response(undefined);
        response.status = 302;
        response.headers['location'] = url.href;
        return response;
    }

    /**
     * Refresh tokens are single use, so two refreshes for the same company at the same time would
     * end the connection. Everything that uses a connection runs in this queue.
     */
    private static getQueue(companyNumber: string) {
        return { queue: 'belcotax-connection', id: companyNumber };
    }

    /**
     * The connection that sends the documents of a fiscal template, if it still works. Without company number on the
     * template, that is the connection of the platform.
     */
    static async requireWorkingConnection(template: DocumentTemplate) {
        const connection = await BelcotaxConnection.getForTemplate(template);
        if (connection && !connection.hasAuthProblem) {
            return connection;
        }

        const given = FiscalOrganiser.getCompanyNumber(template.settings.fieldAnswers);
        if (!given) {
            throw new SimpleError({
                code: 'belcotax_connection_required',
                message: 'The platform has no working Belcotax connection',
                human: $t(
                    'Het platform is nog niet (of niet meer) gekoppeld met Belcotax. Vraag een beheerder van het platform om dit in orde te brengen.',
                ),
                statusCode: 400,
            });
        }
        const companyNumber = getBelcotaxCompanyNumber({ companyNumber: given });
        throw new SimpleError({
            code: 'belcotax_connection_required',
            message: `No working Belcotax connection for ${companyNumber ?? 'an invalid company number'}`,
            human: companyNumber
                ? $t(
                      'Je onderneming ({companyNumber}) is nog niet (of niet meer) gekoppeld met Belcotax. Koppel ze bij Instellingen > Belcotax.',
                      { companyNumber: formatCompanyNumber(companyNumber) },
                  )
                : $t('Het ondernemingsnummer van de organisator is ongeldig.'),
            statusCode: 400,
        });
    }

    static expiredError() {
        return new SimpleError({
            code: 'belcotax_connection_expired',
            message: 'The Belcotax connection expired',
            human: $t(
                'De verbinding met Belcotax is verlopen. Een wettelijk vertegenwoordiger moet opnieuw aanmelden.',
            ),
            statusCode: 400,
        });
    }

    /**
     * Refreshes the tokens (which extends the connection with 7 days) and runs the handler with an
     * API client. Besides actions, only the nightly run keeps a connection alive, for templates that still change.
     */
    static async run<T>(
        connection: BelcotaxConnection,
        handler: (api: BelcotaxApi) => Promise<T>,
        options: { userId?: string | null } = {},
    ): Promise<T> {
        return await QueueHandler.schedule({
            ...this.getQueue(connection.companyNumber),
            handler: async () => {
                await connection.refresh();
                const context: BelcotaxLogContext = {
                    organizationId: connection.organizationId,
                    companyNumber: connection.companyNumber,
                    connectionId: connection.id,
                    userId: options.userId ?? null,
                };

                let tokens = await this.refreshTokens(connection, context);

                const send = async (request: Parameters<BelcotaxApi['request']>[0]) => {
                    return await BelcotaxHttp.request(context, BelcotaxApiLogAction.ApiCall, {
                        method: request.method,
                        url: BelcotaxConfig.apiUrl + request.path,
                        headers: {
                            ...request.headers,
                            Authorization: 'Bearer ' + tokens.accessToken,
                        },
                        body: request.body,
                        timeout: request.timeout,
                    });
                };

                const api: BelcotaxApi = {
                    request: async (request) => {
                        if (tokens.accessTokenExpiresAt < new Date()) {
                            tokens = await this.refreshTokens(connection, context);
                        }
                        const response = await send(request);
                        if (!isAccessTokenRefused(response)) {
                            return response;
                        }
                        // Refused before anything is processed, so sending again is safe
                        tokens = await this.refreshTokens(connection, context);
                        return await send(request);
                    },
                };

                return await handler(api);
            },
        });
    }

    private static async refreshTokens(
        connection: BelcotaxConnection,
        context: BelcotaxLogContext,
    ): Promise<BelcotaxTokenSet> {
        if (connection.hasAuthProblem || !connection.refreshToken) {
            throw this.expiredError();
        }

        let result: Awaited<ReturnType<typeof BelcotaxOidcClient.refresh>>;
        try {
            result = await BelcotaxOidcClient.refresh(
                context,
                connection.refreshToken,
                async (tokens) => {
                    connection.refreshToken = tokens.refreshToken;
                    connection.validUntil = tokens.refreshTokenValidUntil;
                    await connection.save();
                },
            );
        } catch (e) {
            if (
                e instanceof BelcotaxTokenError &&
                (e.fodError === 'invalid_grant' || e.fodError === 'invalid_token')
            ) {
                // Another server can have stored a newer token in the meantime: that one has to stay
                const refused = connection.refreshToken;
                const { changedRows } = await BelcotaxConnection.update()
                    .set('refreshToken', null)
                    .where('id', connection.id)
                    .where('refreshToken', refused)
                    .update();
                await connection.refresh();
                if (changedRows === 0 && connection.refreshToken !== refused) {
                    return await this.refreshTokens(connection, context);
                }
                throw this.expiredError();
            }
            throw e;
        }

        const { tokens, claims } = result;
        if (claims && claims.companyNumber !== connection.companyNumber) {
            throw new SimpleError({
                code: 'belcotax_wrong_company',
                message: `The refreshed ID token is for ${claims.companyNumber}, expected ${connection.companyNumber}`,
                statusCode: 500,
            });
        }
        return tokens;
    }
}

/**
 * The gateway of FOD answers a 403 with this code for an expired access token, instead of a 401
 */
function isAccessTokenRefused({ status, json }: BelcotaxHttpResponse) {
    return (
        status === 401 ||
        (status === 403 &&
            (json as { code?: unknown } | null)?.code === 'InboundAuthorizationFailure')
    );
}

function formatCompanyNumber(companyNumber: string) {
    return companyNumber.replace(/^(\d{4})(\d{3})(\d{3})$/, '$1.$2.$3');
}
