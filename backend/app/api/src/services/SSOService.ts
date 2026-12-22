import { logs, SeverityNumber } from '@opentelemetry/api';
import type { DecodedRequest } from '@stamhoofd/node-endpoints';
import { Response } from '@stamhoofd/node-endpoints';
import {
    errorDiagnostics,
    isSimpleError,
    isSimpleErrors,
    reportException,
    shouldReportError,
    SimpleError,
} from '@stamhoofd/common-errors';
import { Organization, Platform, Token, User, Webshop } from '@stamhoofd/models';
import type { SessionMetaData, StartOpenIDFlowStruct } from '@stamhoofd/structures';
import {
    getAppHost,
    LoginMethod,
    LoginProviderType,
    OpenIDClientConfiguration,
    SessionClientType,
    SessionLoginMethod,
    Token as TokenStruct,
} from '@stamhoofd/structures';
import crypto from 'crypto';
import { generators, Issuer } from 'openid-client';
import { Context } from '../helpers/Context.js';
import { USER_EMAIL_PATTERN } from '../helpers/UserEmailPattern.js';

import type { ObjectWithHeaders } from '../helpers/CookieHelper.js';
import { CookieHelper } from '../helpers/CookieHelper.js';
import { TwoFactorHelper } from '../helpers/TwoFactorHelper.js';
import { SessionService } from './SessionService.js';

const logger = logs.getLogger('@stamhoofd/backend');

async function randomBytes(size: number): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        crypto.randomBytes(size, (err: Error | null, buf: Buffer) => {
            if (err) {
                reject(err);
                return;
            }
            resolve(buf);
        });
    });
}

type SSOSessionContext = {
    expires: Date;
    code_verifier: string;
    state: string;
    nonce: string;
    redirectUri: string;
    spaState: string;
    providerType: LoginProviderType;
    organizationId?: string | null;
    clientType: SessionClientType;
    sessionMetaData?: SessionMetaData;

    /**
     * Link this method to this existing user and don't create a new token
     */
    userId?: string | null;

    /**
     * The session (access token) that has to count as freshly authenticated again once the
     * provider confirms the identity of `userId`. Only set for a reauthentication flow.
     */
    reauthenticateAccessToken?: string | null;
};

export class SSOAuthToken {
    validUntil: Date;
    token: string;
    userId: string;

    /**
     * The session this token was requested with, so a reauthentication can mark it fresh
     * again. Null for API users and other sessionless callers.
     */
    accessToken: string | null = null;
}

export class SSOService {
    provider: LoginProviderType;
    platform: Platform;
    organization: Organization | null;

    static sessionStorage = new Map<string, SSOSessionContext>();

    /**
     * Maps auth token to user id + expiry information
     */
    static authTokens = new Map<string, SSOAuthToken>();

    constructor(data: {
        provider: LoginProviderType;
        platform: Platform;
        organization?: Organization | null;
    }) {
        this.provider = data.provider;
        this.platform = data.platform;
        this.organization = data.organization ?? null;

        if (STAMHOOFD.userMode === 'platform' && this.organization) {
            throw new Error('SSO provided by organization disabled in platform mode');
        }
    }

    static async clearExpiredTokensOrFromUser(userId: string | null = null) {
        const d = new Date();
        for (const [key, value] of this.authTokens) {
            if (value.userId === userId || value.validUntil < d) {
                this.authTokens.delete(key);
            }
        }
    }

    static async createToken(sessionToken: Token | null = null) {
        if (!Context.user) {
            throw new SimpleError({
                code: 'invalid_user',
                message: 'Not signed in',
                statusCode: 401,
            });
        }

        const token = new SSOAuthToken();
        token.validUntil = new Date(Date.now() + 1000 * 60 * 5);
        token.token = (await randomBytes(192)).toString('base64').toUpperCase();
        token.userId = Context.user.id;
        token.accessToken = sessionToken?.accessToken ?? null;

        await this.clearExpiredTokensOrFromUser(token.userId);
        this.authTokens.set(token.token, token);

        return token.token;
    }

