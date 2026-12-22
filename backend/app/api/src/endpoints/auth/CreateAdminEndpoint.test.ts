import { EmailMocker } from '@stamhoofd/email';
import type { Organization, Token } from '@stamhoofd/models';
import { EmailTemplateFactory, OrganizationFactory, User, UserFactory } from '@stamhoofd/models';
import { Request } from '@stamhoofd/node-endpoints';
import {
    EmailTemplateType,
    Permissions,
    UserPermissions,
    UserWithMembers,
} from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { testServer } from '../../../tests/helpers/TestServer.js';
import { initAdmin } from '../../../tests/init/initAdmin.js';
import { CreateAdminEndpoint } from './CreateAdminEndpoint.js';

describe('Endpoint.CreateAdmin', () => {
    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'organization');
        await new EmailTemplateFactory({
            type: EmailTemplateType.AdminInvitationNewUser,
        }).create();
        await new EmailTemplateFactory({
            type: EmailTemplateType.AdminInvitation,
        }).create();
    });

    // Sends the same structure as the dashboard
    const invite = async (
        organization: Organization,
        token: Token,
        email: string,
        permissionsFor = [organization],
    ) => {
        const response = await testServer.test(
            new CreateAdminEndpoint(),
            Request.post({
                path: '/user',
                host: organization.getApiHost(),
                headers: { authorization: 'Bearer ' + token.accessToken },
                body: UserWithMembers.create({
                    email,
                    permissions: UserPermissions.create({
                        organizationPermissions: new Map(
                            permissionsFor.map((o) => [
                                o.id,
                                Permissions.create({ level: PermissionLevel.Read }),
                            ]),
                        ),
                    }),
                }),
            }),
        );
        return (await User.getByID(response.body.id))!;
    };

    const getLevel = (user: User, organization: Organization) =>
        user.permissions?.organizationPermissions.get(organization.id)?.level;

    test('Invites a new administrator', async () => {
        const organization = await new OrganizationFactory({}).create();
        const { adminToken } = await initAdmin({ organization });

        const invited = await invite(organization, adminToken, 'invited-admin@example.com');

        expect(invited).toMatchObject({ email: 'invited-admin@example.com', password: null });
        expect(getLevel(invited, organization)).toBe(PermissionLevel.Read);
        expect(await EmailMocker.transactional.getSucceededEmails()).toHaveLength(1);
    });

    test('Gives an existing user the permissions instead of creating a second user', async () => {
        const organization = await new OrganizationFactory({}).create();
        const { adminToken } = await initAdmin({ organization });
        const existing = await new UserFactory({ organization }).create();

        const invited = await invite(organization, adminToken, existing.email);

        expect(invited.id).toBe(existing.id);
        expect(getLevel(invited, organization)).toBe(PermissionLevel.Read);
    });

    test('Only gives permissions for the organization of the request', async () => {
        const organization = await new OrganizationFactory({}).create();
        const otherOrganization = await new OrganizationFactory({}).create();
        const { adminToken } = await initAdmin({ organization });

        const invited = await invite(organization, adminToken, 'two-organizations@example.com', [
            organization,
            otherOrganization,
        ]);
        expect(getLevel(invited, organization)).toBe(PermissionLevel.Read);
        expect(getLevel(invited, otherOrganization)).toBeUndefined();

        await expect(
            invite(organization, adminToken, 'other-organization@example.com', [otherOrganization]),
        ).rejects.toMatchObject({ code: 'empty_permissions' });
    });

    test('An administrator without full access cannot invite administrators', async () => {
        const organization = await new OrganizationFactory({}).create();
        const { adminToken } = await initAdmin({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Write }),
        });

        await expect(
            invite(organization, adminToken, 'not-invited@example.com'),
        ).rejects.toMatchObject({ code: 'permission_denied' });
        expect(await User.where({ email: 'not-invited@example.com' })).toHaveLength(0);
    });
});
