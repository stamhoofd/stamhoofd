import { Platform, TenantFactory, UserFactory } from '@stamhoofd/models';
import { Request } from '@stamhoofd/node-endpoints';
import {
    Permissions,
    Platform as PlatformStruct,
    PlatformConfig,
    PlatformPrivateConfig,
} from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { SessionService } from '../../src/services/SessionService.js';
import { startPair } from './pair.js';

test('a warm API enforces a changed MFA policy and refreshes the public parent', async () => {
    TestUtils.setEnvironment('userMode', 'platform');
    const root = await Platform.getForEditing();
    const child = await new TenantFactory({ parentTenant: root }).create();
    const password = 'test-password-1234';
    const admin = await new UserFactory({
        password,
        globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
    }).create();
    const token = await SessionService.createSession(admin);
    const { a, b } = await startPair();
    const host = STAMHOOFD.domains.api;
    const tenant = Request.buildJson('GET', '/tenant', host);
    const lookup = Request.buildJson('GET', `/tenant-from-uri?uri=${child.uri}`, host);
    const login = Request.buildJson('POST', '/oauth/token', host, {
        grant_type: 'password',
        username: admin.email,
        password,
    });
    const flags = [...root.config.featureFlags, 'tenant-cache-test'];
    const patch = PlatformStruct.patch({
        config: PlatformConfig.patch({ featureFlags: flags }),
        privateConfig: PlatformPrivateConfig.patch({ requireTwoFactor: true }),
    });
    const expectedChild = (featureFlags: string[]) => ({
        status: 200,
        body: {
            id: child.id,
            config: { featureFlags: child.config.featureFlags },
            parentTenant: { id: root.id, config: { featureFlags }, privateConfig: null },
        },
    });

    try {
        expect((await b.request(login)).status).toBe(200);
        expect(await b.request(lookup)).toMatchObject(expectedChild(root.config.featureFlags));
        const update = Request.buildJson('PATCH', '/platform', host, patch);
        expect((await a.request(update, token)).status).toBe(200);
        const persisted = await Platform.getForEditing();
        expect(persisted.privateConfig.requireTwoFactor).toBe(true);
        expect(persisted.config.featureFlags).toEqual(flags);

        const result = await b.request(login);
        expect.soft(result.status).toBe(403);
        const body = result.body as { errors?: { code: string }[] };
        expect.soft(body.errors?.[0]?.code).toBe('require_mfa_setup');
        expect.soft(await b.request(tenant, token)).toMatchObject({
            status: 200,
            body: { privateConfig: { requireTwoFactor: true } },
        });
        expect.soft(await b.request(lookup)).toMatchObject(expectedChild(flags));
    } finally {
        const current = await Platform.getForEditing();
        current.config = root.config;
        current.privateConfig = root.privateConfig;
        await current.save();
        await child.delete();
    }
}, 30_000);