    static async validateToken(token: string) {
        const authToken = this.authTokens.get(token);
        if (!authToken || authToken.validUntil < new Date()) {
            this.authTokens.delete(token);
            throw new SimpleError({
                code: 'invalid_token',
                message: 'Invalid token',
                statusCode: 401,
            });
        }
        this.authTokens.delete(token);
        return authToken;
    }

    /**
     * This is the redirectUri we'll use towards the provider - but we store a different internal redirectUri in the session to allow more flexibility
     * with the multiple domains we can redirect to.
     */
    get externalRedirectUri() {
        if (this.configuration.redirectUri) {
            return this.configuration.redirectUri;
        }
        // todo: we might need a special url for the app here

        if (!this.organization) {
            return 'https://' + STAMHOOFD.domains.api + '/openid/callback';
        }
        return 'https://' + this.organization.id + '.' + STAMHOOFD.domains.api + '/openid/callback';
    }

    get defaultRedirectUri() {
        // Host should match correctly
        let redirectUri = 'https://' + STAMHOOFD.domains.dashboard;

        if (this.organization) {
            redirectUri = 'https://' + getAppHost('registration', this.organization, true);
        }
        return redirectUri;
    }

    static async fromContext(provider: LoginProviderType, options: { validate?: boolean } = {}) {
        const organization = Context.organization;
        const platform = await Platform.getForEditing();

        const service = new SSOService({ provider, platform, organization });
        if (options.validate ?? false) {
            service.validateConfiguration();
        }

        return service;
    }

    get configuration() {
        let configuration: OpenIDClientConfiguration | null = null;

        if (this.provider === LoginProviderType.SSO) {
            if (this.organization) {
                configuration =
                    this.organization.serverMeta.ssoConfiguration ??
                    OpenIDClientConfiguration.create({});
            } else {
                configuration =
                    this.platform.serverConfig.ssoConfiguration ??
                    OpenIDClientConfiguration.create({});
            }
        } else if (this.provider === LoginProviderType.Google) {
            if (this.organization) {
                // Not supported yet
                configuration = null;
            } else {
                configuration =
                    this.platform.serverConfig.googleConfiguration ??
                    OpenIDClientConfiguration.create({});
            }
        }

        if (!configuration) {
            throw new SimpleError({
                code: 'invalid_client',
                message: 'SSO not configured',
                statusCode: 400,
            });
        }
        return configuration;
    }

    get loginConfiguration() {
        const loginMethods = this.organization
            ? this.organization.meta.loginMethods
            : this.platform.config.loginMethods;

        const loginConfiguration = loginMethods.get(this.provider as unknown as LoginMethod);
        if (!loginConfiguration) {
            throw new SimpleError({
                code: 'invalid_client',
                message: 'SSO not configured (correctly)',
                statusCode: 400,
            });
        }

        return loginConfiguration;
    }

    validateConfiguration() {
        // Trigger getters to validate both server and login method configuration.
        void this.configuration;
        void this.loginConfiguration;
    }

    validateEmail(email: string) {
        // Validate configuration
        const loginConfiguration = this.loginConfiguration;

        if (!loginConfiguration.isEnabledForEmail(email)) {
            throw new SimpleError({
                code: 'invalid_user',
                message: 'User not allowed to use this login method',
                human: $t('%Fz'),
                statusCode: 400,
            });
        }
    }

    /**
     * Whether a user with this email address can log in with a password.
     * Same rules as the password grant in CreateTokenEndpoint.
     */
    isPasswordLoginAllowed(email: string) {
        if (STAMHOOFD.userMode !== 'platform') {
            return true;
        }

        const config = this.platform.config.loginMethods.get(LoginMethod.Password);
        if (!config) {
            return false;
        }
        return config.isEnabledForEmail(email);
    }

