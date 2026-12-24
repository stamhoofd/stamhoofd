import { Request } from '@stamhoofd/node-endpoints';
import type { Organization } from '@stamhoofd/models';
import {
    MemberFactory,
    OrganizationFactory,
    RegistrationFactory,
    UserFactory,
} from '@stamhoofd/models';
import { CountFilteredRequest, Permissions } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { randomUUID } from 'node:crypto';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../services/SessionService.js';
import { PostRegistrationsCountEndpoint } from './PostRegistrationsCountEndpoint.js';

describe('Endpoint.PostRegistrationsCountEndpoint', () => {
    const endpoint = new PostRegistrationsCountEndpoint();

    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'organization');
    });

    async function create(organization: Organization, lastName: string) {
        const member = await new MemberFactory({ organization, lastName }).create();
        return (await new RegistrationFactory({ member, organization }).create()).id;
    }

    test('counts a long selection with a search, only in the current organization', async () => {
        const organization = await new OrganizationFactory({}).create();
        const other = await new OrganizationFactory({}).create();
        const ids = [
            await create(organization, 'Kampmans'),
            await create(organization, 'Kampmans'),
            await create(organization, 'Peeters'),
            await create(other, 'Kampmans'),
            ...Array.from({ length: 900 }, () => randomUUID()),
        ];
        await create(organization, 'Kampmans');

        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = await SessionService.createSession(user);
        const response = await testServer.test(
            endpoint,
            Request.post({
                path: '/registrations/count',
                host: organization.getApiHost(),
                headers: { authorization: 'Bearer ' + token.accessToken },
                body: new CountFilteredRequest({
                    filter: { id: { $in: ids } },
                    search: 'Kampmans',
                }),
            }),
        );

        expect(response.body.count).toBe(2);
    });
});
