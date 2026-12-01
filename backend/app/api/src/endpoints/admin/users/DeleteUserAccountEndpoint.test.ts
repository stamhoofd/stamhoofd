import { Request } from '@stamhoofd/node-endpoints';
import type { Token } from '@stamhoofd/models';
import {
    AuditLog,
    BalanceItem,
    BalanceItemFactory,
    Member,
    MemberFactory,
    MemberUser,
    OrganizationFactory,
    Token as TokenModel,
    User,
    UserFactory,
} from '@stamhoofd/models';
import { AuditLogType, Permissions } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { testServer } from '../../../../tests/helpers/TestServer.js';
import '../../../audit-logs/init.js';
import { AuditLogService } from '../../../services/AuditLogService.js';
import { SessionService } from '../../../services/SessionService.js';
import { DeleteUserAccountEndpoint } from './DeleteUserAccountEndpoint.js';

const endpoint = new DeleteUserAccountEndpoint();

describe('Endpoint.DeleteUserAccountEndpoint', () => {
    beforeAll(() => {
        AuditLogService.listen();
    });

    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    const createFullAdmin = async () => {
        const admin = await new UserFactory({
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = await SessionService.createSession(admin, { authenticatedAt: new Date() });
        return { admin, token };
    };

    const deleteAccount = async (userId: string, token: Token) => {
        const request = Request.buildJson('DELETE', `/admin/users/${userId}`, '');
        request.headers.authorization = 'Bearer ' + token.accessToken;
        return await testServer.test(endpoint, request);
    };

    test('Deletes the account and its links, but keeps members and balance items', async () => {
        const { token } = await createFullAdmin();
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({}).create();
        const userToken = await SessionService.createSession(user);
        const member = await new MemberFactory({ user }).create();
        const balanceItem = await new BalanceItemFactory({
            organizationId: organization.id,
            userId: user.id,
            amount: 1,
            unitPrice: 10_0000,
        }).create();

        await deleteAccount(user.id, token);

        expect(await User.getByID(user.id)).toBeUndefined();
        expect(await TokenModel.getByAccessToken(userToken.accessToken)).toBeUndefined();
        expect(await MemberUser.select().where('usersId', user.id).fetch()).toHaveLength(0);

        expect(await Member.getByID(member.id)).toBeDefined();
        const keptBalanceItem = await BalanceItem.getByID(balanceItem.id);
        expect(keptBalanceItem).toBeDefined();
        expect(keptBalanceItem!.userId).toBeNull();
    });

    test('Writes an audit log with the administrator as the actor', async () => {
        const { admin, token } = await createFullAdmin();
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        await deleteAccount(user.id, token);

        const logs = await AuditLog.select()
            .where('objectId', user.id)
            .where('type', AuditLogType.UserDeleted)
            .fetch();
        expect(logs).toHaveLength(1);
        expect(logs[0].userId).toBe(admin.id);
    });

    test('A platform admin without full access cannot delete accounts', async () => {
        const admin = await new UserFactory({
            globalPermissions: Permissions.create({ level: PermissionLevel.Write }),
        }).create();
        const token = await SessionService.createSession(admin, { authenticatedAt: new Date() });
        const user = await new UserFactory({}).create();

        await expect(deleteAccount(user.id, token)).rejects.toThrow(/permissions/i);
        expect(await User.getByID(user.id)).toBeDefined();
    });

    test('Requires a recent authentication', async () => {
        const { admin } = await createFullAdmin();
        const staleToken = await SessionService.createSession(admin);
        const user = await new UserFactory({}).create();

        await expect(deleteAccount(user.id, staleToken)).rejects.toMatchObject({
            code: 'require_fresh_auth',
        });
        expect(await User.getByID(user.id)).toBeDefined();
    });

    test('An administrator cannot delete their own account', async () => {
        const { admin, token } = await createFullAdmin();

        await expect(deleteAccount(admin.id, token)).rejects.toMatchObject({
            code: 'permission_denied',
        });
        expect(await User.getByID(admin.id)).toBeDefined();
    });

    test('Fails for an account that does not exist', async () => {
        const { token } = await createFullAdmin();

        await expect(deleteAccount('unknown-id', token)).rejects.toMatchObject({
            code: 'not_found',
        });
    });

    test('API keys cannot be deleted here', async () => {
        const { token } = await createFullAdmin();
        const organization = await new OrganizationFactory({}).create();
        const apiUser = await new UserFactory({
            organization,
            apiUser: true,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        await expect(deleteAccount(apiUser.id, token)).rejects.toMatchObject({
            code: 'not_found',
        });
        expect(await User.getByID(apiUser.id)).toBeDefined();
    });
});