    async setConfiguration(configuration: OpenIDClientConfiguration) {
        if (this.provider === LoginProviderType.SSO) {
            if (this.organization) {
                this.organization.serverMeta.ssoConfiguration = configuration;
                await this.validateClientConfiguration();
                await this.organization.save();
                return;
            } else {
                this.platform.serverConfig.ssoConfiguration = configuration;
                await this.validateClientConfiguration();
                await this.platform.save();
                return;
            }
        } else if (this.provider === LoginProviderType.Google) {
            if (!this.organization) {
                this.platform.serverConfig.googleConfiguration = configuration;
                await this.validateClientConfiguration();
                await this.platform.save();
                return;
            }
        }

        throw new SimpleError({
            code: 'invalid_client',
            message: 'SSO not supported here',
            statusCode: 400,
        });
    }

    async validateClientConfiguration() {
        try {
            await this.getClient();
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            throw new SimpleError({
                code: 'invalid_sso_configuration',
                message: 'Failed to validate SSO configuration: ' + message,
                human: $t('%1Xe', { message }),
                statusCode: 400,
            });
        }
    }

    async getClient() {
        const issuer = await Issuer.discover(this.configuration.issuer);
        const client = new issuer.Client({
            client_id: this.configuration.clientId,
            client_secret: this.configuration.clientSecret,
            redirect_uris: [this.externalRedirectUri],
            response_types: ['code'],
        });

        // Todo: in the future we can add a cache here

        return client;
    }

    static async storeSession(response: Response<any>, data: SSOSessionContext) {
        const sessionId = (await randomBytes(192)).toString('base64');

        // Delete expired sessions
        for (const [key, value] of this.sessionStorage) {
            if (value.expires < new Date()) {
                this.sessionStorage.delete(key);
            }
        }

        this.sessionStorage.set(sessionId, data);

        // Store
        CookieHelper.setCookie(response, 'oid_session_id', sessionId, {
            httpOnly: true,
            secure: STAMHOOFD.environment !== 'development',
            expires: data.expires,
        });
    }

    static getSession(request: ObjectWithHeaders): SSOSessionContext | null {
        const sessionId = CookieHelper.getCookie(request, 'oid_session_id');
        if (!sessionId) {
            return null;
        }

        const session = this.sessionStorage.get(sessionId);
        if (!session) {
            return null;
        }

        if (session.expires < new Date()) {
            return null;
        }

        return session;
    }

    async validateAndStartAuthCodeFlow(data: StartOpenIDFlowStruct) {
        // Host should match correctly
        let redirectUri = this.defaultRedirectUri;

        // todo: also support the app as redirect uri using app schemes (could be required for mobile apps)
        const webshopId = data.webshopId;

        if (webshopId) {
            if (!this.organization) {
                throw new SimpleError({
                    code: 'invalid_organization',
                    message: 'Organization required when specifying webshopId',
                    statusCode: 400,
                });
            }

            const webshop = await Webshop.getByID(webshopId);
            if (!webshop || webshop.organizationId !== this.organization.id) {
                throw new SimpleError({
                    code: 'invalid_webshop',
                    message: 'Invalid webshop',
                    statusCode: 400,
                });
            }
            redirectUri =
                'https://' + webshop.setRelation(Webshop.organization, this.organization).getHost();
        }

        if (data.redirectUri) {
            try {
                const allowedHost = new URL(redirectUri);
                const givenUrl = new URL(data.redirectUri);

                if (allowedHost.host === givenUrl.host && givenUrl.protocol === 'https:') {
                    redirectUri = givenUrl.href;
                } else {
                    throw new SimpleError({
                        code: 'redirect_uri_not_allowed',
                        message: 'Redirect uri not allowed',
                        field: 'redirectUri',
                        statusCode: 400,
                    });
                }
            } catch (e) {
                throw new SimpleError({
                    code: 'invalid_redirect_uri',
                    message: 'Invalid redirect uri',
                    field: 'redirectUri',
                    statusCode: 400,
                });
            }
        }

        if (data.spaState.length < 10) {
            throw new SimpleError({
                code: 'invalid_state',
                message: 'Invalid state',
                statusCode: 400,
            });
        }

        let user: User | undefined = undefined;
        let reauthenticateAccessToken: string | null = null;

        if (data.authToken) {
            const token = await SSOService.validateToken(data.authToken);
            if (token) {
                user = await User.getByID(token.userId);

                if (!user || user.organizationId !== (this.organization?.id ?? null)) {
                    throw new SimpleError({
                        code: 'invalid_user',
                        message: 'User not found',
                        statusCode: 404,
                    });
                }

                this.validateEmail(user.email);

                // Force reentry of login credentials (no automatic login)
                // Sadly select_account is not reliable and sometimes works automatically
                // since this would automatically link a possibly wrong user, we don't allow that
                // we check this with the auth_time, so a user cannot really get around this
                data.prompt = 'login';

                if (data.reauthenticate) {
                    if (!token.accessToken) {
                        throw new SimpleError({
                            code: 'invalid_token',
                            message: 'Cannot reauthenticate without a session',
                            statusCode: 400,
                        });
                    }
                    reauthenticateAccessToken = token.accessToken;
                }
            }
        }

        let clientType = SessionClientType.Browser;
        if (data.clientPlatform === 'ios') {
            clientType = SessionClientType.iOS;
        } else if (data.clientPlatform === 'android') {
            clientType = SessionClientType.Android;
        }
        return await this.startAuthCodeFlow(
            redirectUri,
            data.spaState,
            data.prompt,
            user,
            reauthenticateAccessToken,
            clientType,
            SessionService.parseMetaData(data.sessionMetaData),
        );
    }

