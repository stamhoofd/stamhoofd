import { SimpleError } from '@stamhoofd/common-errors';
import { Request } from '@stamhoofd/node-endpoints';
import { Platform, UserFactory } from '@stamhoofd/models';
import {
    LoginMethod,
    LoginMethodConfig,
    LoginProviderType,
    OpenIDClientConfiguration,
    SessionClientType,
    StartOpenIDFlowStruct,
} from '@stamhoofd/structures';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ContextInstance } from '../helpers/Context.js';
import { SSOService } from './SSOService.js';

describe('SSOService', () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('accepts only the latest linking token once and rejects expired tokens', async () => {
        const user = await new UserFactory({}).create();
        await runWithContext(async () => {
            ContextInstance.current.user = user;
            const first = await SSOService.createToken();
            const latest = await SSOService.createToken();
            await expect(SSOService.validateToken(first)).rejects.toMatchObject({
                code: 'invalid_token',
            });
            const attempts = await Promise.allSettled([
                SSOService.validateToken(latest),
                SSOService.validateToken(latest),
            ]);
            expect(attempts.find((a) => a.status === 'fulfilled')?.value).toEqual({
                userId: user.id,
                accessToken: null,
            });
            expect(attempts.find((a) => a.status === 'rejected')?.reason).toMatchObject({
                code: 'invalid_token',
            });
            const expired = await SSOService.createToken();
            vi.setSystemTime(Date.now() + 5 * 60_000 + 1);
            await expect(SSOService.validateToken(expired)).rejects.toMatchObject({
                code: 'invalid_token',
            });
        });
    });

    describe('fromContext', () => {
        it('does not validate by default', async () => {
            mockPlatform({
                ssoConfiguration: OpenIDClientConfiguration.create({}),
                loginMethods: new Map(),
            });

            const service = await runWithContext(() =>
                SSOService.fromContext(LoginProviderType.SSO),
            );

            expect(service).toBeInstanceOf(SSOService);
        });

        it('validates when requested explicitly', async () => {
            mockPlatform({
                ssoConfiguration: OpenIDClientConfiguration.create({}),
                loginMethods: new Map(),
            });

            await expect(
                runWithContext(() =>
                    SSOService.fromContext(LoginProviderType.SSO, { validate: true }),
                ),
            ).rejects.toThrow('SSO not configured (correctly)');
        });
    });

    describe('validateConfiguration', () => {
        it('validates the OpenID client configuration getter', () => {
            const service = createService({
                googleConfiguration: null,
                loginMethods: new Map([[LoginMethod.Google, LoginMethodConfig.create({})]]),
                provider: LoginProviderType.Google,
                organization: {},
            });

            expect(() => service.validateConfiguration()).toThrow(SimpleError);
            expect(() => service.validateConfiguration()).toThrow('SSO not configured');
        });

        it('validates the login method configuration getter', () => {
            const service = createService({
                ssoConfiguration: OpenIDClientConfiguration.create({}),
                loginMethods: new Map(),
                provider: LoginProviderType.SSO,
            });

            expect(() => service.validateConfiguration()).toThrow(SimpleError);
            expect(() => service.validateConfiguration()).toThrow('SSO not configured (correctly)');
        });

        it('accepts complete SSO configuration', () => {
            const service = createService({
                ssoConfiguration: OpenIDClientConfiguration.create({}),
                loginMethods: new Map([[LoginMethod.SSO, LoginMethodConfig.create({})]]),
                provider: LoginProviderType.SSO,
            });

            expect(() => service.validateConfiguration()).not.toThrow();
        });
    });

    it.each([
        ['web', SessionClientType.Browser],
        ['ios', SessionClientType.iOS],
        ['android', SessionClientType.Android],
    ])(
        'keeps the %s client classification in the SSO session',
        async (clientPlatform, expectedClientType) => {
            const service = createService({
                ssoConfiguration: OpenIDClientConfiguration.create({}),
                loginMethods: new Map([[LoginMethod.SSO, LoginMethodConfig.create({})]]),
                provider: LoginProviderType.SSO,
            });
            vi.spyOn(service, 'getClient').mockResolvedValue({
                authorizationUrl: vi.fn().mockReturnValue('https://idp.example/authorize'),
            } as any);

            const store = vi.spyOn(SSOService, 'storeSession');
            const response = await service.validateAndStartAuthCodeFlow(
                StartOpenIDFlowStruct.create({
                    spaState: 'a-valid-spa-state',
                    clientPlatform,
                }),
            );

            expect(store).toHaveBeenCalledOnce();
            const cookie = response.headers['set-cookie']![0].split(';')[0];
            const request = { headers: { cookie } };
            const session = await SSOService.getSession(request);
            expect(session?.clientType).toBe(expectedClientType);
            vi.setSystemTime(new Date(session!.expires.getTime() + 1));
            expect(await SSOService.getSession({ headers: { cookie } })).toBeNull();
        },
    );
});

async function runWithContext<T>(handler: () => Promise<T>) {
    const context = new ContextInstance(
        new Request({
            method: 'GET',
            url: '/',
            host: '',
        }),
    );

    return await ContextInstance.asyncLocalStorage.run(context, handler);
}

function mockPlatform(options: {
    loginMethods: Map<LoginMethod, LoginMethodConfig>;
    ssoConfiguration?: OpenIDClientConfiguration | null;
    googleConfiguration?: OpenIDClientConfiguration | null;
}) {
    vi.spyOn(Platform, 'getForEditing').mockResolvedValue(createPlatform(options));
}

function createService(options: {
    provider: LoginProviderType;
    loginMethods: Map<LoginMethod, LoginMethodConfig>;
    ssoConfiguration?: OpenIDClientConfiguration | null;
    googleConfiguration?: OpenIDClientConfiguration | null;
    organization?: any;
}) {
    return new SSOService({
        provider: options.provider,
        platform: createPlatform(options),
        organization: options.organization,
    });
}

function createPlatform(options: {
    loginMethods: Map<LoginMethod, LoginMethodConfig>;
    ssoConfiguration?: OpenIDClientConfiguration | null;
    googleConfiguration?: OpenIDClientConfiguration | null;
}) {
    return {
        config: {
            loginMethods: options.loginMethods,
        },
        serverConfig: {
            ssoConfiguration: options.ssoConfiguration,
            googleConfiguration: options.googleConfiguration,
        },
    } as any;
}
