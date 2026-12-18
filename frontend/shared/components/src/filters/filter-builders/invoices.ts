import { NumberFilterFormat } from '#filters/NumberFilterFormat.ts';
import { DateFilterBuilder } from '../DateUIFilter';
import { getCustomerUIFilterBuilder } from '../filterBuilders';
import { GroupUIFilterBuilder } from '../GroupUIFilter';
import { NumberFilterBuilder } from '../NumberUIFilter';
import { StringFilterBuilder } from '../StringUIFilter';
import type { UIFilterBuilders } from '../UIFilter';
import { simpleBooleanFilterFactory } from './helpers';

export function getInvoicesUIFilterBuilders() {
    const builders: UIFilterBuilders = [
        new StringFilterBuilder({
            name: $t('%1YZ'),
            icon: 'receipt',
            key: 'number',
        }),
        simpleBooleanFilterFactory({
            name: $t('%1LP'),
            icon: 'label',
            optionNames: {
                true: $t('%ZqH'),
                false: $t('%ZqK'),
            },
            filterIfTrue: { isReceipt: true },
        }),
        new DateFilterBuilder({
            name: $t('%1J6'),
            icon: 'calendar',
            key: 'invoicedAt',
            nullable: true,
        }),
        new NumberFilterBuilder({
            name: $t('%1JC'),
            icon: 'card',
            type: NumberFilterFormat.Currency,
            key: 'totalWithVAT',
        }),
        new NumberFilterBuilder({
            name: $t('%1JD'),
            icon: 'card',
            type: NumberFilterFormat.Currency,
            key: 'totalWithoutVAT',
        }),
        new DateFilterBuilder({
            name: $t('%1Jc'),
            icon: 'calendar',
            key: 'createdAt',
        }),
    ];

    const root = new GroupUIFilterBuilder({
        icon: 'category',
        builderGroups: [
            { builders },
            { builders: [getCustomerUIFilterBuilder()] },
        ],
    });
    return [root, ...root.builders];
}