    validateRedirectUri(uri: string) {
        let parsed: URL;
        try {
            parsed = new URL(uri);
        } catch (e) {
            throw new SimpleError({
                code: 'invalid_redirect_uri',
                message: 'Invalid redirect uri',
                field: 'redirectUri',
                statusCode: 400,
            });
        }

        if (parsed.protocol !== 'https:') {
            throw new SimpleError({
                code: 'invalid_redirect_uri',
                message: 'Invalid redirect uri',
                field: 'redirectUri',
                statusCode: 400,
            });
        }

        if (parsed.host !== STAMHOOFD.domains.dashboard) {
            throw new SimpleError({
                code: 'invalid_redirect_uri',
                message: 'Invalid redirect uri',
                field: 'redirectUri',
                statusCode: 400,
            });
        }
    }

    async startAuthCodeFlow(
        redirectUri: string,
        spaState: string,
        prompt: string | null = null,
        user?: User,
        reauthenticateAccessToken: string | null = null,
        clientType = SessionClientType.Browser,
        sessionMetaData = SessionService.parseMetaData(null),
    ): Promise<Response<undefined>> {
        const code_verifier = generators.codeVerifier();
        const state = generators.state(); // this is the internal state backend <-> SSO provider
        const nonce = generators.nonce();
        const code_challenge = generators.codeChallenge(code_verifier);
        const expires = new Date(Date.now() + 1000 * 60 * 15);

        const session: SSOSessionContext = {
            expires,
            code_verifier,
            state,
            nonce,
            redirectUri,
            spaState, // this is the state frontend <-> backend (not backend <-> SSO provider)
            providerType: this.provider,
            organizationId: this.organization?.id ?? null,
            clientType,
            sessionMetaData,
            userId: user?.id ?? null,
            reauthenticateAccessToken,
        };

        try {
            const response = new Response(undefined);

            const client = await this.getClient();
            await SSOService.storeSession(response, session);

            const scopes = ['openid', 'email', 'profile'];

            if (this.provider === LoginProviderType.SSO) {
                // Google doesn't support this scope
                scopes.push('offline_access');
            }

            const redirect = client.authorizationUrl({
                scope: scopes.join(' '),
                code_challenge,
                code_challenge_method: 'S256',
                response_mode: 'form_post',
                response_type: 'code',
                state,
                nonce,
                prompt: prompt ?? undefined,
                login_hint: user?.email ?? undefined,
                redirect_uri: this.externalRedirectUri,
                max_age: prompt === 'login' ? 0 : undefined, // required to get auth_time in the response
                claims:
                    prompt === 'login'
                        ? { id_token: { auth_time: { essential: true } } }
                        : undefined,
                // Google has this instead of the offline_access scope
                access_type: this.provider === LoginProviderType.Google ? 'offline' : undefined,
            });

            response.headers['location'] = redirect;
            response.status = 302;

            return response;
        } catch (e) {
            const message = isSimpleError(e) || isSimpleErrors(e) ? e.getHuman() : $t('%G0');
            const unexpected = shouldReportError(e);
            if (!unexpected) {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Error in openID callback',
                    attributes: { errorType: errorDiagnostics(e).errorType },
                });
            } else {
                void reportException({
                    error: e,
                    boundary: 'backend.sso.openid_callback',
                    logger,
                    body: 'Error in openID callback',
                    attributes: { errorType: errorDiagnostics(e).errorType },
                });
            }
            return SSOServiceWithSession.getErrorRedirectResponse(session, message);
        }
    }
}

