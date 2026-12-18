import { OrderStatus, WebshopPreview } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import type { MultipleChoiceFilterBuilder } from '../MultipleChoiceUIFilter';
import { getWebshopOrderUIFilterBuilders } from './orders';

describe('getWebshopOrderUIFilterBuilders', () => {
    test('the status filter shows the icon and color of each status', () => {
        const builders = getWebshopOrderUIFilterBuilders(WebshopPreview.create({}));
        const statusBuilder = builders.find(b => b.name === $t('%1A')) as MultipleChoiceFilterBuilder;

        expect(statusBuilder.multipleChoiceOptions.map(o => ({ value: o.value, icon: o.icon, color: o.color }))).toEqual([
            { value: OrderStatus.Created, icon: 'new', color: 'primary' },
            { value: OrderStatus.Prepared, icon: 'clock', color: 'secondary' },
            { value: OrderStatus.Collect, icon: 'box', color: 'tertiary' },
            { value: OrderStatus.Completed, icon: 'success', color: 'success' },
            { value: OrderStatus.Canceled, icon: 'canceled', color: 'error' },
        ]);
    });
});
