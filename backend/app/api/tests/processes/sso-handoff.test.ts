import { OrganizationFactory, Token, UserFactory } from '@stamhoofd/models';
import { Request } from '@stamhoofd/node-endpoints';
import { LoginMethod, LoginMethodConfig, LoginProviderType } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { SessionService } from '../../src/services/SessionService.js';
import { startPair } from './pair.js';

async function setup() {
    TestUtils.setEnvironment('userMode', 'organization');
    const organization = await new OrganizationFactory({}).create();
    organization.meta.loginMethods.set(LoginMethod.SSO, LoginMethodConfig.create({}));
    await organization.save();
    const host = organization.getApiHost();
    const start = Request.buildJson('GET', '/openid/start', host);
    start.query = {
        provider: LoginProviderType.SSO,
        spaState: 'test-client-state',
        reauthenticate: false,
    };
    return {
        organization,
        host,
        start,
        ...(await startPair(new URL('./sso-handoff.ts', import.meta.url))),
    };
}

test('a provider callback on B completes a login started on A', async () => {
    const { a, b, host, start, organization } = await setup();
    const started = await a.request(start);
    expect(started.status).toBe(302);
    const cookie = started.headers['set-cookie']![0].split(';')[0];
    const callback = Request.buildJson(
        'POST',
        '/openid/callback',
        host,
        Object.fromEntries(new URL(started.headers.location!).searchParams),
    );
    callback.headers.cookie = cookie;
    const result = await b.request(callback);
    expect(result).toMatchObject({ status: 302 });
    const redirect = new URL(result.headers.location!);
    expect(redirect.searchParams.get('s')).toBe('test-client-state');
    expect(redirect.searchParams.has('error')).toBe(false);
    const token = await Token.getByRefreshToken(redirect.searchParams.get('oid_rt')!);
    expect(token?.user).toMatchObject({
        organizationId: organization.id,
        email: 'handoff@example.com',
    });
}, 30_000);

test('an account linking token issued on A works once across both APIs', async () => {
    const { a, b, host, start, organization } = await setup();
    const user = await new UserFactory({ organization }).create();
    const token = await SessionService.createSession(user);
    const issued = await a.request(Request.buildJson('POST', '/openid/auth-token', host), token);
    expect(issued).toMatchObject({ status: 200, body: { ssoAuthToken: expect.any(String) } });
    start.query = {
        ...start.query,
        authToken: (issued.body as { ssoAuthToken: string }).ssoAuthToken,
    };
    expect(await b.request(start)).toMatchObject({
        status: 302,
        headers: { 'set-cookie': [expect.stringContaining('oid_session_id=')] },
    });
    expect(await a.request(start)).toMatchObject({ status: 401 });
}, 30_000);
