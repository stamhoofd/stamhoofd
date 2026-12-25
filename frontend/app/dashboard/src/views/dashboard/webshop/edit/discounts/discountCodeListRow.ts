import type { ListRow } from '@stamhoofd/components/tables/classes/ListRow.ts';
import type { PrivateDiscountCode } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

const defaults = ['email', 'description', 'usageCount', 'maximumUsage'];

export const discountCodeListRow: ListRow<PrivateDiscountCode> = {
    getTitle: ({ code }) => code,
    monospace: true,
    isDefaultField: column => defaults.includes(column.id),
    getContent: ({ usageCount, maximumUsage }, fields) => ({
        facts: [fields.text('description'), fields.text('email')],
        // Without the usage, the maximum is a field like any other
        note: fields.has('usageCount') ? getUsage(usageCount, fields.has('maximumUsage') ? maximumUsage : null) : '',
    }),
};

function getUsage(count: number, maximum: number | null): string {
    if (maximum !== null) {
        return $t('{count} van {maximum} gebruikt', { count: Formatter.integer(count), maximum: Formatter.integer(maximum) });
    }
    return count === 0 ? $t('Niet gebruikt') : $t('{count} keer gebruikt', { count: Formatter.integer(count) });
}
