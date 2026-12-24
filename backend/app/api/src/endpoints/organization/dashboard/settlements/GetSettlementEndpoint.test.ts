import { Request } from '@stamhoofd/node-endpoints';
import type { Organization, Token } from '@stamhoofd/models';
import {
    BalanceItemFactory,
    OrganizationFactory,
    Payment,
    StripeAccount,
    UserFactory,
} from '@stamhoofd/models';
import { ApplicationFee } from '@stamhoofd/models/models/ApplicationFee.js';
import type { Settlement } from '@stamhoofd/models/models/Settlement.js';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import {
    LimitedFilteredRequest,
    PaymentMethod,
    PaymentProvider,
    PaymentStatus,
    PaymentType,
    Permissions,
    SortItemDirection,
} from '@stamhoofd/structures';
import { ApplicationFeeType } from '@stamhoofd/structures/settlements/ApplicationFeeType.js';
import { SettlementChargeType } from '@stamhoofd/structures/settlements/SettlementChargeType.js';
import {
    getApplicationFeeStateFilter,
    SettlementApplicationFeeState,
    SettlementEntrySource,
} from '@stamhoofd/structures/settlements/SettlementDetails.js';
import { STExpect } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { v4 as uuidv4 } from 'uuid';

import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { initPlatformAdmin } from '../../../../../tests/init/initPlatformAdmin.js';
import { SessionService } from '../../../../services/SessionService.js';
import { SettlementService } from '../../../../services/SettlementService.js';
import { GetSettlementEndpoint } from './GetSettlementEndpoint.js';
import { GetSettlementEntriesEndpoint } from './GetSettlementEntriesEndpoint.js';