export class SSOServiceWithSession {
    session: SSOSessionContext;
    service: SSOService;
    request: DecodedRequest<any, any, any>;

    constructor(
        session: SSOSessionContext,
        service: SSOService,
        request: DecodedRequest<any, any, any>,
    ) {
        this.session = session;
        this.service = service;
        this.request = request;
    }

    static async fromSession(
        request: DecodedRequest<any, any, any>,
    ): Promise<SSOServiceWithSession> {
        const session = SSOService.getSession(request);

        if (!session) {
            throw new Error('Missing session');
        }

        const platform = await Platform.getForEditing();
        const organization = session.organizationId
            ? await Organization.getByID(session.organizationId)
            : null;
        if (session.organizationId && !organization) {
            throw new Error('Missing organization');
        }

        const service = new SSOService({ provider: session.providerType, platform, organization });
        service.validateConfiguration();

        return new SSOServiceWithSession(session, service, request);
    }

    async callback(): Promise<Response<undefined>> {
        const session = SSOService.getSession(Context.request);

        if (!session) {
            throw new Error('Missing session');
        }

        try {
            const response = new Response(undefined);
            const client = await this.service.getClient();

            const tokenSet = await client.callback(
                this.service.externalRedirectUri,
                this.request.body as Record<string, unknown>,
                {
                    code_verifier: session.code_verifier,
                    state: session.state,
                    nonce: session.nonce,
                },
            );

            const claims = tokenSet.claims();

            if (!claims.name) {
                throw new SimpleError({
                    code: 'invalid_user',
                    message: 'Missing name',
                    statusCode: 400,
                });
            }

            let firstName = claims.name.split(' ')[0];
            let lastName = claims.name.split(' ').slice(1).join(' ');

            // Get from API
            if (tokenSet.access_token) {
                const userinfo = await client.userinfo(tokenSet.access_token);

                if (userinfo.given_name) {
                    firstName = userinfo.given_name;
                }

                if (userinfo.family_name) {
                    lastName = userinfo.family_name;
                }
            }

            if (tokenSet.refresh_token) {
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'OK. Refresh token received',
                });
            } else {
                logger.emit({ severityNumber: SeverityNumber.INFO, body: 'No refresh token' });
            }

            if (!claims.email) {
                throw new SimpleError({
                    code: 'invalid_user',
                    message: 'Missing email address',
                    statusCode: 400,
                });
            }

            if (!claims.sub) {
                throw new SimpleError({
                    code: 'invalid_user',
                    message: 'Missing sub',
                    statusCode: 400,
                });
            }

            this.service.validateEmail(claims.email);

            // The database compares email addresses without accents, so 'jöhn@…' would find
            // the account of 'john@…'.
            if (!USER_EMAIL_PATTERN.test(claims.email)) {
                throw new SimpleError({
                    code: 'invalid_user',
                    message: 'Email address contains unsupported characters',
                    human: $t(
                        'Het e-mailadres van je account bevat tekens die niet ondersteund worden',
                    ),
                    statusCode: 400,
                });
            }

            // Some providers send the boolean claim as a string.
            const emailVerified = claims.email_verified as boolean | string | undefined;

