import type { StripeAccount } from '@stamhoofd/models';
import { StripeBalanceResponse } from '@stamhoofd/structures/endpoints/StripeBalanceResponse.js';
import type Stripe from 'stripe';

import { StripeHelper } from './StripeHelper.js';

const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** Stripe keeps a lower amount in the balance until the next payout. In cents. */
const minimumPayout = 100;

export class StripeBalanceHelper {
    static async getBalance(model: StripeAccount): Promise<StripeBalanceResponse> {
        const stripe = StripeHelper.getInstance(model.accountId);
        const [balance, { data: payouts }] = await Promise.all([
            stripe.balance.retrieve(),
            stripe.payouts.list({ limit: 20 }),
        ]);

        const available = this.sumEuro(balance.available);
        const pending = this.sumEuro(balance.pending);

        // Stripe removes a payout from the balance when it creates the payout
        const underway = payouts
            .filter(
                (p) =>
                    p.currency === 'eur' && (p.status === 'pending' || p.status === 'in_transit'),
            )
            .sort((a, b) => a.arrival_date - b.arrival_date);
        const waiting = available + pending + this.sumEuro(underway);

        // Stripe amounts are in cents, ours have 4 decimals
        const response = StripeBalanceResponse.create({ waitingAmount: waiting * 100 });

        // Stripe collects a negative balance from the bank account with a payout that has a negative amount
        const nextPayout = underway.find(
            ({ amount, status }) =>
                amount > 0 &&
                // While payouts are paused, Stripe can still cancel a payout that it didn't send to the bank yet
                (model.meta.payouts_enabled || status === 'in_transit'),
        );
        if (nextPayout) {
            response.nextPayoutAmount = nextPayout.amount * 100;
            response.nextPayoutDate = new Date(nextPayout.arrival_date * 1000);
            return response;
        }

        const schedule = model.meta.blob?.settings?.payouts?.schedule as
            | Stripe.Account.Settings.Payouts.Schedule
            | undefined;
        if (!schedule || !model.meta.payouts_enabled || waiting <= 0) {
            return response;
        }

        const pendingTransactions = await this.getPendingTransactions(stripe);
        if (!pendingTransactions) {
            return response;
        }

        const firstAvailable = Math.min(...pendingTransactions.map((t) => t.available_on));
        const date = this.getNextPayoutDate(
            schedule,
            available > 0 || !pendingTransactions.length
                ? new Date()
                : new Date(firstAvailable * 1000),
        );
        if (!date) {
            return response;
        }

        // Money that becomes available after this payout is part of a later one
        const endOfDay = date.getTime() / 1000 + 24 * 60 * 60;
        const later = pendingTransactions
            .filter((t) => t.available_on >= endOfDay)
            .reduce((total, { net }) => total + net, 0);
        const amount = available + pending - later;
        if (amount >= minimumPayout) {
            response.nextPayoutAmount = amount * 100;
            response.nextPayoutDate = date;
            response.isNextPayoutEstimated = true;
        }
        return response;
    }

    private static sumEuro(amounts: { amount: number; currency: string }[]) {
        return amounts
            .filter(({ currency }) => currency === 'eur')
            .reduce((total, { amount }) => total + amount, 0);
    }

    /**
     * Money that isn't available for a payout yet. Null for accounts with too many recent payments to load, because an
     * incomplete list gives a wrong amount.
     */
    private static async getPendingTransactions(
        stripe: Stripe,
    ): Promise<Stripe.BalanceTransaction[] | null> {
        const limit = 1000;
        const transactions = await stripe.balanceTransactions
            .list({
                currency: 'eur',
                // Payments become available after about a week
                created: { gte: Math.floor(Date.now() / 1000) - 30 * 24 * 60 * 60 },
                limit: 100,
            })
            .autoPagingToArray({ limit });
        if (transactions.length >= limit) {
            return null;
        }
        return transactions.filter(({ status }) => status === 'pending');
    }

    /**
     * The first day of the payout schedule on or after a date. Stripe processes payouts in UTC.
     */
    static getNextPayoutDate(
        schedule: Pick<
            Stripe.Account.Settings.Payouts.Schedule,
            'interval' | 'weekly_anchor' | 'monthly_anchor'
        >,
        from: Date,
    ): Date | null {
        const year = from.getUTCFullYear();
        const month = from.getUTCMonth();
        const day = from.getUTCDate();

        switch (schedule.interval) {
            case 'daily': {
                // Only on business days: a payout in the weekend moves to Monday
                const weekday = from.getUTCDay();
                const days = weekday === 6 ? 2 : weekday === 0 ? 1 : 0;
                return new Date(Date.UTC(year, month, day + days));
            }

            case 'weekly': {
                const weekday = weekdays.indexOf(schedule.weekly_anchor ?? '');
                if (weekday === -1) {
                    return null;
                }
                const days = (weekday - from.getUTCDay() + 7) % 7;
                return new Date(Date.UTC(year, month, day + days));
            }

            case 'monthly': {
                const anchor = schedule.monthly_anchor;
                if (!anchor) {
                    return null;
                }
                // Day 0 of the next month is the last day of this month
                const getDay = (m: number) =>
                    Math.min(anchor, new Date(Date.UTC(year, m + 1, 0)).getUTCDate());
                return getDay(month) >= day
                    ? new Date(Date.UTC(year, month, getDay(month)))
                    : new Date(Date.UTC(year, month + 1, getDay(month + 1)));
            }
        }

        // Manual payouts have no schedule
        return null;
    }
}
