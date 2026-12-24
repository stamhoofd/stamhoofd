import { Request } from '@stamhoofd/node-endpoints';
import type { Token } from '@stamhoofd/models';
import { OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { CountFilteredRequest, Permissions } from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { randomUUID } from 'node:crypto';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { initPlatformAdmin } from '../../../../tests/init/index.js';
import { SessionService } from '../../../services/SessionService.js';
import { PostOrganizationsCountEndpoint } from './PostOrganizationsCountEndpoint.js';

describe('Endpoint.PostOrganizationsCountEndpoint', () => {
    const endpoint = new PostOrganizationsCountEndpoint();

    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    const count = async (body: CountFilteredRequest, token: Token) => {
        const response = await testServer.test(
            endpoint,
            Request.post({
                path: '/admin/organizations/count',
                host: '',
                headers: { authorization: 'Bearer ' + token.accessToken },
                body,
            }),
        );
        return response.body.count;
    };

    test('counts a long selection with a search', async () => {
        const { adminToken } = await initPlatformAdmin();
        const ids: string[] = Array.from({ length: 900 }, () => randomUUID());
        for (const name of ['Chiro Noord', 'Chiro Zuid', 'Scouts West']) {
            ids.push((await new OrganizationFactory({ name, uri: randomUUID() }).create()).id);
        }
        await new OrganizationFactory({ name: 'Chiro Oost', uri: randomUUID() }).create();

        const body = new CountFilteredRequest({ filter: { id: { $in: ids } }, search: 'Chiro' });
        expect(await count(body, adminToken)).toBe(2);
    });

    test('requires access to the platform', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = await SessionService.createSession(user);

        await expect(count(new CountFilteredRequest({}), token)).rejects.toThrow(
            STExpect.errorWithCode('permission_denied'),
        );
    });
});
