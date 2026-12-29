import { Request } from '@stamhoofd/node-endpoints';
import type { BalanceItem, Organization, Token } from '@stamhoofd/models';
import {
    BalanceItemType,
    LimitedFilteredRequest,
    PaymentProvider,
    SortItemDirection,
} from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { AccessRight } from '@stamhoofd/types/AccessRight';

import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { initAdmin } from '../../../../../tests/init/index.js';
import { initBalanceItemFees } from '../../../../../tests/init/initBalanceItemFees.js';
import { GetBalanceItemFeePaymentsEndpoint } from './GetBalanceItemFeePaymentsEndpoint.js';

const endpoint = new GetBalanceItemFeePaymentsEndpoint();
const newestFirst = [{ key: 'occurredAt', order: SortItemDirection.DESC }];

describe('Endpoint.GetBalanceItemFeePayments', () => {
    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'organization');
    });

    const getPage = async (
        organization: Organization,
        token: Token,
        item: BalanceItem,
        query = new LimitedFilteredRequest({ limit: 10, sort: newestFirst }),
    ) => {
        const request = Request.get({
            path: '/billing/fees/' + item.id + '/payments',
            host: organization.getApiHost(),
            query,
            headers: { authorization: 'Bearer ' + token.accessToken },
        });
        return (await testServer.test(endpoint, request)).body;
    };

    const getPayments = async (...args: Parameters<typeof getPage>) =>
        (await getPage(...args)).results.map((fee) => [fee.payment?.id ?? null, fee.amount]);

    test('returns the payments that service fees of one day were charged on', async () => {
        const { seller, organization, token, startOfDay, endOfDay, createItem, createPayment } =
            await initBalanceItemFees();
        const item = await createItem({ unitPrice: 5000 });
        const fee = { serviceFeeManual: 1000, serviceFeeManualCharged: 1000 };

        const first = await createPayment({
            createdAt: startOfDay,
            serviceFeeManual: 2000,
            serviceFeeManualCharged: 2000,
        });
        const last = await createPayment({
            createdAt: endOfDay,
            serviceFeeManual: 3000,
            serviceFeeManualCharged: 3000,
        });

        // Not charged yet, without a fee, on another day and of another organization
        await createPayment({ serviceFeeManual: 1000 });
        await createPayment();
        await createPayment({ ...fee, createdAt: new Date(startOfDay.getTime() - 1000) });
        await createPayment({ ...fee, createdAt: new Date(endOfDay.getTime() + 1000) });
        await createPayment(fee, seller);

        expect(await getPayments(organization, token, item)).toEqual([
            [last.id, 3000],
            [first.id, 2000],
        ]);
    });

    test('returns the transaction fees of one payment provider', async () => {
        const { organization, token, createItem, createPayment } = await initBalanceItemFees();
        const type = BalanceItemType.TransferFee;
        const buckarooItem = await createItem({
            type,
            unitPrice: 2400,
            provider: PaymentProvider.Buckaroo,
        });
        const item = await createItem({ type, unitPrice: 500 });

        const buckaroo = await createPayment({
            provider: PaymentProvider.Buckaroo,
            transferFeeManual: 2400,
            transferFeeManualCharged: 2400,
            serviceFeeManual: 1000,
            serviceFeeManualCharged: 1000,
        });
        const withoutProvider = await createPayment({
            transferFeeManual: 500,
            transferFeeManualCharged: 500,
        });

        expect(await getPayments(organization, token, buckarooItem)).toEqual([[buckaroo.id, 2400]]);
        expect(await getPayments(organization, token, item)).toEqual([[withoutProvider.id, 500]]);
    });

    test('returns the payments of fees that were deducted from a payout', async () => {
        const { organization, token, noon, createItem, createPayment, createApplicationFee } =
            await initBalanceItemFees();
        const item = await createItem({ unitPrice: 3500 });
        const otherItem = await createItem({ unitPrice: 900 });
        const payment = await createPayment({ provider: PaymentProvider.Stripe });
        await createApplicationFee(item, payment, 2000, new Date(noon.getTime() + 60_000));
        await createApplicationFee(item, null, 1500);
        await createApplicationFee(otherItem, payment, 900);

        // Charged separately on the same day
        await createPayment({ serviceFeeManual: 700, serviceFeeManualCharged: 700 });

        expect(await getPayments(organization, token, item)).toEqual([
            [payment.id, 2000],
            [null, 1500],
        ]);
    });

    test('does not guess the payments of a month or UTC day without linked fees', async () => {
        const { organization, token, createItem, createPayment } = await initBalanceItemFees();
        await createPayment({ serviceFeeManual: 700, serviceFeeManualCharged: 700 });

        const month = await createItem({
            unitPrice: 5000,
            startDate: new Date(Date.UTC(2025, 11, 31, 23)),
            endDate: new Date(Date.UTC(2026, 0, 31, 22, 59, 59)),
        });
        const day = await createItem({
            unitPrice: 5000,
            startDate: new Date(Date.UTC(2026, 0, 15)),
            endDate: new Date(Date.UTC(2026, 0, 15, 23, 59, 59)),
        });

        expect(await getPayments(organization, token, month)).toEqual([]);
        expect(await getPayments(organization, token, day)).toEqual([]);
    });

    test('returns every payment once over several pages', async () => {
        const { organization, token, noon, createItem, createPayment } =
            await initBalanceItemFees();
        const item = await createItem({ unitPrice: 5000 });
        const ids: string[] = [];
        for (let i = 0; i < 5; i++) {
            const payment = await createPayment({
                // Two payments at the same moment
                createdAt: new Date(noon.getTime() - Math.floor(i / 2) * 1000),
                serviceFeeManual: 1000,
                serviceFeeManualCharged: 1000,
            });
            ids.push(payment.id);
        }

        const found: (string | undefined)[] = [];
        let query: LimitedFilteredRequest | undefined = new LimitedFilteredRequest({
            limit: 2,
            sort: newestFirst,
        });
        while (query) {
            const page: Awaited<ReturnType<typeof getPage>> = await getPage(
                organization,
                token,
                item,
                query,
            );
            found.push(...page.results.map((fee) => fee.payment?.id));
            query = page.next;
        }
        expect(found.sort()).toEqual(ids.sort());
    });

    test('refuses a limit that is too high', async () => {
        const { organization, token, createItem } = await initBalanceItemFees();
        const item = await createItem({ unitPrice: 5000 });
        await expect(
            getPage(organization, token, item, new LimitedFilteredRequest({ limit: 101 })),
        ).rejects.toThrow(STExpect.errorWithCode('invalid_field'));
    });

    test('is only for the organization that pays the fees', async () => {
        const { seller, organization, createItem } = await initBalanceItemFees();
        const item = await createItem({ unitPrice: 5000 });
        const { adminToken: sellerToken } = await initAdmin({
            organization: seller,
            accessRights: [AccessRight.OrganizationFinanceDirector],
        });
        const { adminToken: paymentsToken } = await initAdmin({
            organization,
            accessRights: [AccessRight.OrganizationManagePayments],
        });

        await expect(getPage(seller, sellerToken, item)).rejects.toThrow(
            STExpect.errorWithCode('not_found'),
        );
        await expect(getPage(organization, paymentsToken, item)).rejects.toThrow(
            STExpect.errorWithCode('permission_denied'),
        );
    });
});
