import { Request } from '@stamhoofd/node-endpoints';
import { Database } from '@stamhoofd/node-database';
import type { Organization } from '@stamhoofd/models';
import { OrganizationFactory, Token, User, UserFactory, UserSession } from '@stamhoofd/models';
import { SESSION_DURATIONS } from '@stamhoofd/models/constants/sessions.js';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { Permissions, SessionClientType, Token as TokenStruct } from '@stamhoofd/structures';
import { SessionService } from '../../services/SessionService.js';

import { TestUtils } from '@stamhoofd/test-utils';

import { testServer } from '../../../tests/helpers/TestServer.js';
import {
    CreateTokenEndpoint,
    passwordLoginIPLimiter,
    passwordLoginUsernameLimiter,
} from './CreateTokenEndpoint.js';

describe('Endpoint.CreateToken', () => {
    // Test endpoint
    const endpoint = new CreateTokenEndpoint();

    beforeEach(() => {
        passwordLoginIPLimiter.reset();
    });

    test('Can get a token via password flow', async () => {
        const organization = await new OrganizationFactory({}).create();
        // Also check UTF8 passwords
        const password = '54😂test👌🏾86s&é';
        const user = await new UserFactory({ organization, password }).create();

        const r = Request.buildJson('POST', '/oauth/token', organization.getApiHost(), {
            grant_type: 'password',
            username: user.email,
            password: password,
        });

        const response = await testServer.test(endpoint, r);
        expect(response.body).toBeDefined();

        if (!(response.body instanceof TokenStruct)) {
            throw new Error('Expected TokenStruct');
        }

        // Check token is valid
        const token = await Token.getByAccessToken(response.body.accessToken);
        expect(token).toBeDefined();

        const byRefresh = await Token.getByRefreshToken(response.body.refreshToken);
        expect(byRefresh).toBeDefined();
    });

    test('Can get a token via refresh flow', async () => {
        const organization = await new OrganizationFactory({}).create();
        // Also check UTF8 passwords
        const password = '54😂test👌🏾86s&é';
        const user = await new UserFactory({ organization, password }).create();
        const token = await SessionService.createSession(user);

        const r = Request.buildJson('POST', '/oauth/token', organization.getApiHost(), {
            grant_type: 'refresh_token',
            refresh_token: token.refreshToken,
        });

        const response = await testServer.test(endpoint, r);
        expect(response.body).toBeDefined();

        if (!(response.body instanceof TokenStruct)) {
            throw new Error('Expected TokenStruct');
        }

        expect(response.body.accessToken).not.toEqual(token.accessToken);
        expect(response.body.refreshToken).not.toEqual(token.refreshToken);

        // Check token is valid
        const byAccess = await Token.getByAccessToken(response.body.accessToken);
        expect(byAccess).toBeDefined();

        const byRefresh = await Token.getByRefreshToken(response.body.refreshToken);
        expect(byRefresh).toBeDefined();
    });

    describe('last activity', () => {
        const password = 'test-password-1234';

        async function getLastActiveAt(user: User): Promise<Date | null> {
            const updated = await User.getByID(user.id);
            return updated!.lastActiveAt;
        }

        test('a password login marks the user as active', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({ organization, password }).create();
            expect(user.lastActiveAt).toBeNull();

            const r = Request.buildJson('POST', '/oauth/token', organization.getApiHost(), {
                grant_type: 'password',
                username: user.email,
                password,
            });
            await testServer.test(endpoint, r);

            const lastActiveAt = await getLastActiveAt(user);
            expect(lastActiveAt).not.toBeNull();
            expect(lastActiveAt!.getTime()).toBeGreaterThan(Date.now() - 60 * 1000);
        });

        test('refreshing a token marks the user as active again', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({ organization, password }).create();
            const token = await SessionService.createSession(user);

            const monthsAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
            monthsAgo.setMilliseconds(0);
            user.lastActiveAt = monthsAgo;
            await user.save();

            const r = Request.buildJson('POST', '/oauth/token', organization.getApiHost(), {
                grant_type: 'refresh_token',
                refresh_token: token.refreshToken,
            });
            await testServer.test(endpoint, r);

            const lastActiveAt = await getLastActiveAt(user);
            expect(lastActiveAt!.getTime()).toBeGreaterThan(Date.now() - 60 * 1000);
        });

        test('a failed login does not mark the user as active', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({ organization, password }).create();

            const r = Request.buildJson('POST', '/oauth/token', organization.getApiHost(), {
                grant_type: 'password',
                username: user.email,
                password: 'wrong-password',
            });
            await expect(testServer.test(endpoint, r)).rejects.toThrow();

            expect(await getLastActiveAt(user)).toBeNull();
        });
    });

    describe('session length', () => {
        const password = 'test-password-1234';
        const DAY = 24 * 60 * 60 * 1000;

        function expectValidFor(date: Date, duration: number) {
            expect(date.getTime()).toBeGreaterThan(Date.now() + duration - 5000);
            expect(date.getTime()).toBeLessThanOrEqual(Date.now() + duration);
        }

        async function login(
            organization: Organization,
            user: User,
            platform: string | null = null,
        ): Promise<Token> {
            const r = Request.buildJson('POST', '/oauth/token', organization.getApiHost(), {
                grant_type: 'password',
                username: user.email,
                password,
            });
            if (platform) {
                r.headers['x-platform'] = platform;
            }

            const response = await testServer.test(endpoint, r);
            if (!(response.body instanceof TokenStruct)) {
                throw new Error('Expected TokenStruct');
            }

            const token = await Token.getByAccessToken(response.body.accessToken);
            expect(token).toBeDefined();
            return token!;
        }

        async function refresh(organization: Organization, refreshToken: string): Promise<Token> {
            const r = Request.buildJson('POST', '/oauth/token', organization.getApiHost(), {
                grant_type: 'refresh_token',
                refresh_token: refreshToken,
            });

            const response = await testServer.test(endpoint, r);
            if (!(response.body instanceof TokenStruct)) {
                throw new Error('Expected TokenStruct');
            }

            const token = await Token.getByAccessToken(response.body.accessToken);
            expect(token).toBeDefined();
            return token!;
        }

        async function getSession(token: Token): Promise<UserSession> {
            const session = await UserSession.getByID(token.sessionId);
            if (!session) throw new Error('Expected user session');
            return session;
        }

        test('an administrator that signs in in a browser gets a limited session', async () => {
            const organization = await new OrganizationFactory({}).create();
            const admin = await new UserFactory({
                organization,
                password,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const token = await login(organization, admin, 'web');

            expect((await getSession(token)).clientType).toBe(SessionClientType.Browser);
            expectValidFor(
                token.refreshTokenValidUntil,
                SESSION_DURATIONS.admin[SessionClientType.Browser].refreshToken,
            );
        });

        test('an administrator that signs in in the native app has no maximum session length', async () => {
            const organization = await new OrganizationFactory({}).create();
            const admin = await new UserFactory({
                organization,
                password,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const token = await login(organization, admin, 'ios');

            expect((await getSession(token)).clientType).toBe(SessionClientType.iOS);
            expectValidFor(
                token.refreshTokenValidUntil,
                SESSION_DURATIONS.admin[SessionClientType.iOS].refreshToken,
            );

            const browserSessionDuration =
                SESSION_DURATIONS.admin[SessionClientType.Browser].session;
            if (browserSessionDuration === null) {
                throw new Error('Expected browser administrator sessions to have a maximum length');
            }
            const userSession = await getSession(token);
            userSession.startedAt = new Date(Date.now() - 2 * browserSessionDuration);
            await userSession.save();

            const renewed = await refresh(organization, token.refreshToken);
            expectValidFor(
                renewed.refreshTokenValidUntil,
                SESSION_DURATIONS.admin[SessionClientType.iOS].refreshToken,
            );
        });

        test('renewing the same active token twice revokes the first replacement', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({ organization, password }).create();
            const original = await login(organization, user);

            const firstReplacement = await refresh(organization, original.refreshToken);
            const secondReplacement = await refresh(organization, original.refreshToken);

            expect(secondReplacement.sessionId).toBe(original.sessionId);
            expect(await Token.getByAccessToken(firstReplacement.accessToken)).toBeUndefined();
            expect(await Token.getByAccessToken(original.accessToken)).toBeDefined();
            expect(await Token.getByAccessToken(secondReplacement.accessToken)).toBeDefined();

            const sessionTokens = await Token.where({ sessionId: original.sessionId });
            expect(sessionTokens.map((token) => token.id).sort()).toEqual(
                [original.id, secondReplacement.id].sort(),
            );

            const forkRequest = Request.buildJson(
                'POST',
                '/oauth/token',
                organization.getApiHost(),
                {
                    grant_type: 'refresh_token',
                    refresh_token: firstReplacement.refreshToken,
                },
            );
            await expect(testServer.test(endpoint, forkRequest)).rejects.toMatchObject({
                code: 'invalid_refresh_token',
            });
        });

        test('an SSO handoff refresh token can only be exchanged once', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({ organization }).create();
            const handoff = await SessionService.createSSOHandoff(user);

            const sessionToken = await refresh(organization, handoff.refreshToken);
            expect(sessionToken.sessionId).toBe(handoff.sessionId);

            await expect(refresh(organization, handoff.refreshToken)).rejects.toMatchObject({
                code: 'invalid_refresh_token',
            });
        });

        test('concurrent exchanges cannot fork an SSO handoff', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({ organization }).create();
            const handoff = await SessionService.createSSOHandoff(user);

            const exchanges = await Promise.allSettled([
                refresh(organization, handoff.refreshToken),
                refresh(organization, handoff.refreshToken),
            ]);

            expect(exchanges.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
            const rejected = exchanges.filter((result) => result.status === 'rejected');
            expect(rejected).toHaveLength(1);
            expect(rejected[0].reason).toMatchObject({ code: 'invalid_refresh_token' });
        });

        test('renewing an access token does not extend the session past its maximum length', async () => {
            const organization = await new OrganizationFactory({}).create();
            const admin = await new UserFactory({
                organization,
                password,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const token = await login(organization, admin, 'web');

            const sessionDuration = SESSION_DURATIONS.admin[SessionClientType.Browser].session;
            if (sessionDuration === null) {
                throw new Error('Expected browser administrator sessions to have a maximum length');
            }
            const sessionStartedAt = new Date(Date.now() - sessionDuration + DAY);
            sessionStartedAt.setMilliseconds(0);
            const userSession = await getSession(token);
            userSession.startedAt = sessionStartedAt;
            await userSession.save();

            const renewed = await refresh(organization, token.refreshToken);

            expect((await getSession(renewed)).startedAt).toEqual(sessionStartedAt);
            expect(renewed.refreshTokenValidUntil.getTime()).toBeLessThanOrEqual(
                sessionStartedAt.getTime() + sessionDuration,
            );
            expect(renewed.refreshTokenValidUntil.getTime()).toBeGreaterThan(Date.now());
        });

        test('a session that reached its maximum length cannot be renewed', async () => {
            const organization = await new OrganizationFactory({}).create();
            const admin = await new UserFactory({
                organization,
                password,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const token = await login(organization, admin, 'web');
            const sessionDuration = SESSION_DURATIONS.admin[SessionClientType.Browser].session;
            if (sessionDuration === null) {
                throw new Error('Expected browser administrator sessions to have a maximum length');
            }
            const userSession = await getSession(token);
            userSession.startedAt = new Date(Date.now() - sessionDuration - DAY);
            await userSession.save();
            token.refreshTokenValidUntil = new Date(Date.now() + DAY);
            await token.save();

            const otherSession = await login(organization, admin, 'web');

            const r = Request.buildJson('POST', '/oauth/token', organization.getApiHost(), {
                grant_type: 'refresh_token',
                refresh_token: token.refreshToken,
            });

            await expect(testServer.test(endpoint, r)).rejects.toMatchObject({
                code: 'invalid_refresh_token',
            });
            expect(await Token.getByAccessToken(otherSession.accessToken)).toBeDefined();

            await expect(testServer.test(endpoint, r)).rejects.toMatchObject({
                code: 'invalid_refresh_token',
            });
            expect(await Token.getByAccessToken(otherSession.accessToken)).toBeDefined();
        });
    });

    describe('rate limits', () => {
        const password = 'test-password-1234';

        beforeEach(async () => {
            await Database.delete('DELETE FROM `auth_rate_limits`');
            vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2035, 0, 1) });
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        function attempt(organization: Organization, username: string, ip: string) {
            const r = Request.buildJson('POST', '/oauth/token', organization.getApiHost(), {
                grant_type: 'password',
                username,
                password: 'wrong-password',
            });
            vi.spyOn(r, 'getIP').mockReturnValue(ip);
            return r;
        }

        test('spraying unknown accounts from one address is blocked', async () => {
            const organization = await new OrganizationFactory({}).create();

            for (let i = 0; i < 60; i++) {
                await expect(
                    testServer.test(
                        endpoint,
                        attempt(organization, `nobody${i}@example.com`, '1.2.3.4'),
                    ),
                ).rejects.toMatchObject({ code: 'invalid_username_or_password' });
            }

            await expect(
                testServer.test(endpoint, attempt(organization, 'nobody60@example.com', '1.2.3.4')),
            ).rejects.toMatchObject({ code: 'rate_limit' });

            // Another address keeps its own budget
            await expect(
                testServer.test(endpoint, attempt(organization, 'nobody60@example.com', '5.6.7.8')),
            ).rejects.toMatchObject({ code: 'invalid_username_or_password' });
        });

        test('guessing the password of one account is blocked, also from another address', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({ organization, password }).create();

            for (let i = 0; i < 10; i++) {
                await expect(
                    testServer.test(endpoint, attempt(organization, user.email, '1.2.3.4')),
                ).rejects.toMatchObject({ code: 'invalid_username_or_password' });
            }

            await expect(
                testServer.test(endpoint, attempt(organization, user.email, '5.6.7.8')),
            ).rejects.toMatchObject({ code: 'rate_limit' });
        });

        test('a correct password is refused once the account is blocked', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({ organization, password }).create();

            for (let i = 0; i < 10; i++) {
                await expect(
                    testServer.test(endpoint, attempt(organization, user.email, '1.2.3.4')),
                ).rejects.toMatchObject({ code: 'invalid_username_or_password' });
            }

            const r = Request.buildJson('POST', '/oauth/token', organization.getApiHost(), {
                grant_type: 'password',
                username: user.email,
                password,
            });
            await expect(testServer.test(endpoint, r)).rejects.toMatchObject({
                code: 'rate_limit',
            });
        });

        test('writing the username in another case does not create a new budget', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                email: 'victim@example.com',
                password,
            }).create();

            const variants = [user.email, 'VICTIM@example.com', 'Victim@Example.com'];

            for (let i = 0; i < 10; i++) {
                await expect(
                    testServer.test(
                        endpoint,
                        attempt(organization, variants[i % variants.length]!, '1.2.3.4'),
                    ),
                ).rejects.toMatchObject({ code: 'invalid_username_or_password' });
            }

            await expect(
                testServer.test(endpoint, attempt(organization, 'vIcTiM@example.com', '5.6.7.8')),
            ).rejects.toMatchObject({ code: 'rate_limit' });
        });

        test('a username in another case than the stored address can still log in', async () => {
            const organization = await new OrganizationFactory({}).create();
            await new UserFactory({
                organization,
                email: 'victim@example.com',
                password,
            }).create();

            const r = Request.buildJson('POST', '/oauth/token', organization.getApiHost(), {
                grant_type: 'password',
                username: 'Victim@Example.com',
                password,
            });
            expect((await testServer.test(endpoint, r)).body).toBeInstanceOf(TokenStruct);
        });

        test('an address without an account is limited the same way, so the limit does not reveal accounts', async () => {
            const organization = await new OrganizationFactory({}).create();

            const variants = ['nobody@example.com', 'NOBODY@example.com', 'Nobody@Example.com'];

            for (let i = 0; i < 10; i++) {
                await expect(
                    testServer.test(
                        endpoint,
                        attempt(organization, variants[i % variants.length]!, '1.2.3.4'),
                    ),
                ).rejects.toMatchObject({ code: 'invalid_username_or_password' });
            }

            await expect(
                testServer.test(endpoint, attempt(organization, 'nObOdY@example.com', '5.6.7.8')),
            ).rejects.toMatchObject({ code: 'rate_limit' });
        });

        test('a spelling that only MySQL matches to an account is refused, with and without an account', async () => {
            const organization = await new OrganizationFactory({}).create();
            await new UserFactory({
                organization,
                email: 'victim@example.com',
                password,
            }).create();

            // MySQL finds victim@example.com for each of the first group, so without the
            // refusal each one would be a way to guess with a new budget
            const spellings = [
                'victím@example.com',
                'vïctim@example.com',
                'victim@example.com\u200B',
                'victim@example.com ',
                'nöbody@example.com',
                'nobody@example.com ',
                // Longer than users.email, and not an email address
                'a'.repeat(250) + '@example.com',
                'victim',
            ];

            for (let i = 0; i < 3; i++) {
                for (const username of spellings) {
                    const r = Request.buildJson('POST', '/oauth/token', organization.getApiHost(), {
                        grant_type: 'password',
                        username,
                        // Also not with the correct password
                        password,
                    });
                    vi.spyOn(r, 'getIP').mockReturnValue('1.2.3.4');

                    await expect(testServer.test(endpoint, r)).rejects.toMatchObject({
                        code: 'invalid_username_or_password',
                    });
                }
            }

            // Nothing was counted for the account
            const [rows] = await Database.select('SELECT 1 FROM `auth_rate_limits` LIMIT 1');
            expect(rows).toHaveLength(0);
        });

        test('a username that is not an email address is refused in platform mode', async () => {
            TestUtils.setEnvironment('userMode', 'platform');
            const organization = await new OrganizationFactory({}).create();

            await expect(
                testServer.test(endpoint, attempt(organization, 'victim', '1.2.3.4')),
            ).rejects.toMatchObject({ code: 'invalid_username_or_password' });
        });

        test('an account that can sign in on every organization does not get a budget per organization', async () => {
            TestUtils.setEnvironment('userMode', 'organization');

            const organization = await new OrganizationFactory({}).create();
            const other = await new OrganizationFactory({}).create();

            // A platform level account has no organization of its own, and
            // getForAuthentication answers with it on every organization's host.
            const user = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
                password,
            }).create();
            expect(user.organizationId).toBeNull();

            for (let i = 0; i < 10; i++) {
                await expect(
                    testServer.test(
                        endpoint,
                        attempt(i % 2 === 0 ? organization : other, user.email, '1.2.3.4'),
                    ),
                ).rejects.toMatchObject({ code: 'invalid_username_or_password' });
            }

            await expect(
                testServer.test(endpoint, attempt(organization, user.email, '5.6.7.8')),
            ).rejects.toMatchObject({ code: 'rate_limit' });

            await expect(
                testServer.test(endpoint, attempt(other, user.email, '5.6.7.8')),
            ).rejects.toMatchObject({ code: 'rate_limit' });
        });

        test('parallel guesses do not get past the account limit', async () => {
            const organization = await new OrganizationFactory({}).create();

            // Slow enough that all attempts are waiting on the password check at once
            const login = vi.spyOn(User, 'login').mockImplementation(async () => {
                await new Promise((resolve) => setTimeout(resolve, 50));
                return undefined;
            });

            try {
                const results = await Promise.allSettled(
                    Array.from({ length: 15 }, () =>
                        testServer.test(
                            endpoint,
                            attempt(organization, 'victim@example.com', '1.2.3.4'),
                        ),
                    ),
                );

                // The password is only checked for the attempts within the limit
                expect(login).toHaveBeenCalledTimes(10);
                expect(
                    results.filter(
                        (r) =>
                            r.status === 'rejected' &&
                            (r.reason as { code?: string }).code === 'rate_limit',
                    ),
                ).toHaveLength(5);
            } finally {
                login.mockRestore();
            }
        });

        test('the longer windows keep counting after a shorter window ends', async () => {
            const organization = await new OrganizationFactory({}).create();
            const [fiveMinutes, hour] = passwordLoginUsernameLimiter.windows;
            const start = Date.now();

            const fail = () =>
                testServer.test(endpoint, attempt(organization, 'nobody@example.com', '1.2.3.4'));

            // 30 per hour
            for (let i = 0; i < 30; i++) {
                if (i % 10 === 0) {
                    passwordLoginIPLimiter.reset();
                    vi.setSystemTime(start + (i / 10) * fiveMinutes.duration);
                }
                await expect(fail()).rejects.toMatchObject({
                    code: 'invalid_username_or_password',
                });
            }

            vi.setSystemTime(start + 3 * fiveMinutes.duration);
            await expect(fail()).rejects.toMatchObject({ code: 'rate_limit' });

            // 40 per 12 hours
            vi.setSystemTime(start + hour.duration);
            passwordLoginIPLimiter.reset();
            for (let i = 0; i < 10; i++) {
                await expect(fail()).rejects.toMatchObject({
                    code: 'invalid_username_or_password',
                });
            }

            vi.setSystemTime(start + 2 * hour.duration);
            await expect(fail()).rejects.toMatchObject({ code: 'rate_limit' });
        });

        test('a successful login does not erase earlier failures', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({ organization, password }).create();
            const fail = () =>
                testServer.test(endpoint, attempt(organization, user.email, '1.2.3.4'));

            for (let i = 0; i < 9; i++) {
                await expect(fail()).rejects.toMatchObject({
                    code: 'invalid_username_or_password',
                });
            }

            const r = Request.buildJson('POST', '/oauth/token', organization.getApiHost(), {
                grant_type: 'password',
                username: user.email,
                password,
            });
            expect((await testServer.test(endpoint, r)).body).toBeInstanceOf(TokenStruct);

            await expect(fail()).rejects.toMatchObject({ code: 'invalid_username_or_password' });
            await expect(fail()).rejects.toMatchObject({ code: 'rate_limit' });
        });

        test('a successful login does not count towards the account limit', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({ organization, password }).create();

            for (let i = 0; i < 11; i++) {
                const r = Request.buildJson('POST', '/oauth/token', organization.getApiHost(), {
                    grant_type: 'password',
                    username: user.email,
                    password,
                });
                vi.spyOn(r, 'getIP').mockReturnValue('1.2.3.4');

                const response = await testServer.test(endpoint, r);
                expect(response.body).toBeInstanceOf(TokenStruct);
            }
        });
    });
});
