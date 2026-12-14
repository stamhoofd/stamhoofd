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
import {
    BelcotaxFeatureFlag,
    getBelcotaxCompanyNumber,
} from '@stamhoofd/structures/belcotax/BelcotaxConnection.js';
import type { BelcotaxConnectRequest } from '@stamhoofd/structures/belcotax/BelcotaxConnectRequest.js';

import { Context } from '../../../helpers/Context.js';
import { BelcotaxDeveloperReport } from '../BelcotaxDeveloperReport.js';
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

        if (!(await Context.checkFeatureFlag(BelcotaxFeatureFlag))) {
            throw new SimpleError({
                code: 'not_available',
                message: 'The Belcotax API is not enabled',
                human: $t('De koppeling met Belcotax is nog niet beschikbaar.'),
                statusCode: 400,
            });
        }

        return { organization, user };
    }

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

        const authorization = await BelcotaxOidcClient.createAuthorization(companyNumber);

        const login = new BelcotaxOidcLogin();
        login.state = authorization.state;
        login.nonce = authorization.nonce;
        login.codeVerifier = authorization.codeVerifier;
        login.organizationId = organization?.id ?? null;
        login.companyNumber = companyNumber;
        login.userId = user.id;
        login.redirectUri = request.redirectUri;
        login.spaState = request.spaState;
        login.expiresAt = new Date(Date.now() + loginLifetime);
        await login.save();

        const url = new URL(authorization.url);
        await BelcotaxHttp.log(
            { organizationId: login.organizationId, companyNumber, userId: user.id },
            {
                action: BelcotaxApiLogAction.Authorize,
                method: 'GET',
                url: url.origin + url.pathname,
                success: true,
            },
        );

        return authorization.url;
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
     * dashboard, with the result or a human readable reason in the URL.
     */
    static async handleCallback(query: BelcotaxCallbackQuery): Promise<Response<undefined>> {
        const login = await BelcotaxOidcLogin.consume(query.state ?? '');

        if (!login) {
            await BelcotaxHttp.log(
                { organizationId: null, companyNumber: null },
                {
                    action: BelcotaxApiLogAction.Callback,
                    method: 'GET',
                    url: BelcotaxConfig.redirectUri,
                    success: false,
                    error: 'Unknown, expired or used state',
                },
            );
            return this.redirect(
                'https://' + STAMHOOFD.domains.dashboard,
                null,
                $t(
                    'Deze aanmelding is verlopen of werd al gebruikt. Probeer opnieuw te verbinden.',
                ),
            );
        }

        const context: BelcotaxLogContext = {
            organizationId: login.organizationId,
            companyNumber: login.companyNumber,
            userId: login.userId,
        };

        try {
            const connection = await this.completeAuthorization(login, context, query);
            await BelcotaxHttp.log(
                { ...context, connectionId: connection.id },
                {
                    action: BelcotaxApiLogAction.Callback,
                    method: 'GET',
                    url: BelcotaxConfig.redirectUri,
                    success: true,
                    representativeName: connection.representativeName,
                },
            );
            return this.redirect(login.redirectUri, login.spaState, null);
        } catch (e) {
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
                action: BelcotaxApiLogAction.Callback,
                method: 'GET',
                url: BelcotaxConfig.redirectUri,
                success: false,
                error: reason,
            });
            return this.redirect(login.redirectUri, login.spaState, message);
        }
    }

    private static async completeAuthorization(
        login: BelcotaxOidcLogin,
        context: BelcotaxLogContext,
        query: BelcotaxCallbackQuery,
    ): Promise<BelcotaxConnection> {
        if (query.error) {
            throw this.authorizationError(
                query.error,
                query.error_description ?? '',
                login.companyNumber,
            );
        }

        // Mix-up protection (§4.2.2.1): the response has to come from the issuer we sent the user to
        if (
            (query.iss && query.iss !== (await BelcotaxConfig.getEndpoints()).issuer) ||
            (query.client_id && query.client_id !== BelcotaxConfig.clientId)
        ) {
            throw new SimpleError({
                code: 'belcotax_invalid_callback',
                message:
                    'The callback came from another issuer or client: ' +
                    (query.iss ?? '') +
                    ' ' +
                    (query.client_id ?? ''),
                statusCode: 400,
            });
        }

        if (!query.code) {
            throw new SimpleError({
                code: 'belcotax_invalid_callback',
                message: 'Missing code',
                statusCode: 400,
            });
        }

        const tokens = await BelcotaxOidcClient.exchangeCode(
            context,
            query.code,
            login.codeVerifier,
        );
        if (!tokens.idToken) {
            throw new SimpleError({
                code: 'belcotax_invalid_id_token',
                message: 'The token response has no ID token',
                human: $t('FOD Financiën gaf een onverwacht antwoord. Probeer het later opnieuw.'),
                statusCode: 502,
            });
        }

        const claims = await BelcotaxOidcClient.verifyIdToken(tokens.idToken, {
            nonce: login.nonce,
        });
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

        const representativeName =
            claims.representativeName || ((await User.getByID(login.userId))?.name ?? '');

        return await QueueHandler.schedule(this.getQueueName(login.companyNumber), async () => {
            // A new login replaces the tokens of an existing connection for the same company
            const connection =
                (await BelcotaxConnection.getFor(login.organizationId, login.companyNumber)) ??
                new BelcotaxConnection();
            connection.organizationId = login.organizationId;
            connection.companyNumber = login.companyNumber;
            connection.userId = login.userId;
            connection.representativeName = representativeName;
            connection.connectedAt = new Date();
            this.storeTokens(connection, tokens);
            await connection.save();
            return connection;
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
                    'FOD Financiën weigerde de verbinding: je bent volgens de KBO geen wettelijk vertegenwoordiger van onderneming {kbo}. Er werd niets gewijzigd. Je kan het bestand voor Belcotax nog altijd downloaden en zelf opladen.',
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

    private static redirect(redirectUri: string, spaState: string | null, error: string | null) {
        const url = new URL(redirectUri);
        url.searchParams.set('belcotax_result', error ? 'error' : 'connected');
        if (error) {
            url.searchParams.set('belcotax_error', error);
        }
        if (spaState) {
            url.searchParams.set('belcotax_state', spaState);
        }
        const response = new Response(undefined);
        response.status = 302;
        response.headers['location'] = url.href;
        return response;
    }

    private static storeTokens(connection: BelcotaxConnection, tokens: BelcotaxTokenSet) {
        connection.refreshToken = tokens.refreshToken;
        connection.validUntil = tokens.refreshTokenValidUntil;
    }

    /**
     * Refresh tokens are single use, so two refreshes for the same company at the same time would
     * end the connection. Everything that uses a connection runs in this queue.
     */
    static getQueueName(companyNumber: string) {
        return 'belcotax-' + companyNumber;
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
        return await QueueHandler.schedule(
            this.getQueueName(connection.companyNumber),
            async () => {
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
                        if (response.status !== 401) {
                            return response;
                        }
                        // A 401 is refused before anything is processed, so sending again is safe
                        tokens = await this.refreshTokens(connection, context);
                        return await send(request);
                    },
                };

                return await handler(api);
            },
        );
    }

    private static async refreshTokens(
        connection: BelcotaxConnection,
        context: BelcotaxLogContext,
    ) {
        if (connection.hasAuthProblem || !connection.refreshToken) {
            throw this.expiredError();
        }

        let tokens: BelcotaxTokenSet;
        try {
            tokens = await BelcotaxOidcClient.refresh(context, connection.refreshToken);
        } catch (e) {
            if (
                e instanceof BelcotaxTokenError &&
                (e.fodError === 'invalid_grant' || e.fodError === 'invalid_token')
            ) {
                connection.refreshToken = null;
                await connection.save();
                throw this.expiredError();
            }
            throw e;
        }

        // Store before anything else: the old refresh token no longer works
        this.storeTokens(connection, tokens);
        await connection.save();

        if (tokens.idToken) {
            const claims = await BelcotaxOidcClient.verifyIdToken(tokens.idToken);
            if (claims.companyNumber !== connection.companyNumber) {
                throw new SimpleError({
                    code: 'belcotax_wrong_company',
                    message: `The refreshed ID token is for ${claims.companyNumber}, expected ${connection.companyNumber}`,
                    statusCode: 500,
                });
            }
        }
        return tokens;
    }
}

function formatCompanyNumber(companyNumber: string) {
    return companyNumber.replace(/^(\d{4})(\d{3})(\d{3})$/, '$1.$2.$3');
}
