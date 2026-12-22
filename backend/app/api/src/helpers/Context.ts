import { logs, SeverityNumber, trace } from '@opentelemetry/api';
import { setRequestAttribute } from '@stamhoofd/node-application/request-attributes';
import { instrument } from '@stamhoofd/common-opentelemetry-decorators';
import { Request } from '@stamhoofd/node-endpoints';
import { isSimpleError, SimpleError } from '@stamhoofd/common-errors';
import { I18n } from '@stamhoofd/backend-i18n';
import { MFAToken, Organization, Platform, RateLimiter, Token, User } from '@stamhoofd/models';
import { ApiUserRateLimits } from '@stamhoofd/structures';
import { SessionService } from '../services/SessionService.js';
import { AdminPermissionChecker } from './AdminPermissionChecker.js';
import { contextStorage } from './ContextStorage.js';
import { TwoFactorHelper } from './TwoFactorHelper.js';

const tracer = trace.getTracer('@stamhoofd/backend');
const logger = logs.getLogger('@stamhoofd/backend');

type AuthenticationOptions = {
    allowMFASetupToken?: boolean;
    allowWithoutAccount?: boolean;
    allowUnscoped?: boolean;
};

export const apiUserRateLimiter = new RateLimiter({
    limits: [
        {
            limit: new Map<string, number>([
                ['', 25], // (5req/s for 5s)
                [ApiUserRateLimits.Medium, 10 * 5], // (10req/s for 5s)
                [ApiUserRateLimits.High, 25 * 5], // (100req/s for 5s)
            ]),
            duration: 5 * 1000,
        },
        {
            limit: new Map<string, number>([
                ['', 120], // max 1req/s during 150s
                [ApiUserRateLimits.Medium, 240], // (2req/s for 150s)
                [ApiUserRateLimits.High, 480], // (4req/s for 150s)
            ]),
            duration: 120 * 1000,
        },
        {
            limit: new Map<string, number>([
                ['', 1000], // ± 0.27 request/s sustained for an hour = 3.6s between each request
                [ApiUserRateLimits.Medium, 2000], // ± 0.56 request/s sustained for an hour
                [ApiUserRateLimits.High, 4000], // ± 1.11 request/s sustained for an hour
            ]),
            duration: 60 * 1000 * 60,
        },
        {
            limit: new Map<string, number>([
                ['', 2_000], // max 2000 requests per day
                [ApiUserRateLimits.Medium, 14_400], // max 4000 requests per day
                [ApiUserRateLimits.High, 18_000], // max 10 requests per minute, sustained for a full day
            ]),
            duration: 24 * 60 * 1000 * 60,
        },
    ],
});

export class ContextInstance {
    request: Request;

    #user?: User;

    get user(): User | undefined {
        return this.#user;
    }

    set user(user: User | undefined) {
        this.#user = user;
        this.resetI18n();
    }

    /**
     * Set when the session is impersonating: `user` stays the administrator that is really
     * acting (and that every change is attributed to), while this is the account the
     * frontend is shown as.
     */
    impersonatedUser?: User;

    #organization?: Organization;

    get organization(): Organization | undefined {
        return this.#organization;
    }

    set organization(organization: Organization | undefined) {
        this.#organization = organization;
        this.resetI18n();
    }

    #i18n: I18n | null = null;
    #auth: AdminPermissionChecker | null = null;
    #actorAuth: AdminPermissionChecker | null = null;

    constructor(request: Request) {
        this.request = request;
    }

    static asyncLocalStorage = {
        getStore(): ContextInstance | undefined {
            return contextStorage.getStore() as ContextInstance | undefined;
        },
        run<T>(context: ContextInstance, callback: () => T): T {
            return contextStorage.run(context, callback);
        },
    };

    static get optional(): ContextInstance | null {
        const c = this.asyncLocalStorage.getStore();

        return c ?? null;
    }

    static get current(): ContextInstance {
        const c = this.optional;

        if (!c) {
            throw new SimpleError({
                code: 'no_context',
                message: 'No context found',
                statusCode: 500,
            });
        }

        return c;
    }

