import type { Organization } from '@stamhoofd/models';
import { OrganizationFactory, StripeAccount, UserFactory } from '@stamhoofd/models';
import { Request } from '@stamhoofd/node-endpoints';
import { Permissions } from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { StripeMocker } from '../../../../../tests/helpers/StripeMocker.js';
import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../../services/SessionService.js';
import { DuplicateStripeAccountEndpoint } from './DuplicateStripeAccountEndpoint.js';

describe('Endpoint.DuplicateStripeAccount', () => {
    const endpoint = new DuplicateStripeAccountEndpoint();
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

    async function setup(level = PermissionLevel.Full, type: 'express' | 'standard' = 'express') {
        const organization = await new OrganizationFactory({}).create();
        const account = await stripeMocker.createStripeAccount(organization.id, type);
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level }),
        }).create();
        const { accessToken } = await SessionService.createSession(user);
        return { organization, account, accessToken };
    }

    async function duplicate({
        organization,
        account,
        accessToken,
    }: {
        organization: Organization;
        account: StripeAccount;
        accessToken: string;
    }) {
        const request = Request.buildJson(
            'POST',
            `/stripe/accounts/${account.id}/duplicate`,
            organization.getApiHost(),
        );
        request.headers.authorization = 'Bearer ' + accessToken;
        return (await testServer.test(endpoint, request)).body;
    }

    test('Only the country and the payment methods are copied', async () => {
        const context = await setup();
        const { organization, account } = context;
        account.meta.capabilities.delete('ideal_payments');
        await account.save();
        stripeMocker.accountChanges.set(account.accountId, {
            country: 'NL',
            business_type: 'company',
            company: { name: 'Demo' },
        });

        const body = await duplicate(context);

        expect(stripeMocker.createdAccounts).toHaveLength(1);
        const [data] = stripeMocker.createdAccounts;
        expect(Object.keys(data).sort()).toEqual(['capabilities', 'country', 'settings', 'type']);
        expect(data).toMatchObject({ type: 'express', country: 'NL' });
        expect(Object.keys(data.capabilities).sort()).toEqual([
            'bancontact_payments',
            'card_payments',
            'transfers',
        ]);
        expect(body.id).not.toBe(account.id);
        expect(body.name).toBe(organization.name);
        expect(await StripeAccount.where({ organizationId: organization.id })).toHaveLength(2);
    });

    test('Every copy gets another name', async () => {
        const context = await setup();
        const { name } = context.organization;

        const names: string[] = [];
        for (let i = 0; i < 3; i++) {
            const copy = await duplicate(context);
            names.push(copy.name);
            // Only possible when the other accounts are completed
            const model = (await StripeAccount.getByID(copy.id))!;
            model.meta.details_submitted = true;
            await model.save();
        }

        expect(names).toEqual([name, `${name} 2`, `${name} 3`]);
    });

    test('A standard account is copied in the same country', async () => {
        const context = await setup(PermissionLevel.Full, 'standard');
        stripeMocker.accountChanges.set(context.account.accountId, { country: 'NL' });

        await duplicate(context);

        const [data] = stripeMocker.createdAccounts;
        expect(Object.keys(data).sort()).toEqual(['capabilities', 'country', 'type']);
        expect(data).toMatchObject({ type: 'standard', country: 'NL' });
    });

    test('A copy gets the only type that the platform offers', async () => {
        TestUtils.setEnvironment('STRIPE_CONNECT_METHOD', 'standard');
        await duplicate(await setup());
        expect(stripeMocker.createdAccounts).toMatchObject([{ type: 'standard' }]);
    });

    test('The first copy has to be completed before a second one', async () => {
        const context = await setup();
        await duplicate(context);

        await expect(duplicate(context)).rejects.toThrow(
            STExpect.simpleError({ code: 'already_connected' }),
        );
        expect(stripeMocker.createdAccounts).toHaveLength(1);
    });

    test('Only a full administrator can duplicate an account', async () => {
        await expect(duplicate(await setup(PermissionLevel.Write))).rejects.toThrow(
            STExpect.simpleError({ code: 'permission_denied' }),
        );
        expect(stripeMocker.createdAccounts).toHaveLength(0);
    });

    test('An account of another organization can not be duplicated', async () => {
        const context = await setup();
        const { account } = await setup();

        await expect(duplicate({ ...context, account })).rejects.toThrow(
            STExpect.simpleError({ code: 'not_found' }),
        );
        expect(stripeMocker.createdAccounts).toHaveLength(0);
    });

    test('A deleted account can not be duplicated', async () => {
        const context = await setup();
        context.account.status = 'deleted';
        await context.account.save();

        await expect(duplicate(context)).rejects.toThrow(
            STExpect.simpleError({ code: 'not_found' }),
        );
        expect(stripeMocker.createdAccounts).toHaveLength(0);
    });
});