            if (emailVerified === false || emailVerified === 'false') {
                throw new SimpleError({
                    code: 'invalid_user',
                    message: 'Email address not verified by the identity provider',
                    human: $t('%a5Y'),
                    statusCode: 403,
                });
            }

            if (this.session.userId) {
                if (!claims.auth_time || claims.auth_time * 1000 < Date.now() - 1000 * 60 * 5) {
                    if (
                        STAMHOOFD.environment === 'development' ||
                        STAMHOOFD.environment === 'test'
                    ) {
                        // Dex does not support this (yet)
                    } else {
                        throw new SimpleError({
                            code: 'invalid_user',
                            message: 'No recent authentication',
                            human: $t('%ZhH'),
                            statusCode: 400,
                        });
                    }
                }
            }

            // Get user from database
            let user = await User.getForRegister(
                this.service.organization?.id ?? null,
                claims.email,
            );
            // Password authentication may fall back to a global account. An organization's
            // identity provider only has authority over accounts owned by that organization.
            if (user && user.organizationId !== (this.service.organization?.id ?? null)) {
                throw new SimpleError({
                    code: 'invalid_user',
                    message: 'User does not belong to this identity provider scope',
                    human: $t('%Zy9'),
                    statusCode: 403,
                });
            }
            if (user && user.email.toLowerCase() !== claims.email.toLowerCase()) {
                // Second check: only capitals may differ between the claim and the account.
                throw new SimpleError({
                    code: 'invalid_user',
                    message: 'Email address does not match the account',
                    human: $t(
                        'Er bestaat al een account met een e-mailadres dat te sterk op het jouwe lijkt. Neem contact met ons op om dit op te lossen.',
                    ),
                    statusCode: 403,
                });
            }
            if (!user) {
                if (this.session.userId) {
                    throw new SimpleError({
                        code: 'invalid_user',
                        message:
                            'User not found: please log in with the same email address as the user you are trying to link',
                        human: $t('%G1'),
                        statusCode: 404,
                    });
                }

                // Create a new user
                user = await User.registerSSO(this.service.organization, {
                    id: undefined,
                    email: claims.email,
                    firstName,
                    lastName,
                    type: session.providerType,
                    sub: claims.sub,
                });

                if (!user) {
                    throw new SimpleError({
                        code: 'invalid_user',
                        message: 'Failed to create user',
                        statusCode: 500,
                    });
                }
            } else {
                if (this.session.userId && user.id !== this.session.userId) {
                    throw new SimpleError({
                        code: 'invalid_user',
                        message: 'User or email mismatch',
                        statusCode: 400,
                    });
                }

                // Update name
                if (!user.firstName || !user.hasPasswordBasedAccount()) {
                    user.firstName = firstName;
                }
                if (!user.lastName || !user.hasPasswordBasedAccount()) {
                    user.lastName = lastName;
                }
                user.verified = true;

                let allowAdditional = false;
                if (this.session.userId) {
                    // A signed in user links the provider from the account settings.
                    allowAdditional = true;
                } else if (
                    user.hasPasswordBasedAccount() &&
                    !this.service.isPasswordLoginAllowed(user.email)
                ) {
                    // The user cannot log in with the password to link the provider in the account settings.
                    allowAdditional = true;
                }
                user.linkLoginProvider(this.service.provider, claims.sub, allowAdditional);
                await user.save();
            }

            // Redirect back
            const redirectUri = new URL(session.redirectUri);

