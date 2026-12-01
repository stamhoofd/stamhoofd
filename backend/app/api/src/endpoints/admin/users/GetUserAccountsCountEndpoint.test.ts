import { Request } from '@stamhoofd/node-endpoints';
import type { Token } from '@stamhoofd/models';
import { UserFactory } from '@stamhoofd/models';
import { CountFilteredRequest, Permissions } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { testServer } from '../../../../tests/helpers/TestServer.js';
import { initPlatformAdmin } from '../../../../tests/init/index.js';
import { SessionService } from '../../../services/SessionService.js';
import { GetUserAccountsCountEndpoint } from './GetUserAccountsCountEndpoint.js';

const endpoint = new GetUserAccountsCountEndpoint();

describe('Endpoint.GetUserAccountsCountEndpoint', () => {
    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    const count = async (query: CountFilteredRequest, token: Token) => {
        const request = Request.get({
            path: '/admin/users/count',
            host: '',
            query,
            headers: {
                authorization: 'Bearer ' + token.accessToken,
            },
        });
        return (await testServer.test(endpoint, request)).body.count;
    };

    test('Counts the accounts that match', async () => {
        const { adminToken } = await initPlatformAdmin();
        await new UserFactory({ email: 'counted-one@count-accounts.example.com' }).create();
        await new UserFactory({ email: 'counted-two@count-accounts.example.com' }).create();

        expect(
            await count(
                new CountFilteredRequest({ search: '@count-accounts.example.com' }),
                adminToken,
            ),
        ).toBe(2);
    });

    test('A platform admin without full access cannot count accounts', async () => {
        const admin = await new UserFactory({
            globalPermissions: Permissions.create({ level: PermissionLevel.Read }),
        }).create();
        const token = await SessionService.createSession(admin);

        await expect(count(new CountFilteredRequest({}), token)).rejects.toThrow(/permissions/i);
    });
});
