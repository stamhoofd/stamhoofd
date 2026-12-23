import { MollieToken, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { Request } from '@stamhoofd/node-endpoints';
import { Permissions } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { MollieMocker } from '../../../../../tests/helpers/MollieMocker.js';
import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../../services/SessionService.js';
import { GetMollieDashboardEndpoint } from './GetMollieDashboardEndpoint.js';

describe('Endpoint.GetMollieDashboard', () => {
    const endpoint = new GetMollieDashboardEndpoint();
    let mollieMocker: MollieMocker;

    beforeAll(() => {
        mollieMocker = new MollieMocker();
        mollieMocker.start();
    });

    afterAll(() => {
        mollieMocker.stop();
    });

    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'platform');
        mollieMocker.reset();
    });

    async function setup(level = PermissionLevel.Full) {
        const organization = await new OrganizationFactory({}).create();
        const mollieToken = await mollieMocker.setupToken(organization);
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level }),
        }).create();
        const session = await SessionService.createSession(user);
        const request = Request.buildJson('GET', '/mollie/dashboard', organization.getApiHost());
        request.headers.authorization = 'Bearer ' + session.accessToken;
        return { organization, mollieToken, request };
    }

    test('Keeps the token when Mollie is temporarily unavailable', async () => {
        const { organization, request } = await setup();
        mollieMocker.unavailableResources.add('onboarding');

        await expect(testServer.test(endpoint, request)).rejects.toMatchObject({
            code: 'mollie_unavailable',
        });
        expect(await MollieToken.where({ organizationId: organization.id })).toHaveLength(1);
    });

    test.each([
        ['is expired', new Date(0)],
        ['is not expired yet', new Date(Date.now() + 60 * 60 * 1000)],
    ])('Deletes the token when the access was revoked and it %s', async (_, expiresOn) => {
        const { organization, mollieToken, request } = await setup();
        mollieToken.expiresOn = expiresOn;
        await mollieToken.save();
        mollieMocker.isAccessRevoked = true;

        await expect(testServer.test(endpoint, request)).rejects.toMatchObject({
            code: 'not_yet_linked',
        });
        expect(await MollieToken.where({ organizationId: organization.id })).toHaveLength(0);
    });

    test('Requires full access', async () => {
        const { request } = await setup(PermissionLevel.Read);

        await expect(testServer.test(endpoint, request)).rejects.toMatchObject({
            code: 'permission_denied',
        });
    });
});
