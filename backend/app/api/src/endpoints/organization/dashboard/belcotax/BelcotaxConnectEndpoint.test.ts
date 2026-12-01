import { EmailMocker } from '@stamhoofd/email';
import {
    BelcotaxApiLog,
    BelcotaxApiLogAction,
    BelcotaxConnection,
    BelcotaxOidcLogin,
} from '@stamhoofd/models';
import { Permissions } from '@stamhoofd/structures';
import type { BelcotaxConnection as BelcotaxConnectionStruct } from '@stamhoofd/structures/belcotax/BelcotaxConnection.js';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { Formatter } from '@stamhoofd/utility';
import type { BelcotaxFodMocker } from '../../../../../tests/helpers/BelcotaxFodMocker.js';
import { BelcotaxFodDecision } from '../../../../../tests/helpers/BelcotaxFodMocker.js';
import { initAdmin } from '../../../../../tests/init/initAdmin.js';
import {
    belcotaxCompanyNumber,
    belcotaxLocalIssuer,
    belcotaxRedirectUri,
    belcotaxRequest,
    callBelcotaxCallback,
    completeBelcotaxConnect,
    connectBelcotax,
    initBelcotaxApi,
    initBelcotaxOrganization,
    initBelcotaxPlatform,
    openBelcotaxStartUrl,
    requestBelcotaxStartUrl,
    startBelcotaxConnect,
} from '../../../../../tests/init/initBelcotax.js';
import { VersionMiddleware } from '@stamhoofd/backend-middleware';
import { Request } from '@stamhoofd/node-endpoints';
import { BelcotaxConfig } from '../../../../services/belcotax/connection/BelcotaxConfig.js';
import { BelcotaxOidcClient } from '../../../../services/belcotax/connection/BelcotaxOidcClient.js';
import { BelcotaxConnectEndpoint } from './BelcotaxConnectEndpoint.js';
import { GetBelcotaxConnectionsEndpoint } from './GetBelcotaxConnectionsEndpoint.js';

