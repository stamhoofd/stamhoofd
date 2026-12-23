import { MollieToken, Organization, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { Request } from '@stamhoofd/node-endpoints';
import {
    MollieOnboarding,
    MollieStatus,
    PayconiqAccount,
    Permissions,
} from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { MollieMocker } from '../../../../../tests/helpers/MollieMocker.js';
import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../../services/SessionService.js';
import { DisonnectMollieEndpoint } from './DisconnectMollieEndpoint.js';

describe('Endpoint.DisconnectMollie', () => {
    const endpoint = new DisonnectMollieEndpoint();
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

    test('Disconnects, and keeps what was saved while Mollie was answering', async () => {
        const organization = await new OrganizationFactory({}).create();
        organization.privateMeta.mollieOnboarding = MollieOnboarding.create({
            canReceivePayments: true,
            status: MollieStatus.Completed,
        });
        await organization.save();
        await mollieMocker.setupToken(organization);
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const session = await SessionService.createSession(user);
        const request = Request.buildJson('POST', '/mollie/disconnect', organization.getApiHost());
        request.headers.authorization = 'Bearer ' + session.accessToken;
        mollieMocker.beforeAnswer = async () => {
            const updated = (await Organization.getByID(organization.id))!;
            updated.privateMeta.payconiqAccounts = [PayconiqAccount.create({ apiKey: 'key' })];
            await updated.save();
        };

        await testServer.test(endpoint, request);

        const { privateMeta } = (await Organization.getByID(organization.id))!;
        expect(privateMeta.mollieOnboarding).toBeNull();
        expect(privateMeta.payconiqAccounts).toHaveLength(1);
        expect(await MollieToken.where({ organizationId: organization.id })).toHaveLength(0);
    });
});
