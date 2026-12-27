import type { Organization } from '@stamhoofd/models';
import { OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { Request } from '@stamhoofd/node-endpoints';
import { PaymentMethod, Permissions } from '@stamhoofd/structures';
import { ConnectStandardStripeBody } from '@stamhoofd/structures/endpoints/ConnectStandardStripeBody.js';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { StripeMocker } from '../../../../../tests/helpers/StripeMocker.js';
import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../../services/SessionService.js';
import { ConnectStandardStripeEndpoint } from './ConnectStandardStripeEndpoint.js';

describe('Endpoint.ConnectStandardStripe', () => {
    const endpoint = new ConnectStandardStripeEndpoint();
    let stripeMocker: StripeMocker;

    beforeAll(() => {
        stripeMocker = new StripeMocker();
        stripeMocker.start();
    });

    afterAll(() => {
        stripeMocker.stop();
    });

    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'platform');
        TestUtils.setEnvironment('STRIPE_CONNECT_METHOD', 'express');
        stripeMocker.reset();
    });

    async function connect(organization: Organization, level = PermissionLevel.Full) {
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level }),
        }).create();
        const { accessToken } = await SessionService.createSession(user);
        const request = Request.buildJson(
            'POST',
            '/stripe/connect/standard',
            organization.getApiHost(),
            ConnectStandardStripeBody.create({ paymentMethods: [PaymentMethod.Bancontact] }),
        );
        request.headers.authorization = 'Bearer ' + accessToken;
        return (await testServer.test(endpoint, request)).body;
    }

    test.each(['express', 'standard'] as const)(
        'A standard account is created without data of the organization on a platform with %s accounts',
        async (method) => {
            TestUtils.setEnvironment('STRIPE_CONNECT_METHOD', method);
            const organization = await new OrganizationFactory({}).create();

            await connect(organization);

            expect(stripeMocker.createdAccounts).toHaveLength(1);
            const [data] = stripeMocker.createdAccounts;
            expect(Object.keys(data).sort()).toEqual(['capabilities', 'type']);
            expect(data.type).toBe('standard');
            expect(Object.keys(data.capabilities).sort()).toEqual([
                'bancontact_payments',
                'card_payments',
                'transfers',
            ]);
            // The organization manages the name itself
            expect(stripeMocker.sentDisplayNames).toEqual([]);
        },
    );

    test('Another account has to be completed first', async () => {
        const organization = await new OrganizationFactory({}).create();
        await connect(organization);

        await expect(connect(organization)).rejects.toThrow(
            STExpect.simpleError({ code: 'already_connected' }),
        );
        expect(stripeMocker.createdAccounts).toHaveLength(1);
    });

    test('Only a full administrator can create an account', async () => {
        const organization = await new OrganizationFactory({}).create();

        await expect(connect(organization, PermissionLevel.Write)).rejects.toThrow(
            STExpect.simpleError({ code: 'permission_denied' }),
        );
        expect(stripeMocker.createdAccounts).toHaveLength(0);
    });
});
