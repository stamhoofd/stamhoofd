import { OrderStatus, PrivateWebshop, RecordCategory, RecordSettings, RecordType, TranslatedString, WebshopMetaData, WebshopPreview } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { GroupUIFilterBuilder } from '../GroupUIFilter';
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

    test('the questionnaires are groups just before the advanced filters, which come last', () => {
        const questionnaire = RecordCategory.create({
            name: TranslatedString.create('Allergieën'),
            records: [RecordSettings.create({ name: TranslatedString.create('Allergisch'), type: RecordType.Checkbox })],
        });
        const [root] = getWebshopOrderUIFilterBuilders(PrivateWebshop.create({ meta: WebshopMetaData.create({ recordCategories: [questionnaire] }) }));
        if (!(root instanceof GroupUIFilterBuilder)) {
            throw new Error('Expected a filter group');
        }

        expect(root.creatableBuilderGroups.slice(-2).map(group => group.title)).toEqual(['Allergieën', $t('%HQ')]);
    });
});
