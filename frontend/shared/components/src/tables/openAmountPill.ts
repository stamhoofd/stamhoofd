import type { ListRowPill } from '#tables/classes/ListRow';
import { Formatter } from '@stamhoofd/utility';

/** What still has to be paid, or paid back if the amount is negative. Nothing if there is nothing open. */
export function getOpenAmountPill(amount: number): ListRowPill | undefined {
    if (amount === 0) {
        return;
    }
    const label = amount > 0
        ? $t('{amount} te betalen', { amount: Formatter.price(amount) })
        : $t('{amount} terug te betalen', { amount: Formatter.price(-amount) });
    return { label, icon: 'warning', variant: 'warning' };
}