describe('Endpoint.GetSettlement', () => {
    const endpoint = new GetSettlementEndpoint();
    const entriesEndpoint = new GetSettlementEntriesEndpoint();
    const occurredAt = new Date(Date.UTC(2026, 0, 15, 12));

    const init = async () => {
        const organization = await new OrganizationFactory({}).create();
        organization.privateMeta.featureFlags = ['settlements'];
        await organization.save();

        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = await SessionService.createSession(user);

        const settlement = await SettlementService.upsertSettlement({
            provider: PaymentProvider.Stripe,
            externalId: 'po_' + uuidv4(),
            organizationId: organization.id,
            reference: 'STAMHOOFD',
            amount: 100_0000,
            settledAt: occurredAt,
        });
        return { organization, token, settlement };
    };

    const createPayment = async (
        organization: Organization,
        price: number,
        {
            method = PaymentMethod.Bancontact,
            type = PaymentType.Payment,
            paidAt = occurredAt,
        }: { method?: PaymentMethod; type?: PaymentType; paidAt?: Date | null } = {},
    ) => {
        const payment = new Payment();
        payment.organizationId = organization.id;
        payment.method = method;
        payment.provider = PaymentProvider.Stripe;
        payment.status = PaymentStatus.Succeeded;
        payment.type = type;
        payment.price = price;
        payment.paidAt = paidAt;
        await payment.save();
        return payment;
    };

    const settlePayment = async (
        settlement: Settlement,
        organization: Organization,
        price: number,
        options: Parameters<typeof createPayment>[2] = {},
    ) => {
        const payment = await createPayment(organization, price, options);
        await SettlementService.upsertPaymentLine(settlement, {
            paymentId: payment.id,
            amount: price,
            externalId: 'txn_' + uuidv4(),
            occurredAt,
        });
        return payment;
    };

    const charge = async (
        settlement: Settlement,
        type: SettlementChargeType,
        amount: number,
        {
            payment,
            description,
            providerInvoiceId,
        }: { payment?: Payment; description?: string; providerInvoiceId?: string } = {},
    ) => {
        await SettlementService.upsertCharge({
            type,
            externalId: 'txn_' + uuidv4(),
            amount,
            organizationId: settlement.organizationId,
            settlementId: settlement.id,
            paymentId: payment?.id,
            providerInvoiceId,
            description,
            occurredAt,
        });
    };

    const getDetails = async (organization: Organization, token: Token, id: string) => {
        const request = Request.get({
            path: '/settlements/' + id + '/details',
            host: organization.getApiHost(),
            headers: { authorization: 'Bearer ' + token.accessToken },
        });
        return (await testServer.test(endpoint, request)).body;
    };

    const getEntries = async (
        organization: Organization,
        token: Token,
        id: string,
        source: string,
        {
            filter = null,
            limit = 100,
            next,
        }: { filter?: StamhoofdFilter; limit?: number; next?: LimitedFilteredRequest } = {},
    ) => {
        const request = Request.get({
            path: '/settlements/' + id + '/entries/' + source,
            host: organization.getApiHost(),
            query:
                next ??
                new LimitedFilteredRequest({
                    filter,
                    limit,
                    sort: [
                        {
                            key: source === 'payments' ? 'paidAt' : 'occurredAt',
                            order: SortItemDirection.DESC,
                        },
                        { key: 'id', order: SortItemDirection.ASC },
                    ],
                }),
            headers: { authorization: 'Bearer ' + token.accessToken },
        });
        return (await testServer.test(entriesEndpoint, request)).body;
    };

    test('Adds up payments and charges by type and payment method, whatever their amounts', async () => {
        const { organization, token, settlement } = await init();
        const first = await settlePayment(settlement, organization, 45_0000);
        const second = await settlePayment(settlement, organization, 12_3400);
        await settlePayment(settlement, organization, 20_0000, {
            method: PaymentMethod.CreditCard,
        });
        await settlePayment(settlement, organization, -45_0000, { type: PaymentType.Refund });

        const { ProviderTransactionFee, ProviderAccountFee } = SettlementChargeType;
        await charge(settlement, ProviderTransactionFee, -3000, { payment: first });
        await charge(settlement, ProviderTransactionFee, -2100, { payment: second });
        await charge(settlement, ProviderAccountFee, -2_0000, { description: 'Billing' });
        await charge(settlement, ProviderAccountFee, -1100, { description: 'Card network costs' });

        const details = await getDetails(organization, token, settlement.id);

        expect(details).toMatchObject({ id: settlement.id, amount: 100_0000 });
        const { Bancontact, CreditCard } = PaymentMethod;
        expect(details.payments).toHaveLength(3);
        expect(details.payments).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    method: Bancontact,
                    type: PaymentType.Payment,
                    amount: 57_3400,
                    count: 2,
                }),
                expect.objectContaining({
                    method: CreditCard,
                    type: PaymentType.Payment,
                    amount: 20_0000,
                    count: 1,
                }),
                expect.objectContaining({
                    method: Bancontact,
                    type: PaymentType.Refund,
                    amount: -45_0000,
                    count: 1,
                }),
            ]),
        );
        expect(details.charges).toHaveLength(2);
        expect(details.charges).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    type: ProviderTransactionFee,
                    method: Bancontact,
                    amount: -5100,
                    count: 2,
                }),
                expect.objectContaining({
                    type: ProviderAccountFee,
                    method: null,
                    amount: -2_1100,
                    count: 2,
                }),
            ]),
        );
    });

    test('Lists the payments and charges behind a group, page by page', async () => {
        const { organization, token, settlement } = await init();
        const payments = [
            await settlePayment(settlement, organization, 45_0000, {
                paidAt: new Date(Date.UTC(2026, 0, 12, 12)),
            }),
            await settlePayment(settlement, organization, 12_0000, {
                paidAt: new Date(Date.UTC(2026, 0, 14, 12)),
            }),
            await settlePayment(settlement, organization, 13_0000, {
                paidAt: new Date(Date.UTC(2026, 0, 13, 12)),
            }),
        ];
        await settlePayment(settlement, organization, 20_0000, {
            method: PaymentMethod.CreditCard,
        });
        await charge(settlement, SettlementChargeType.ProviderAccountFee, -1100, {
            description: 'Card network costs',
        });

        const filter = { method: PaymentMethod.Bancontact, type: PaymentType.Payment };
        const first = await getEntries(
            organization,
            token,
            settlement.id,
            SettlementEntrySource.Payments,
            { filter, limit: 2 },
        );
        expect(first.results).toHaveLength(2);
        const second = await getEntries(
            organization,
            token,
            settlement.id,
            SettlementEntrySource.Payments,
            { next: first.next },
        );
        expect(second.next).toBeUndefined();

        const entries = [...first.results, ...second.results];
        // The last paid first
        expect(entries.map((e) => [e.payment?.id, e.amount])).toEqual(
            [payments[1], payments[2], payments[0]].map((p) => [p.id, p.price]),
        );

        const charges = await getEntries(
            organization,
            token,
            settlement.id,
            SettlementEntrySource.Charges,
            { filter: { type: SettlementChargeType.ProviderAccountFee, method: null } },
        );
        expect(charges.results).toMatchObject([
            { amount: -1100, description: 'Card network costs', payment: null },
        ]);
    });

    test('Payments with the same or no paid date are listed exactly once', async () => {
        const { organization, token, settlement } = await init();
        const ids: string[] = [];
        for (const paidAt of [occurredAt, null, occurredAt, null]) {
            ids.push((await settlePayment(settlement, organization, 10_0000, { paidAt })).id);
        }

        const source = SettlementEntrySource.Payments;
        const listed: (string | undefined)[] = [];
        let page = await getEntries(organization, token, settlement.id, source, { limit: 1 });
        while (page.results.length && listed.length <= ids.length) {
            listed.push(...page.results.map((entry) => entry.payment?.id));
            if (!page.next) {
                break;
            }
            page = await getEntries(organization, token, settlement.id, source, {
                next: page.next,
            });
        }
        expect(listed.sort()).toEqual(ids.sort());
    });

    test('Only payments can be sorted on their paid date', async () => {
        const { organization, token, settlement } = await init();
        for (const source of [
            SettlementEntrySource.Charges,
            SettlementEntrySource.ApplicationFees,
        ]) {
            await expect(
                getEntries(organization, token, settlement.id, source, {
                    next: new LimitedFilteredRequest({
                        limit: 10,
                        sort: [{ key: 'paidAt', order: SortItemDirection.DESC }],
                    }),
                }),
            ).rejects.toThrow(STExpect.simpleError({ code: 'invalid_sort' }));
        }
    });

    test('The entries of every group add up to its amount and count', async () => {
        const { organization, token, settlement } = await init();
        const payer = await new OrganizationFactory({}).create();
        const account = new StripeAccount();
        account.organizationId = payer.id;
        account.accountId = 'acct_' + uuidv4();
        await account.save();

        const bancontact = await settlePayment(settlement, organization, 45_0000);
        const card = await settlePayment(settlement, organization, 20_0000, {
            method: PaymentMethod.CreditCard,
        });
        await settlePayment(settlement, organization, -5_0000, { type: PaymentType.Refund });

        // The same type for another method, without a payment, and two on the same payment
        const { ProviderTransactionFee, Tax } = SettlementChargeType;
        await charge(settlement, ProviderTransactionFee, -3000, { payment: bancontact });
        await charge(settlement, ProviderTransactionFee, -100, { payment: bancontact });
        await charge(settlement, ProviderTransactionFee, -7000, { payment: card });
        await charge(settlement, ProviderTransactionFee, -900, {
            payment: bancontact,
            providerInvoiceId: 'stripe-2026-01',
        });
        await charge(settlement, ProviderTransactionFee, -2500);
        await charge(settlement, Tax, -600, { payment: card });

        const item = await new BalanceItemFactory({
            organizationId: organization.id,
            amount: 1,
            unitPrice: 1000,
        }).create();
        const paid = { payingOrganizationId: payer.id, payingStripeAccountId: account.id };
        const fees: [Partial<ApplicationFee>, number][] = [
            [{ ...paid, balanceItemId: item.id }, 1000],
            [{ ...paid, balanceItemId: null }, 2000],
            [{ ...paid, payingStripeAccountId: null }, 4000],
            [{ payingOrganizationId: null, payingStripeAccountId: null }, 8000],
        ];
        for (const [data, amount] of fees) {
            const fee = new ApplicationFee();
            fee.externalId = 'fee_' + uuidv4();
            fee.type = ApplicationFeeType.Transfer;
            fee.amount = amount;
            fee.organizationId = organization.id;
            fee.settlementId = settlement.id;
            fee.occurredAt = occurredAt;
            Object.assign(fee, data);
            await fee.save();
        }

        const { payments, charges, applicationFees } = await getDetails(
            organization,
            token,
            settlement.id,
        );
        const groups: {
            source: SettlementEntrySource;
            filter: StamhoofdFilter;
            group: { amount: number; count: number };
        }[] = [
            ...payments.map((group) => ({
                source: SettlementEntrySource.Payments,
                filter: { method: group.method, type: group.type },
                group,
            })),
            ...charges.map((group) => ({
                source: SettlementEntrySource.Charges,
                filter: {
                    method: group.method,
                    type: group.type,
                    providerInvoiceId: group.providerInvoiceId,
                },
                group,
            })),
            ...applicationFees.map((group) => ({
                source: SettlementEntrySource.ApplicationFees,
                filter: { $and: [{ type: group.type }, getApplicationFeeStateFilter(group.state)] },
                group,
            })),
        ];
        expect(groups).toHaveLength(3 + 5 + 3);

        for (const { source, filter, group } of groups) {
            const { results } = await getEntries(organization, token, settlement.id, source, {
                filter,
            });
            expect(results).toHaveLength(group.count);
            expect(results.reduce((total, entry) => total + entry.amount, 0)).toBe(group.amount);
        }

        const state = (s: SettlementApplicationFeeState) =>
            applicationFees.find((group) => group.state === s);
        expect(state(SettlementApplicationFeeState.Invoiced)).toMatchObject({ amount: 1000 });
        expect(state(SettlementApplicationFeeState.Pending)).toMatchObject({ amount: 2000 });
        expect(state(SettlementApplicationFeeState.Uncollectible)).toMatchObject({
            amount: 12000,
            count: 2,
        });
    });

    test('A line that adds up invoiced fees is not listed as a payment', async () => {
        const { organization, token, settlement } = await init();
        const invoice = await createPayment(organization, 5_0000, {
            method: PaymentMethod.AccountDeductions,
        });
        await SettlementService.upsertPaymentLine(settlement, {
            paymentId: invoice.id,
            amount: 5_0000,
            externalId: null,
            occurredAt,
        });

        const details = await getDetails(organization, token, settlement.id);
        expect(details.payments).toHaveLength(0);
        const entries = await getEntries(
            organization,
            token,
            settlement.id,
            SettlementEntrySource.Payments,
        );
        expect(entries.results).toHaveLength(0);
    });

    test('Only platform admins see the payments of other organizations behind application fees', async () => {
        const { organization, token, settlement } = await init();
        const payer = await new OrganizationFactory({ name: 'De Zwaluwen' }).create();
        const account = new StripeAccount();
        account.organizationId = payer.id;
        account.accountId = 'acct_' + uuidv4();
        await account.save();
        const payment = await createPayment(payer, 60_0000);

        for (const amount of [1_2000, 8000]) {
            const fee = new ApplicationFee();
            fee.externalId = 'fee_' + uuidv4();
            fee.type = ApplicationFeeType.Service;
            fee.amount = amount;
            fee.organizationId = organization.id;
            fee.payingOrganizationId = payer.id;
            fee.payingStripeAccountId = account.id;
            fee.payingPaymentId = payment.id;
            fee.settlementId = settlement.id;
            fee.occurredAt = occurredAt;
            await fee.save();
        }

        const details = await getDetails(organization, token, settlement.id);
        expect(details.applicationFees).toMatchObject([
            {
                type: ApplicationFeeType.Service,
                state: SettlementApplicationFeeState.Pending,
                amount: 2_0000,
                count: 2,
            },
        ]);

        const filter = {
            $and: [
                { type: ApplicationFeeType.Service },
                getApplicationFeeStateFilter(SettlementApplicationFeeState.Pending),
            ],
        };
        const source = SettlementEntrySource.ApplicationFees;
        const forOrganization = await getEntries(organization, token, settlement.id, source, {
            filter,
        });
        expect(forOrganization.results).toHaveLength(2);
        for (const entry of forOrganization.results) {
            expect(entry).toMatchObject({ payingOrganizationName: 'De Zwaluwen', payment: null });
        }

        const { adminToken } = await initPlatformAdmin();
        const forPlatform = await getEntries(organization, adminToken, settlement.id, source, {
            filter,
        });
        expect(forPlatform.results.map((e) => e.payment?.id)).toEqual([payment.id, payment.id]);
    });

    test('A payout of another organization is not found', async () => {
        const { settlement } = await init();
        const { organization, token } = await init();

        const error = STExpect.simpleError({ code: 'not_found' });
        await expect(getDetails(organization, token, settlement.id)).rejects.toThrow(error);
        await expect(
            getEntries(organization, token, settlement.id, SettlementEntrySource.Payments),
        ).rejects.toThrow(error);
    });

    test('A user without access to the finances sees no payout', async () => {
        const { organization, settlement } = await init();
        const user = await new UserFactory({ organization }).create();
        const token = await SessionService.createSession(user);

        const error = STExpect.simpleError({ code: 'permission_denied' });
        await expect(getDetails(organization, token, settlement.id)).rejects.toThrow(error);
        await expect(
            getEntries(organization, token, settlement.id, SettlementEntrySource.Payments),
        ).rejects.toThrow(error);
    });

    test('A payout is not available without the feature flag', async () => {
        const { organization, token, settlement } = await init();
        organization.privateMeta.featureFlags = [];
        await organization.save();

        const error = STExpect.simpleError({ code: 'not_available' });
        await expect(getDetails(organization, token, settlement.id)).rejects.toThrow(error);
        await expect(
            getEntries(organization, token, settlement.id, SettlementEntrySource.Payments),
        ).rejects.toThrow(error);
    });

    test('Refuses an unknown source', async () => {
        const { organization, token, settlement } = await init();
        await expect(getEntries(organization, token, settlement.id, 'users')).rejects.toThrow(
            STExpect.simpleError({ code: 'invalid_field', field: 'source' }),
        );
    });
});