    static async startForUser<T>(
        user: User,
        organization: Organization | null,
        handler: () => Promise<T>,
    ): Promise<T> {
        const request = new Request({
            method: 'GET',
            url: '/',
            host: '',
        });
        const context = new ContextInstance(request);

        if (organization) {
            context.organization = organization;
            context.i18n.switchToLocale({ country: organization.address.country });
        }

        context.user = user;
        context.#auth = new AdminPermissionChecker(
            user,
            await Platform.getSharedPrivateStruct(),
            context.organization,
        );

        return await this.asyncLocalStorage.run(context, async () => {
            return await handler();
        });
    }

    static getContextFromRequest(request: Request): ContextInstance {
        if ((request as any)._context) {
            return (request as any)._context as ContextInstance;
        }
        const context = new ContextInstance(request);
        (request as any)._context = context;
        return context;
    }

    static async start<T>(request: Request, handler: () => Promise<T>): Promise<T> {
        const context = this.getContextFromRequest(request);

        return await this.asyncLocalStorage.run(context, async () => {
            return await handler();
        });
    }

    get version() {
        return this.request.getVersion();
    }

    get i18n() {
        if (!this.#i18n) {
            this.#i18n = I18n.fromRequest(this.request, {
                // Todo: default to platform/tenant language as soon as we have a tenant context
                defaultLanguage: this.user?.language ?? this.organization?.language ?? undefined,
                defaultCountry: this.organization?.address?.country ?? undefined,
            });
        }
        return this.#i18n;
    }

    /** The i18n defaults depend on the user and organization, so it is rebuilt on the next access after either changes. */
    private resetI18n() {
        this.#i18n = null;
        (this.request as any)._cached_i18n = undefined;
    }

    get auth() {
        if (!this.#auth) {
            throw new SimpleError({
                code: 'internal_error',
                statusCode: 500,
                message:
                    'AdminPermissionChecker not set in RequestContext: make sure the request is authenticated before using the permissionChecker',
            });
        }
        return this.#auth;
    }

    get optionalAuth() {
        return this.#auth;
    }

    /**
     * The permissions of the account that is really acting. The same as `auth` for a normal
     * session, and the administrator behind an impersonated one - without the narrowing to
     * what the account they look through would see.
     *
     * Use `auth` to decide what this session may do. Use this one only to bound what an
     * impersonated session may *read* through the account it looks through (see
     * ImpersonationScope).
     */
    get actorAuth() {
        if (!this.#actorAuth) {
            throw new SimpleError({
                code: 'internal_error',
                statusCode: 500,
                message:
                    'AdminPermissionChecker not set in RequestContext: make sure the request is authenticated before using the permissionChecker',
            });
        }
        return this.#actorAuth;
    }

    async setOptionalOrganizationScope(options?: { willAuthenticate?: boolean }) {
        try {
            return await this.setOrganizationScope(options);
        } catch (e) {
            if (isSimpleError(e) && e.hasCode('invalid_host')) {
                return null;
            }
            throw e;
        }
    }

    async checkFeatureFlag(flag: string): Promise<boolean> {
        const platform = await Platform.getSharedStruct();
        if (platform.config.featureFlags.includes(flag)) {
            return true;
        }
        const organization = this.organization;
        return organization?.privateMeta?.featureFlags.includes(flag) ?? false;
    }

    /**
     * Require organization scope if userMode is not platform
     */
    async setUserOrganizationScope(options?: { willAuthenticate?: boolean }) {
        if (STAMHOOFD.userMode === 'platform') {
            return null;
        }
        return await this.setOptionalOrganizationScope(options);
    }

    @instrument('organization.resolve_scope', { tracer })
    async setOrganizationScope(options?: { willAuthenticate?: boolean }) {
        const organization = await Organization.fromApiHost(this.request.host, {
            allowInactive: options?.willAuthenticate ?? true,
        });

        this.organization = organization;
        // Later logs of this request, and its span, carry the organization id.
        setRequestAttribute('organization.id', organization.id);
        this.i18n.switchToLocale({ country: organization.address.country });

        return organization;
    }

    async setManualOrganizationScope(organization: Organization) {
        this.organization = organization;
        // Later logs of this request, and its span, carry the organization id.
        setRequestAttribute('organization.id', organization.id);
        this.i18n.switchToLocale({ country: organization.address.country });
        return organization;
    }

    async optionalAuthenticate({
        allowWithoutAccount = false,
    }: { allowWithoutAccount?: boolean } = {}): Promise<{ user?: User }> {
        try {
            return await this.authenticate({ allowWithoutAccount });
        } catch (e) {
            if (e.code === 'not_authenticated') {
                // Do not allow to optional authenticate to inactive organizations
                if (this.organization && !this.organization.active) {
                    throw new SimpleError({
                        code: 'not_authenticated',
                        message: 'You need to authenticate to view inactive organizations',
                        statusCode: 401,
                    });
                }
                return {};
            }
            throw e;
        }
    }

    /**
     * Identify the caller from the Authorization header without ever throwing: returns
     * null when the request is unauthenticated or carries an invalid/expired token.
     * Use this to give an already signed in user a smoother experience, never to grant
     * access (there is no error to react to).
     */
    async optionalAuthenticatedUser(): Promise<User | null> {
        try {
            const { user } = await this.authenticate({ allowWithoutAccount: true });
            return user;
        } catch (e) {
            return null;
        }
    }

    /** Authenticates the caller, accepting an MFA setup token when explicitly allowed. */
    async authenticate(options: {
        allowMFASetupToken: true;
        allowWithoutAccount?: boolean;
        allowUnscoped?: boolean;
    }): Promise<{ user: User; token: Token } | { user: User; setupToken: MFAToken }>;
    /** Authenticates the caller with a regular token. */
    async authenticate(options?: {
        allowMFASetupToken?: false | undefined;
        allowWithoutAccount?: boolean;
        allowUnscoped?: boolean;
    }): Promise<{ user: User; token: Token }>;
    /** Validates credentials against the requested scope and resolves the authenticated user. */
    @instrument('auth.authenticate', { tracer })
    async authenticate({
        allowWithoutAccount = false,
        allowUnscoped = false,
        allowMFASetupToken = false,
    }: AuthenticationOptions = {}): Promise<
        { user: User; token: Token } | { user: User; setupToken: MFAToken }
    > {
        const header = this.request.headers.authorization;

        if (!header) {
            throw new SimpleError({
                code: 'not_authenticated',
                message: 'Missing required authorization header',
                statusCode: 401,
            });
        }

        if (!header.startsWith('Bearer ')) {
            if (allowMFASetupToken) {
                const result = await this.authenticateMFASetup();
                if (result) {
                    return result;
                }
            }
            throw new SimpleError({
                code: 'not_supported_authentication',
                message: 'Authentication method not supported. Please authenticate with OAuth2',
                statusCode: 401,
            });
        }

        const accessToken = header.substring('Bearer '.length);

        const token = await Token.getByAccessToken(accessToken, true);

        if (
            !token ||
            (this.organization &&
                token.user.organizationId !== null &&
                token.user.organizationId !== this.organization.id) ||
            (!this.organization &&
                token.user.organizationId &&
                (!allowUnscoped || !token.user.isApiUser))
        ) {
            if (token) {
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Access token used outside its scope',
                    attributes: { 'user.id': token.user.id },
                });
            }
            throw new SimpleError({
                code: 'invalid_access_token',
                message: 'The access token is invalid',
                human: $t('%Fi'),
                statusCode: 401,
            });
        }

        if (!this.organization && token.user.organizationId && allowUnscoped) {
            // Automatically scope full request to the user's scope
            await this.setManualOrganizationScope(
                await Organization.getByID(token.user.organizationId, true),
            );
        }

        if (token.isAccessTokenExpired()) {
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Expired access token for user',
                attributes: { 'user.id': token.user.id },
            });
            throw new SimpleError({
                code: 'expired_access_token',
                message: 'The access token is expired',
                human: $t('%Fi'),
                statusCode: 401,
            });
        }

        if (!(await SessionService.activateToken(token))) {
            throw new SimpleError({
                code: 'invalid_access_token',
                message: 'The access token is invalid',
                human: $t('%Fi'),
                statusCode: 401,
            });
        }

        if (!token.user.hasAccount() && !allowWithoutAccount) {
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Inactive user account',
                attributes: { 'user.id': token.user.id },
            });
            throw new SimpleError({
                code: 'not_activated',
                message: 'This user is not yet activated',
                human: $t('%Fj'),
                statusCode: 401,
            });
        }

        // Rate limits for api users
        if (token.user.isApiUser) {
            apiUserRateLimiter.track(
                this.organization?.id ?? token.user.id,
                1,
                token.user.meta?.rateLimits ?? undefined,
            );
        }

        const user = token.user;
        const impersonatedUser = token.session.impersonatedUserId
            ? await this.resolveImpersonation(token.session.impersonatedUserId, user)
            : null;

        // Load member of user
        await this.insecurelyAuthenticateAs(user, impersonatedUser);

        return { user, token };
    }

    /**
     * Load the account an impersonated session presents itself as.
     *
     * The permission to impersonate is checked again here, on every request: an
     * administrator that loses their rights - or an account that gains rights the
     * administrator doesn't have - ends the session instead of keeping it alive.
     */
    private async resolveImpersonation(impersonatedUserId: string, actor: User): Promise<User> {
        const invalid = new SimpleError({
            code: 'invalid_access_token',
            message: 'The impersonation is no longer allowed',
            human: $t('%Fi'),
            statusCode: 401,
        });

        const impersonatedUser = await User.getByID(impersonatedUserId);

        if (!impersonatedUser) {
            throw invalid;
        }

        // The impersonated account has to live in the scope of the request, exactly like
        // the account the token belongs to.
        if (
            impersonatedUser.organizationId !== null &&
            impersonatedUser.organizationId !== (this.organization?.id ?? null)
        ) {
            throw invalid;
        }

        const auth = new AdminPermissionChecker(
            actor,
            await Platform.getSharedPrivateStruct(),
            this.organization,
        );

        if (!(await auth.canImpersonate(impersonatedUser))) {
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'Impersonation denied',
                attributes: {
                    'user.id': actor.id,
                    'stamhoofd.impersonated_user.id': impersonatedUser.id,
                },
            });
            throw invalid;
        }

        return impersonatedUser;
    }

    async isImpersonationEnabled(): Promise<boolean> {
        return await this.checkFeatureFlag('impersonation');
    }

    get isImpersonating() {
        return !!this.impersonatedUser;
    }

    /**
     * The impersonated account when there is one, and the account of the session
     * otherwise. Only use this where the request is about "the user of this session"
     * (their own members, their own account) - never to decide what may be changed, and
     * never to attribute a change to somebody.
     */
    get impersonatedUserOrUser(): User {
        if (!this.user) {
            throw new SimpleError({
                code: 'not_authenticated',
                message: 'Not authenticated',
                statusCode: 401,
            });
        }
        return this.impersonatedUser ?? this.user;
    }

    /**
     * Refuse an action that would change the account an impersonated session presents
     * itself as. An administrator looks through an account, they never take it over.
     */
    assertNotImpersonating() {
        if (this.impersonatedUser) {
            throw new SimpleError({
                code: 'not_allowed_while_impersonating',
                message: 'This action is not allowed while impersonating another user',
                human: $t('%Zm0'),
                statusCode: 403,
            });
        }
    }

    /**
     * Like authenticate(), but additionally requires the access token to be "fresh"
     * (minted by a real authentication within the FRESH_WINDOW, not via a refresh).
     * Used to gate sensitive actions such as managing 2FA methods.
     */
    async authenticateFresh(
        options: { allowWithoutAccount?: boolean; allowUnscoped?: boolean } = {},
    ): Promise<{ user: User; token: Token }> {
        const result = await this.authenticate(options);

        // An impersonated session can never become fresh: there is no way to re-enter the
        // credentials of an account you only borrowed.
        this.assertNotImpersonating();

        if (!result.token.isFresh()) {
            throw new SimpleError({
                code: 'require_fresh_auth',
                message: 'A recent authentication is required for this action',
                human: $t('%Zgs'),
                statusCode: 403,
            });
        }
        return result;
    }

    /**
     * Authorize a 2FA enrollment/management action. Accepts either a fresh full session
     * (Bearer access token) or a setup token (Authorization: MFASetup <token>) issued
     * during forced enrollment, before a session exists.
     */
    async authenticateMFASetup(): Promise<{ user: User; setupToken: MFAToken } | null> {
        const header = this.request.headers.authorization;
        if (header && header.startsWith('MFASetup ')) {
            const raw = header.substring('MFASetup '.length);
            const setupToken = await MFAToken.getValid(raw, 'setup');
            if (!setupToken) {
                throw new SimpleError({
                    code: 'mfa_setup_expired',
                    message: 'The MFA setup session is invalid or expired',
                    human: $t('%ZhJ'),
                    statusCode: 401,
                });
            }
            const user = await User.getByID(setupToken.userId);
            if (!user) {
                throw new SimpleError({
                    code: 'mfa_setup_expired',
                    message: 'The MFA setup session is invalid or expired',
                    human: $t('%ZhJ'),
                    statusCode: 401,
                });
            }

            // A setup token is issued on the strength of a password alone, to bootstrap a
            // *first* factor. If the user enrolled one in the meantime (e.g. from another
            // device), it must stop being worth a session: otherwise someone who only
            // knows the password keeps a 15 minute window in which they can enroll a
            // factor of their own and sign in, even though the account is now protected.
            if (await TwoFactorHelper.userHasFactors(user.id)) {
                await setupToken.consume();
                throw new SimpleError({
                    code: 'mfa_setup_expired',
                    message:
                        'The MFA setup session is no longer valid: the user already has a second factor',
                    human: $t('%ZhJ'),
                    statusCode: 401,
                });
            }

            await this.insecurelyAuthenticateAs(user);
            return { user, setupToken };
        }

        return null;
    }

    /**
     * Authorize a 2FA enrollment/management action. Accepts either a fresh full session
     * (Bearer access token) or a setup token (Authorization: MFASetup <token>) issued
     * during forced enrollment, before a session exists.
     *
     * Exactly one of `setupToken` / `token` is set: `token` is the session the request was
     * made with, which enrollment keeps alive while signing out the user's other sessions.
     */
    async authenticateMFAEnrollment(): Promise<{
        user: User;
        setupToken: MFAToken | null;
        token: Token | null;
    }> {
        const mfa = await this.authenticateMFASetup();
        if (mfa) {
            return { ...mfa, token: null };
        }

        const { user, token } = await this.authenticateFresh();
        return { user, setupToken: null, token };
    }

    async insecurelyAuthenticateAs(user: User, impersonatedUser?: User | null) {
        const platform = await Platform.getSharedPrivateStruct();

        this.user = user;
        this.impersonatedUser = impersonatedUser ?? undefined;

        // Later logs of this request carry the user id.
        setRequestAttribute('user.id', user.id);
        if (impersonatedUser) {
            setRequestAttribute('stamhoofd.impersonated_user.id', impersonatedUser.id);
        }

        this.#auth = impersonatedUser
            ? new AdminPermissionChecker(impersonatedUser, platform, this.organization)
            : new AdminPermissionChecker(user, platform, this.organization);

        if (this.organization && !this.organization.active) {
            // For inactive organizations, you always need permissions to view them
            if (
                !this.auth.hasSomePlatformAccess() ||
                !(await this.auth.hasFullAccess(this.organization.id))
            ) {
                throw new SimpleError({
                    code: 'archived',
                    message: 'Platform access is required to view inactive organizations',
                    human: $t('%1GR'),
                    statusCode: 401,
                });
            }
        }
    }
}

export const Context = new Proxy(ContextInstance, {
    get(target, prop, receiver) {
        const c = target.current[prop];
        if (c && typeof c === 'function') {
            return c.bind(target.current);
        }
        return c;
    },
}) as unknown as ContextInstance;
