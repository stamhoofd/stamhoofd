import { Request } from '@stamhoofd/node-endpoints';
import type { Organization, StripeAccount } from '@stamhoofd/models';
import { OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { Permissions } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';

import { StripeMocker } from '../../../../../tests/helpers/StripeMocker.js';
import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../../services/SessionService.js';
import { GetStripeBalanceEndpoint } from './GetStripeBalanceEndpoint.js';

describe('Endpoint.GetStripeBalance', () => {
    const endpoint = new GetStripeBalanceEndpoint();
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
        stripeMocker.reset();
    });

    async function setup() {
        const organization = await new OrganizationFactory({}).create();
        const account = await stripeMocker.createStripeAccount(organization.id);
        stripeMocker.balances.set(account.accountId, { available: 12_50 });
        return { organization, account };
    }

    async function getBalance(
        organization: Organization,
        account: StripeAccount,
        level = PermissionLevel.Full,
    ) {
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level }),
        }).create();
        const token = await SessionService.createSession(user);
        const request = Request.buildJson(
            'GET',
            '/stripe/accounts/' + account.id + '/balance',
            organization.getApiHost(),
        );
        request.headers.authorization = 'Bearer ' + token.accessToken;
        return (await testServer.test(endpoint, request)).body;
    }

    test('A full administrator gets the balance of the connected account', async () => {
        const { organization, account } = await setup();

        expect((await getBalance(organization, account)).waitingAmount).toBe(12_5000);
    });

    test('Other administrators have no access to the balance', async () => {
        const { organization, account } = await setup();

        await expect(getBalance(organization, account, PermissionLevel.Read)).rejects.toThrow(
            STExpect.errorWithCode('permission_denied'),
        );
    });

    test('The balance of an account of another organization is not found', async () => {
        const { organization } = await setup();
        const other = await setup();

        await expect(getBalance(organization, other.account)).rejects.toThrow(
            STExpect.errorWithCode('not_found'),
        );
    });

    test('The balance of a deleted account is not found', async () => {
        const { organization, account } = await setup();
        account.status = 'deleted';
        await account.save();

        await expect(getBalance(organization, account)).rejects.toThrow(
            STExpect.errorWithCode('not_found'),
        );
    });
});
