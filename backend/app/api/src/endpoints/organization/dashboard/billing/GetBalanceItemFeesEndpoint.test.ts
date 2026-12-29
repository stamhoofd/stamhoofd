import { Request } from '@stamhoofd/node-endpoints';
import type { BalanceItem, Organization, Token } from '@stamhoofd/models';
import { BalanceItemStatus, BalanceItemType, PaymentProvider } from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { AccessRight } from '@stamhoofd/types/AccessRight';

import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { initAdmin } from '../../../../../tests/init/index.js';
import { initBalanceItemFees } from '../../../../../tests/init/initBalanceItemFees.js';
import { GetBalanceItemFeesEndpoint } from './GetBalanceItemFeesEndpoint.js';

const endpoint = new GetBalanceItemFeesEndpoint();

describe('Endpoint.GetBalanceItemFees', () => {
    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'organization');
    });

    const getFees = async (organization: Organization, token: Token, item: BalanceItem) => {
        const request = Request.get({
            path: '/billing/fees/' + item.id,
            host: organization.getApiHost(),
            headers: { authorization: 'Bearer ' + token.accessToken },
        });
        return (await testServer.test(endpoint, request)).body;
    };

    test('adds up the fees that were charged on one day', async () => {
        const { organization, token, createItem, createPayment } = await initBalanceItemFees();
        const item = await createItem({ unitPrice: 5000 });
        await createPayment({ serviceFeeManual: 2000, serviceFeeManualCharged: 2000 });
        await createPayment({ serviceFeeManual: 3000, serviceFeeManualCharged: 3000 });

        const fees = await getFees(organization, token, item);
        expect(fees).toMatchObject({ amount: 5000, count: 2, chargedAmount: 5000 });
        expect(fees.balanceItem.id).toBe(item.id);
    });

    test('shows a difference when a day was charged in two balance items', async () => {
        const { organization, token, createItem, createPayment } = await initBalanceItemFees();
        const item = await createItem({ unitPrice: 2000 });
        await createItem({ unitPrice: 3000 });
        await createPayment({ serviceFeeManual: 2000, serviceFeeManualCharged: 2000 });
        await createPayment({ serviceFeeManual: 3000, serviceFeeManualCharged: 3000 });

        expect(await getFees(organization, token, item)).toMatchObject({
            amount: 5000,
            chargedAmount: 2000,
        });
    });

    test('adds up fees that were deducted from a payout, although their balance item is hidden', async () => {
        const { organization, token, createItem, createPayment, createApplicationFee } =
            await initBalanceItemFees();
        const item = await createItem({ unitPrice: 3500, status: BalanceItemStatus.Hidden });
        const payment = await createPayment({ provider: PaymentProvider.Stripe });
        await createApplicationFee(item, payment, 2000);
        await createApplicationFee(item, null, 1500);

        expect(await getFees(organization, token, item)).toMatchObject({
            amount: 3500,
            count: 2,
            chargedAmount: 3500,
        });
    });

    test('is empty when the payments are unknown', async () => {
        const { organization, token, createItem } = await initBalanceItemFees();
        const item = await createItem({ unitPrice: 5000 });
        expect(await getFees(organization, token, item)).toMatchObject({ amount: 0, count: 0 });
    });

    test('is only for fees, and only for the organization that pays them', async () => {
        const { seller, organization, token, createItem } = await initBalanceItemFees();
        const item = await createItem({ unitPrice: 5000 });
        const { adminToken: sellerToken } = await initAdmin({
            organization: seller,
            accessRights: [AccessRight.OrganizationFinanceDirector],
        });
        const { adminToken: paymentsToken } = await initAdmin({
            organization,
            accessRights: [AccessRight.OrganizationManagePayments],
        });

        await expect(getFees(seller, sellerToken, item)).rejects.toThrow(
            STExpect.errorWithCode('not_found'),
        );
        await expect(getFees(organization, paymentsToken, item)).rejects.toThrow(
            STExpect.errorWithCode('permission_denied'),
        );

        const other = await createItem({ type: BalanceItemType.Other, unitPrice: 5000 });
        await expect(getFees(organization, token, other)).rejects.toThrow(
            STExpect.errorWithCode('not_found'),
        );
    });
});