            if (!this.session.userId) {
                // The identity provider authenticated the user, but that is only the first
                // factor. A user who enrolled a second factor still has to pass it, and an
                // account that also has a password must still enroll one when it is
                // required — the password would otherwise stay a way in that skips
                // whatever the provider enforces.
                //
                // This is a redirect, not a request/response pair, so the client gets the
                // token of the pending step in the URL and picks the flow up from there.
                const requirement = await TwoFactorHelper.getSecondFactorRequirement(
                    user,
                    this.service.organization,
                    { loginMethod: SessionLoginMethod.SSO },
                );

                if (requirement.type === 'challenge') {
                    redirectUri.searchParams.set('oid_mfa', requirement.challenge.token);
                    redirectUri.searchParams.set('s', session.spaState);
                } else if (requirement.type === 'setup') {
                    redirectUri.searchParams.set('oid_mfa_setup', requirement.setupToken.token);
                    // Which methods to offer. Only a hint for the enrollment screen: the
                    // enrollment endpoints check this themselves.
                    redirectUri.searchParams.set(
                        'oid_mfa_passkeys',
                        user.canUsePasskeys() ? '1' : '0',
                    );
                    redirectUri.searchParams.set('s', session.spaState);
                } else if (requirement.type === 'none') {
                    const token = await SessionService.createSSOHandoff(user, {
                        clientType: session.clientType,
                        metaData: session.sessionMetaData ?? SessionService.parseMetaData(null),
                    });

                    if (!token) {
                        throw new SimpleError({
                            code: 'error',
                            message: 'Could not generate token',
                            human: $t('%D6'),
                            statusCode: 500,
                        });
                    }

                    const st = new TokenStruct(token);
                    redirectUri.searchParams.set('oid_rt', st.refreshToken);
                    redirectUri.searchParams.set('s', session.spaState);
                } else if (requirement.type === 'confirm-email') {
                    // Only password logins reach this: an SSO login is not the credential
                    // that has to be confirmed. Fail closed rather than fall through to a
                    // session, which would make this redirect an enrollment bypass.
                    throw new SimpleError({
                        code: 'error',
                        message: 'Email confirmation is not supported for SSO logins',
                        statusCode: 500,
                    });
                } else {
                    // Compile error when a requirement is added without handling it here.
                    const unsupported: never = requirement;
                    throw new Error(
                        'Unsupported second factor requirement: ' + JSON.stringify(unsupported),
                    );
                }
            } else if (this.session.reauthenticateAccessToken) {
                // The provider confirmed the identity of the user that is already signed in,
                // so their session counts as freshly authenticated again and the sensitive
                // actions behind Context.authenticateFresh() unlock. This is the only way an
                // SSO-only account can reach them: it has no password to confirm with.
                const token = await Token.getByAccessToken(this.session.reauthenticateAccessToken);

                if (!token || token.userId !== user.id) {
                    throw new SimpleError({
                        code: 'invalid_token',
                        message: 'The session to reauthenticate no longer exists',
                        human: $t('%ZhJ'),
                        statusCode: 401,
                    });
                }

                token.authenticatedAt = new Date();
                await token.save();
                await user.markActive();

                redirectUri.searchParams.set('s', session.spaState);
                redirectUri.searchParams.set('msg', $t('%Zhh'));
            } else {
                redirectUri.searchParams.set('s', session.spaState);
                redirectUri.searchParams.set('msg', $t('%Zh3'));
            }

            response.headers['location'] = redirectUri.toString();
            response.status = 302;

            return response;
        } catch (e) {
            const message = isSimpleError(e) || isSimpleErrors(e) ? e.getHuman() : $t('%G0');
            const unexpected = shouldReportError(e);
            if (!unexpected) {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Error in openID callback',
                    attributes: { errorType: errorDiagnostics(e).errorType },
                });
            } else {
                void reportException({
                    error: e,
                    boundary: 'backend.sso.openid_session_callback',
                    logger,
                    body: 'Error in openID callback',
                    attributes: { errorType: errorDiagnostics(e).errorType },
                });
            }
            return SSOServiceWithSession.getErrorRedirectResponse(session, message);
        }
    }

    static getErrorRedirectResponse(session: SSOSessionContext, errorMessage: string) {
        const response = new Response(undefined);

        // Redirect back to webshop
        const redirectUri = new URL(session.redirectUri);
        redirectUri.searchParams.set('s', session.spaState);
        redirectUri.searchParams.set('error', errorMessage);

        response.headers['location'] = redirectUri.toString();
        response.status = 302;

        return response;
    }
}
