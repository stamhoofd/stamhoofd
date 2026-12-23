import type { StripeAccount } from '@stamhoofd/models';
import { OrganizationFactory } from '@stamhoofd/models';
import { vi } from 'vitest';

import { StripeMocker } from '../../tests/helpers/StripeMocker.js';
import { StripeBalanceHelper } from './StripeBalanceHelper.js';

const day = 24 * 60 * 60 * 1000;

describe('StripeBalanceHelper', () => {
    // A Wednesday
    const now = new Date(Date.UTC(2026, 11, 16, 12));
    const nextMonday = new Date(Date.UTC(2026, 11, 21));
    let stripeMocker: StripeMocker;

    beforeAll(() => {
        stripeMocker = new StripeMocker();
        stripeMocker.start();
    });

    afterAll(() => {
        stripeMocker.stop();
    });

    beforeEach(() => {
        stripeMocker.reset();
        vi.useFakeTimers({ toFake: ['Date'], now });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    /** The mocked account has a weekly payout on Monday. Amounts are in cents. */
    async function createAccount(balance: { available?: number; pending?: number }) {
        const organization = await new OrganizationFactory({}).create();
        const account = await stripeMocker.createStripeAccount(organization.id);
        stripeMocker.balances.set(account.accountId, balance);
        return account;
    }

    function createPending(account: StripeAccount, amount: number, availableOn: Date) {
        stripeMocker.createBalanceTransaction({
            type: 'payment',
            amount,
            created: new Date(now.getTime() - 2 * day),
            status: 'pending',
            available_on: Math.floor(availableOn.getTime() / 1000),
            stripeAccount: account.accountId,
        });
    }

    test('estimates the next payout, without the money that becomes available later', async () => {
        const account = await createAccount({ available: 100_00, pending: 70_00 });
        createPending(account, 50_00, nextMonday);
        createPending(account, 20_00, new Date(nextMonday.getTime() + day));

        expect(await StripeBalanceHelper.getBalance(account)).toMatchObject({
            waitingAmount: 170_0000,
            nextPayoutAmount: 150_0000,
            nextPayoutDate: nextMonday,
            isNextPayoutEstimated: true,
        });
    });

    test('uses the first day that money is available when nothing is available yet', async () => {
        const account = await createAccount({ pending: 70_00 });
        createPending(account, 70_00, new Date(nextMonday.getTime() + day));

        expect(await StripeBalanceHelper.getBalance(account)).toMatchObject({
            waitingAmount: 70_0000,
            nextPayoutAmount: 70_0000,
            nextPayoutDate: new Date(nextMonday.getTime() + 7 * day),
        });
    });

    test('returns the first payout that is on its way, and counts it as waiting', async () => {
        const account = await createAccount({ available: 10_00 });
        const arrivalDate = new Date(now.getTime() + day);
        for (const [amount, date, status] of [
            [30_00, new Date(arrivalDate.getTime() + day), 'pending'],
            [40_00, arrivalDate, 'in_transit'],
            [500_00, new Date(now.getTime() - 7 * day), 'paid'],
        ] as const) {
            stripeMocker.createPayout({
                amount,
                arrivalDate: date,
                status,
                stripeAccount: account.accountId,
            });
        }

        expect(await StripeBalanceHelper.getBalance(account)).toMatchObject({
            waitingAmount: 80_0000,
            nextPayoutAmount: 40_0000,
            nextPayoutDate: arrivalDate,
            isNextPayoutEstimated: false,
        });
    });

    test('does not show money that Stripe collects from the bank account as the next payout', async () => {
        const account = await createAccount({ available: 60_00 });
        const collection = {
            amount: -50_00,
            arrivalDate: now,
            status: 'in_transit',
            stripeAccount: account.accountId,
        } as const;
        stripeMocker.createPayout(collection);

        expect(await StripeBalanceHelper.getBalance(account)).toMatchObject({
            waitingAmount: 10_0000,
            nextPayoutAmount: 60_0000,
            nextPayoutDate: nextMonday,
            isNextPayoutEstimated: true,
        });

        const arrivalDate = new Date(now.getTime() + day);
        stripeMocker.createPayout({ ...collection, amount: 40_00, arrivalDate });
        expect(await StripeBalanceHelper.getBalance(account)).toMatchObject({
            nextPayoutAmount: 40_0000,
            nextPayoutDate: arrivalDate,
            isNextPayoutEstimated: false,
        });
    });

    test('has no estimate for an account with too many recent payments', async () => {
        const account = await createAccount({ available: 100_00, pending: 1000_00 });
        for (let i = 0; i < 1000; i++) {
            createPending(account, 1_00, nextMonday);
        }

        expect(await StripeBalanceHelper.getBalance(account)).toMatchObject({
            waitingAmount: 1100_0000,
            nextPayoutAmount: null,
            nextPayoutDate: null,
        });
    });

    test('has no next payout below the minimum of Stripe', async () => {
        const account = await createAccount({ available: 99 });

        expect(await StripeBalanceHelper.getBalance(account)).toMatchObject({
            waitingAmount: 9900,
            nextPayoutAmount: null,
        });
    });

    test('has no next payout while Stripe paused the payouts', async () => {
        const account = await createAccount({ available: 10_00 });
        account.meta.payouts_enabled = false;

        expect(await StripeBalanceHelper.getBalance(account)).toMatchObject({
            waitingAmount: 10_0000,
            nextPayoutAmount: null,
            nextPayoutDate: null,
        });
    });

    test('only promises a payout during a pause when it was already sent to the bank', async () => {
        const account = await createAccount({});
        account.meta.payouts_enabled = false;
        const payout = { arrivalDate: now, stripeAccount: account.accountId };
        stripeMocker.createPayout({ ...payout, amount: 30_00, status: 'pending' });

        expect(await StripeBalanceHelper.getBalance(account)).toMatchObject({
            waitingAmount: 30_0000,
            nextPayoutAmount: null,
        });

        stripeMocker.createPayout({ ...payout, amount: 40_00, status: 'in_transit' });
        expect(await StripeBalanceHelper.getBalance(account)).toMatchObject({
            waitingAmount: 70_0000,
            nextPayoutAmount: 40_0000,
        });
    });

    test('has no next payout without a balance', async () => {
        const account = await createAccount({});

        expect(await StripeBalanceHelper.getBalance(account)).toMatchObject({
            waitingAmount: 0,
            nextPayoutAmount: null,
        });
    });

    test.each([
        ['daily', {}, '2026-12-16', '2026-12-16'],
        ['daily on Saturday', {}, '2026-12-19', '2026-12-21'],
        ['daily on Sunday', {}, '2026-12-20', '2026-12-21'],
        ['weekly on the same day', { weekly_anchor: 'wednesday' }, '2026-12-16', '2026-12-16'],
        ['weekly', { weekly_anchor: 'tuesday' }, '2026-12-16', '2026-12-22'],
        ['monthly later this month', { monthly_anchor: 20 }, '2026-12-16', '2026-12-20'],
        ['monthly next month', { monthly_anchor: 5 }, '2026-12-16', '2027-01-05'],
        ['monthly in a short month', { monthly_anchor: 31 }, '2027-02-10', '2027-02-28'],
        ['manual', {}, '2026-12-16', null],
    ] as const)('finds the first payout day: %s', (name, anchors, from, expected) => {
        const interval = name.split(' ')[0] as 'daily' | 'weekly' | 'monthly' | 'manual';
        const date = StripeBalanceHelper.getNextPayoutDate(
            { interval, ...anchors },
            new Date(from + 'T10:00:00Z'),
        );
        expect(date?.toISOString().split('T')[0] ?? null).toBe(expected);
    });
});