describe('Endpoint.BelcotaxConnect', () => {
    let fod: BelcotaxFodMocker;

    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'organization');
        fod = initBelcotaxApi();
    });

    // createdAt has no milliseconds, so the order of one login is reconstructed from the actions
    const order = [
        BelcotaxApiLogAction.Authorize,
        BelcotaxApiLogAction.TokenExchange,
        BelcotaxApiLogAction.TokenRefresh,
        BelcotaxApiLogAction.ApiCall,
        BelcotaxApiLogAction.Callback,
        BelcotaxApiLogAction.Connect,
    ];

    async function getLogs(organizationId: string) {
        const logs = await BelcotaxApiLog.select().where('organizationId', organizationId).fetch();
        return logs.sort((a, b) => order.indexOf(a.action) - order.indexOf(b.action));
    }

    function getTokenRequests() {
        return fod.requests.filter((r) => r.path.endsWith('/access_token'));
    }

    async function countConnections(organizationId: string) {
        return await BelcotaxConnection.select().where('organizationId', organizationId).count();
    }

    test('returns the authorize URL of FOD with PKCE and the KBO number', async () => {
        const context = await initBelcotaxOrganization();
        const url = new URL(await startBelcotaxConnect(context, context.company.id));

        expect(url.origin + url.pathname).toBe(
            'https://fediamapi-a.minfin.be/sso/oauth2/authorize',
        );
        expect(Object.fromEntries(url.searchParams)).toMatchObject({
            response_type: 'code',
            client_id: BelcotaxConfig.clientId,
            scope: 'openid profile belcotax-manage-api',
            redirect_uri: 'https://' + STAMHOOFD.domains.api + '/oauth/belcotax',
            code_challenge_method: 'S256',
            claims: JSON.stringify({ ecb: belcotaxCompanyNumber }),
        });
        // Unpadded SHA-256 (§4.2.1)
        expect(url.searchParams.get('code_challenge')).toMatch(/^[\w-]{43}$/);
        expect(url.searchParams.get('state')!.length).toBeGreaterThan(20);
        expect(url.searchParams.get('nonce')!.length).toBeGreaterThan(20);

        const login = await BelcotaxOidcLogin.select()
            .where('state', url.searchParams.get('state')!)
            .first(true);
        expect(login).toMatchObject({
            organizationId: context.organization.id,
            companyNumber: belcotaxCompanyNumber,
            userId: context.admin.id,
            nonce: url.searchParams.get('nonce'),
        });

        const logs = await getLogs(context.organization.id);
        expect(logs).toMatchObject([
            {
                action: BelcotaxApiLogAction.Authorize,
                companyNumber: belcotaxCompanyNumber,
                userId: context.admin.id,
                success: true,
            },
        ]);
    });

    test('a legal representative connects the company', async () => {
        const context = await initBelcotaxOrganization();
        const location = await connectBelcotax(fod, context, context.company.id);

        expect(location.origin + location.pathname).toBe(belcotaxRedirectUri());
        expect(location.searchParams.get('belcotax_result')).toBe('approved');
        expect(location.searchParams.get('belcotax_state')).toBe('spa-state-1234567890');

        const connection = await BelcotaxConnection.getFor(
            context.organization.id,
            belcotaxCompanyNumber,
        );
        expect(connection).toMatchObject({
            representativeName: 'An Claes',
            userId: context.admin.id,
        });
        expect(connection!.refreshToken).toBeTruthy();
        expect(connection!.validUntil.getTime()).toBeGreaterThan(
            Date.now() + 6.9 * 24 * 60 * 60 * 1000,
        );

        // The client assertion was sent and accepted by the token endpoint
        expect(getTokenRequests()[0].body).toMatchObject({
            grant_type: 'authorization_code',
            client_id: BelcotaxConfig.clientId,
            client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
            redirect_uri: BelcotaxConfig.redirectUri,
        });

        const response = await belcotaxRequest<BelcotaxConnectionStruct[]>(
            new GetBelcotaxConnectionsEndpoint(),
            'GET',
            '/belcotax/connections',
            context.host,
            context.token,
        );
        expect(response.body).toHaveLength(1);
        expect(response.body[0]).toMatchObject({
            organizationId: context.organization.id,
            companyNumber: belcotaxCompanyNumber,
            representativeName: 'An Claes',
            hasAuthProblem: false,
        });
        expect(JSON.stringify(response.body)).not.toContain(connection!.refreshToken!);

        const logs = await getLogs(context.organization.id);
        expect(logs.map((l) => [l.action, l.success])).toEqual([
            [BelcotaxApiLogAction.Authorize, true],
            [BelcotaxApiLogAction.TokenExchange, true],
            [BelcotaxApiLogAction.Callback, true],
            [BelcotaxApiLogAction.Connect, true],
        ]);
        expect(logs[2]).toMatchObject({ representativeName: 'An Claes' });
        expect(logs[3]).toMatchObject({
            representativeName: 'An Claes',
            connectionId: connection!.id,
        });
        expect(JSON.stringify(logs)).not.toContain(connection!.refreshToken!);
    });

    test('a new login for the same company replaces the connection', async () => {
        const context = await initBelcotaxOrganization();
        await connectBelcotax(fod, context, context.company.id);
        const first = (await BelcotaxConnection.getFor(
            context.organization.id,
            belcotaxCompanyNumber,
        ))!;
        first.connectedAt = new Date('2026-01-05T10:00:00Z');
        await first.save();

        fod.representative = { firstName: 'Jan', lastName: 'Peeters' };
        const { admin: otherAdmin, adminToken: otherToken } = await initAdmin({
            organization: context.organization,
        });
        await connectBelcotax(fod, { host: context.host, token: otherToken }, context.company.id);

        const connections = await BelcotaxConnection.select()
            .where('organizationId', context.organization.id)
            .fetch();
        expect(connections).toHaveLength(1);
        expect(connections[0]).toMatchObject({
            id: first.id,
            representativeName: 'Jan Peeters',
            userId: otherAdmin.id,
            createdAt: first.createdAt,
        });
        expect(connections[0].refreshToken).not.toBe(first.refreshToken);
        expect(connections[0].connectedAt.getTime()).toBeGreaterThan(Date.now() - 60 * 1000);
    });

    test('FOD may return to the callback with a trailing slash', async () => {
        const context = await initBelcotaxOrganization();
        const query = fod.login(
            await startBelcotaxConnect(context, context.company.id),
            BelcotaxFodDecision.Approve,
        );
        const location = await callBelcotaxCallback(query, { url: '/oauth/belcotax/' });

        expect(location.searchParams.get('belcotax_result')).toBe('approved');
    });

    test('FOD refuses someone who is not a legal representative and nothing changes', async () => {
        const context = await initBelcotaxOrganization();
        const query = fod.login(
            await startBelcotaxConnect(context, context.company.id),
            BelcotaxFodDecision.NotRepresentative,
        );
        const location = await callBelcotaxCallback(query);

        expect(location.searchParams.get('belcotax_result')).toBe('error');
        expect(location.searchParams.get('belcotax_error')).toContain(
            'geen wettelijk vertegenwoordiger',
        );
        expect(location.searchParams.get('belcotax_error')).toContain('0662.348.959');
        expect(
            await BelcotaxConnection.getFor(context.organization.id, belcotaxCompanyNumber),
        ).toBeNull();
        // No token request without a code
        expect(getTokenRequests()).toHaveLength(0);

        const logs = await getLogs(context.organization.id);
        expect(logs.at(-1)).toMatchObject({
            action: BelcotaxApiLogAction.Callback,
            success: false,
        });
        expect(logs.at(-1)!.error).toContain('no rights');
    });

    test('an unexpected error is mailed to the developers, a refusal is not', async () => {
        const context = await initBelcotaxOrganization();
        const developerMails = async () =>
            (await EmailMocker.transactional.getSucceededEmails()).filter(
                (e) =>
                    e.subject.startsWith('Belcotax: ') && e.html?.includes(context.organization.id),
            );

        const refused = await callBelcotaxCallback(
            fod.login(
                await startBelcotaxConnect(context, context.company.id),
                BelcotaxFodDecision.NotRepresentative,
            ),
        );
        expect(refused.searchParams.get('belcotax_result')).toBe('error');
        expect(await developerMails()).toHaveLength(0);

        const verify = vi
            .spyOn(BelcotaxOidcClient, 'completeLogin')
            .mockRejectedValueOnce(new TypeError('Cannot read properties of undefined'));
        try {
            const location = await callBelcotaxCallback(
                fod.login(
                    await startBelcotaxConnect(context, context.company.id),
                    BelcotaxFodDecision.Approve,
                ),
            );
            expect(location.searchParams.get('belcotax_result')).toBe('error');
        } finally {
            verify.mockRestore();
        }

        const mails = await developerMails();
        expect(mails).toHaveLength(1);
        expect(mails[0].subject).toBe('Belcotax: verbinden mislukt door een onverwachte fout');
        expect(mails[0].html).toContain(Formatter.escapeHtml(context.organization.name));
        expect(mails[0].html).toContain('Cannot read properties of undefined');
        expect(mails[0].html).not.toContain('Claes');
    });

    test('an ID token with another nonce is refused', async () => {
        const context = await initBelcotaxOrganization();
        const query = fod.login(
            await startBelcotaxConnect(context, context.company.id),
            BelcotaxFodDecision.Approve,
        );
        fod.idTokenOverrides = { nonce: 'another-login' };
        const location = await callBelcotaxCallback(query);

        expect(location.searchParams.get('belcotax_result')).toBe('error');
        expect(
            await BelcotaxConnection.getFor(context.organization.id, belcotaxCompanyNumber),
        ).toBeNull();
        expect((await getLogs(context.organization.id)).at(-1)!.error).toContain('nonce mismatch');
    });

    test('a refused login keeps the existing connection', async () => {
        const context = await initBelcotaxOrganization();
        await connectBelcotax(fod, context, context.company.id);
        const before = await BelcotaxConnection.getFor(
            context.organization.id,
            belcotaxCompanyNumber,
        );

        const query = fod.login(
            await startBelcotaxConnect(context, context.company.id),
            BelcotaxFodDecision.Cancel,
        );
        const location = await callBelcotaxCallback(query);
        expect(location.searchParams.get('belcotax_error')).toContain('geen toestemming');

        const after = await BelcotaxConnection.getFor(
            context.organization.id,
            belcotaxCompanyNumber,
        );
        expect(after!.refreshToken).toBe(before!.refreshToken);
    });

    test('a login for another company is refused', async () => {
        const context = await initBelcotaxOrganization();
        const query = fod.login(
            await startBelcotaxConnect(context, context.company.id),
            BelcotaxFodDecision.Approve,
            '0999999031',
        );
        const location = await callBelcotaxCallback(query);

        expect(location.searchParams.get('belcotax_result')).toBe('error');
        expect(location.searchParams.get('belcotax_error')).toContain('0999.999.031');
        expect(await countConnections(context.organization.id)).toBe(0);
    });

    test('a callback can only be used once', async () => {
        const context = await initBelcotaxOrganization();
        const query = fod.login(
            await startBelcotaxConnect(context, context.company.id),
            BelcotaxFodDecision.Approve,
        );
        const [first, replay] = await Promise.all([
            callBelcotaxCallback(query),
            callBelcotaxCallback(query),
        ]);

        expect([first, replay].map((l) => l.searchParams.get('belcotax_result')).sort()).toEqual([
            'approved',
            'error',
        ]);
        // Only the callback that got the login exchanged the code
        expect(getTokenRequests()).toHaveLength(1);

        const again = await callBelcotaxCallback(query);
        expect(again.searchParams.get('belcotax_result')).toBe('error');
        expect(again.origin).toBe('https://' + STAMHOOFD.domains.dashboard);
        expect(getTokenRequests()).toHaveLength(1);
    });

    test('coming back from FOD changes nothing until the user who started the login completes it', async () => {
        const context = await initBelcotaxOrganization();
        const { adminToken: otherToken } = await initAdmin({ organization: context.organization });
        const otherOrganization = await initBelcotaxOrganization();
        const location = await callBelcotaxCallback(
            fod.login(
                await startBelcotaxConnect(context, context.company.id),
                BelcotaxFodDecision.Approve,
            ),
        );
        expect(location.searchParams.get('belcotax_result')).toBe('approved');
        expect(await countConnections(context.organization.id)).toBe(0);

        // The key reached the browser of someone else, for example a representative who was sent
        // the link to FOD
        for (const other of [{ host: context.host, token: otherToken }, otherOrganization]) {
            await expect(completeBelcotaxConnect(other, location)).rejects.toThrow(
                STExpect.simpleError({ code: 'belcotax_unusable_login' }),
            );
        }

        // Nor can the login end up in another organization of the same user
        expect(
            await BelcotaxOidcLogin.complete(location.searchParams.get('belcotax_key')!, {
                userId: context.admin.id,
                organizationId: otherOrganization.organization.id,
            }),
        ).toBeNull();

        // Whoever started the login knows the state, but not the key
        const withState = new URL(location);
        const login = await BelcotaxOidcLogin.select()
            .where('organizationId', context.organization.id)
            .first(true);
        for (const guess of ['', login.state, login.spaState, login.id]) {
            withState.searchParams.set('belcotax_key', guess);
            await expect(completeBelcotaxConnect(context, withState)).rejects.toThrow(
                STExpect.simpleError({ code: 'belcotax_unusable_login' }),
            );
        }
        expect(await countConnections(context.organization.id)).toBe(0);
        expect(await countConnections(otherOrganization.organization.id)).toBe(0);

        const results = await Promise.allSettled([
            completeBelcotaxConnect(context, location),
            completeBelcotaxConnect(context, location),
        ]);
        expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
        expect(await countConnections(context.organization.id)).toBe(1);
        // The tokens of the login are only kept in the connection
        expect(await BelcotaxOidcLogin.getByID(login.id)).toBeUndefined();
    });

    test('the login gives the browser that opened the link a cookie', async () => {
        const context = await initBelcotaxOrganization();
        const startUrl = await requestBelcotaxStartUrl(context, context.company.id);
        expect(startUrl.origin + startUrl.pathname).toBe(
            'https://' + STAMHOOFD.domains.api + '/oauth/belcotax/start',
        );

        const { response } = await openBelcotaxStartUrl(startUrl);
        const cookies = response.headers['set-cookie'] as string[];
        expect(cookies).toHaveLength(1);
        expect(cookies[0]).toMatch(/^__Host-belcotax-login-[\w-]+=[\w-]{43}; /);
        expect(cookies[0].split('; ')).toEqual(
            expect.arrayContaining(['Path=/', 'HttpOnly', 'Secure', 'SameSite=Lax']),
        );
        expect(cookies[0]).not.toContain('Domain');
    });

    test('a browser that was only sent the link to FOD can not finish the login', async () => {
        const context = await initBelcotaxOrganization();
        const administrator = new Map<string, string>();
        const query = fod.login(
            await startBelcotaxConnect(context, context.company.id, administrator),
            BelcotaxFodDecision.Approve,
        );

        const location = await callBelcotaxCallback(query, { browser: new Map() });
        expect(location.searchParams.get('belcotax_result')).toBe('error');
        expect(location.searchParams.get('belcotax_error')).toContain('andere browser');
        expect(location.searchParams.get('belcotax_key')).toBeNull();

        // Nor can the administrator use the URL the representative came back to
        const forwarded = await callBelcotaxCallback(query, { browser: administrator });
        expect(forwarded.searchParams.get('belcotax_result')).toBe('error');
        expect(getTokenRequests()).toHaveLength(0);
        expect(await countConnections(context.organization.id)).toBe(0);
    });

    test('the cookie of another login does not count', async () => {
        const context = await initBelcotaxOrganization();
        const browser = new Map<string, string>();
        const authorizeUrl = await startBelcotaxConnect(context, context.company.id, browser);
        const [name] = browser.keys();
        const other = new Map<string, string>();
        await startBelcotaxConnect(context, context.company.id, other);
        const [otherValue] = other.values();

        const location = await callBelcotaxCallback(
            fod.login(authorizeUrl, BelcotaxFodDecision.Approve),
            { browser: new Map([[name, otherValue]]) },
        );
        expect(location.searchParams.get('belcotax_result')).toBe('error');
        expect(getTokenRequests()).toHaveLength(0);
    });

    test('the link to start a login works once and has to be opened right away', async () => {
        const context = await initBelcotaxOrganization();
        const used = await requestBelcotaxStartUrl(context, context.company.id);
        await openBelcotaxStartUrl(used);

        const expired = await requestBelcotaxStartUrl(context, context.company.id);
        const login = await BelcotaxOidcLogin.select()
            .where('startTicket', expired.searchParams.get('ticket')!)
            .first(true);
        expect(login.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 61 * 1000);
        login.expiresAt = new Date(Date.now() - 1000);
        await login.save();

        for (const url of [used, expired]) {
            const { location, response } = await openBelcotaxStartUrl(url);
            expect(location.origin + location.pathname).toBe(belcotaxRedirectUri());
            expect(location.searchParams.get('belcotax_error')).toContain('verlopen');
            expect(location.searchParams.get('belcotax_state')).toBe('spa-state-1234567890');
            expect(response.headers['set-cookie']).toBeUndefined();
        }

        const unknown = new URL(BelcotaxConfig.startUri);
        const { location } = await openBelcotaxStartUrl(unknown);
        expect(location.origin).toBe('https://' + STAMHOOFD.domains.dashboard);
        expect(location.searchParams.get('belcotax_result')).toBe('error');
    });

    test('the browser returns to the dashboard when the login can not start', async () => {
        const context = await initBelcotaxOrganization();
        const startUrl = await requestBelcotaxStartUrl(context, context.company.id);
        const authorization = vi
            .spyOn(BelcotaxOidcClient, 'getAuthorizationUrl')
            .mockRejectedValueOnce(new TypeError('fetch failed'));
        try {
            const { location } = await openBelcotaxStartUrl(startUrl);
            expect(location.origin + location.pathname).toBe(belcotaxRedirectUri());
            expect(location.searchParams.get('belcotax_error')).toContain('Er ging iets mis');
        } finally {
            authorization.mockRestore();
        }
        expect(await getLogs(context.organization.id)).toMatchObject([
            { action: BelcotaxApiLogAction.Authorize, success: false },
        ]);
    });

    test('the pages a browser opens need no version', () => {
        TestUtils.setEnvironment('environment', 'production');
        const defaultVersion = Request.defaultVersion;
        Request.defaultVersion = undefined;
        TestUtils.scheduleAfterThisTest(() => {
            Request.defaultVersion = defaultVersion;
        });
        const middleware = new VersionMiddleware({
            latestVersions: { android: 1, ios: 1, web: 1 },
            minimumVersion: 1,
        });
        const open = (url: string) =>
            middleware.handleRequest(
                new Request({ method: 'GET', url, host: STAMHOOFD.domains.api }),
            );

        for (const uri of [BelcotaxConfig.startUri, BelcotaxConfig.redirectUri]) {
            expect(() => open(new URL(uri).pathname)).not.toThrow();
        }
        expect(() => open('/belcotax/connections')).toThrow();
    });

    test('a login that is not completed in time is refused', async () => {
        const context = await initBelcotaxOrganization();
        const location = await callBelcotaxCallback(
            fod.login(
                await startBelcotaxConnect(context, context.company.id),
                BelcotaxFodDecision.Approve,
            ),
        );
        const login = await BelcotaxOidcLogin.select()
            .where('organizationId', context.organization.id)
            .first(true);
        login.expiresAt = new Date(Date.now() - 1000);
        await login.save();

        await expect(completeBelcotaxConnect(context, location)).rejects.toThrow(
            STExpect.simpleError({ code: 'belcotax_unusable_login' }),
        );
        expect(await countConnections(context.organization.id)).toBe(0);
    });

    test('an expired login is refused', async () => {
        const context = await initBelcotaxOrganization();
        const query = fod.login(
            await startBelcotaxConnect(context, context.company.id),
            BelcotaxFodDecision.Approve,
        );
        const login = await BelcotaxOidcLogin.select().where('state', query.state).first(true);
        login.expiresAt = new Date(Date.now() - 1000);
        await login.save();

        const location = await callBelcotaxCallback(query);

        expect(location.searchParams.get('belcotax_result')).toBe('error');
        expect(location.searchParams.get('belcotax_error')).toContain('verlopen');
        // The page that started the login only shows results with its own state
        expect(location.origin + location.pathname).toBe(belcotaxRedirectUri());
        expect(location.searchParams.get('belcotax_state')).toBe('spa-state-1234567890');
        expect(getTokenRequests()).toHaveLength(0);
        expect(await countConnections(context.organization.id)).toBe(0);
    });

    test('a callback from another issuer is refused', async () => {
        const context = await initBelcotaxOrganization();
        const query = fod.login(
            await startBelcotaxConnect(context, context.company.id),
            BelcotaxFodDecision.Approve,
        );
        const location = await callBelcotaxCallback({
            ...query,
            iss: 'https://evil.example/sso/oauth2',
        });

        expect(location.searchParams.get('belcotax_result')).toBe('error');
        expect(await countConnections(context.organization.id)).toBe(0);
    });

    test('the local environment finds the endpoints of Keycloak in its discovery document', async () => {
        fod.stop();
        fod = initBelcotaxApi('local');
        const context = await initBelcotaxOrganization();
        const authorizeUrl = await startBelcotaxConnect(context, context.company.id);
        expect(
            authorizeUrl.startsWith(belcotaxLocalIssuer + '/protocol/openid-connect/auth?'),
        ).toBe(true);
        expect(new URL(authorizeUrl).searchParams.get('client_id')).toBe('stamhoofd-belcotax');

        const location = await callBelcotaxCallback(
            fod.login(authorizeUrl, BelcotaxFodDecision.Approve),
        );
        expect(location.searchParams.get('belcotax_result')).toBe('approved');
        expect(fod.requests.map((r) => r.path)).toContain(
            '/dex/realms/belcotax/protocol/openid-connect/token',
        );
    });

    test('only a company with a KBO number can connect', async () => {
        const context = await initBelcotaxOrganization();
        await expect(startBelcotaxConnect(context, context.withoutNumber.id)).rejects.toThrow(
            STExpect.simpleError({ code: 'belcotax_missing_company_number' }),
        );
    });

    test('an organization can only connect its own companies', async () => {
        const context = await initBelcotaxOrganization();
        const other = await initBelcotaxOrganization();
        await expect(startBelcotaxConnect(context, other.company.id)).rejects.toThrow(
            STExpect.simpleError({ code: 'invalid_field' }),
        );
        await expect(
            startBelcotaxConnect(context, { companyNumber: belcotaxCompanyNumber }),
        ).rejects.toThrow(STExpect.simpleError({ code: 'invalid_field' }));
    });

    test('only returns to the dashboard', async () => {
        const context = await initBelcotaxOrganization();
        await expect(
            belcotaxRequest(
                new BelcotaxConnectEndpoint(),
                'POST',
                '/belcotax/connect',
                context.host,
                context.token,
                {
                    companyId: context.company.id,
                    companyNumber: null,
                    redirectUri: 'https://evil.example/',
                    spaState: 'spa-state-1234567890',
                },
            ),
        ).rejects.toThrow(STExpect.simpleError({ code: 'invalid_redirect_uri' }));
    });

    test('requires full access and the feature flag', async () => {
        const context = await initBelcotaxOrganization();
        const { adminToken: writeToken } = await initAdmin({
            organization: context.organization,
            permissions: Permissions.create({ level: PermissionLevel.Write }),
        });
        await expect(
            startBelcotaxConnect({ host: context.host, token: writeToken }, context.company.id),
        ).rejects.toThrow(STExpect.simpleError({ code: 'permission_denied' }));
        await expect(
            belcotaxRequest(
                new GetBelcotaxConnectionsEndpoint(),
                'GET',
                '/belcotax/connections',
                context.host,
                writeToken,
            ),
        ).rejects.toThrow(STExpect.simpleError({ code: 'permission_denied' }));
        await expect(
            completeBelcotaxConnect(
                { host: context.host, token: writeToken },
                new URL(belcotaxRedirectUri()),
            ),
        ).rejects.toThrow(STExpect.simpleError({ code: 'permission_denied' }));

        const other = await initBelcotaxOrganization({ featureFlag: false });
        await expect(startBelcotaxConnect(other, other.company.id)).rejects.toThrow(
            STExpect.simpleError({ code: 'not_available' }),
        );
        await expect(
            belcotaxRequest(
                new GetBelcotaxConnectionsEndpoint(),
                'GET',
                '/belcotax/connections',
                other.host,
                other.token,
            ),
        ).rejects.toThrow(STExpect.simpleError({ code: 'not_available' }));
    });

    test('is unavailable without a client ID or local issuer', async () => {
        TestUtils.setEnvironment('BELCOTAX_CLIENT_ID', undefined);
        TestUtils.setEnvironment('BELCOTAX_ISSUER', undefined);
        const context = await initBelcotaxOrganization();
        await expect(startBelcotaxConnect(context, context.company.id)).rejects.toThrow(
            STExpect.simpleError({ code: 'belcotax_not_configured' }),
        );
    });

    describe('platform', () => {
        const platformCompanyNumber = '0663895516';

        beforeEach(() => {
            TestUtils.setEnvironment('userMode', 'platform');
        });

        test('a platform administrator connects a company of the platform', async () => {
            const platform = await initBelcotaxPlatform();
            const location = await connectBelcotax(fod, platform, {
                companyNumber: '0663.895.516',
            });
            expect(location.searchParams.get('belcotax_result')).toBe('approved');

            const connection = await BelcotaxConnection.getFor(null, platformCompanyNumber);
            expect(connection).toMatchObject({
                organizationId: null,
                userId: platform.admin.id,
                representativeName: 'An Claes',
            });

            const response = await belcotaxRequest<BelcotaxConnectionStruct[]>(
                new GetBelcotaxConnectionsEndpoint(),
                'GET',
                '/belcotax/connections',
                platform.host,
                platform.token,
            );
            expect(response.body.map((c) => [c.organizationId, c.companyNumber])).toEqual([
                [null, platformCompanyNumber],
            ]);

            // Connecting again replaces it
            await connectBelcotax(fod, platform, { companyNumber: platformCompanyNumber });
            const connections = await BelcotaxConnection.select()
                .where('organizationId', null)
                .andWhere('companyNumber', platformCompanyNumber)
                .fetch();
            expect(connections.map((c) => c.id)).toEqual([connection!.id]);
        });

        test('the KBO number of the login has to match', async () => {
            const platform = await initBelcotaxPlatform();
            const query = fod.login(
                await startBelcotaxConnect(platform, { companyNumber: platformCompanyNumber }),
                BelcotaxFodDecision.Approve,
                belcotaxCompanyNumber,
            );
            const location = await callBelcotaxCallback(query);

            expect(location.searchParams.get('belcotax_error')).toContain('0662.348.959');
            expect(await BelcotaxConnection.getFor(null, platformCompanyNumber)).toBeNull();
            expect(await BelcotaxConnection.getFor(null, belcotaxCompanyNumber)).toBeNull();
        });

        test('only a platform administrator connects the platform', async () => {
            const platform = await initBelcotaxPlatform();
            const context = await initBelcotaxOrganization();

            // An administrator of an organization, without its organization scope
            await expect(
                startBelcotaxConnect(
                    { host: platform.host, token: context.token },
                    { companyNumber: platformCompanyNumber },
                ),
            ).rejects.toThrow(STExpect.simpleError({ code: 'permission_denied' }));
            await expect(
                belcotaxRequest(
                    new GetBelcotaxConnectionsEndpoint(),
                    'GET',
                    '/belcotax/connections',
                    platform.host,
                    context.token,
                ),
            ).rejects.toThrow(STExpect.simpleError({ code: 'permission_denied' }));

            await expect(
                startBelcotaxConnect(platform, { companyNumber: '0662.348.958' }),
            ).rejects.toThrow(STExpect.simpleError({ code: 'belcotax_missing_company_number' }));
        });
    });
});
