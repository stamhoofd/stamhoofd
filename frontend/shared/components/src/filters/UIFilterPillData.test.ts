import { FilterWrapperMarker } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterMode, MultipleChoiceUIFilterOption } from './MultipleChoiceUIFilter';
import type { RelationFilterBuilder } from './RelationUIFilter';
import { RelationUIFilter } from './RelationUIFilter';
import { getUIFilterPill } from './UIFilterPillData';

function multipleChoice(mode: MultipleChoiceUIFilterMode, selected: number) {
    const builder = new MultipleChoiceFilterBuilder({
        name: 'Stappen',
        options: ['Aanmelden', 'Betalen', 'Bevestigen', 'Afronden'].map(name => new MultipleChoiceUIFilterOption(name, name)),
        wrapper: { steps: { $in: FilterWrapperMarker } },
        multipleChoiceConfiguration: { mode },
    });
    const filter = builder.create();
    filter.selectedOptions = builder.multipleChoiceOptions.slice(0, selected);
    return filter;
}

describe('getUIFilterPill', () => {
    test('joins two values with a comma when one of them is enough', () => {
        expect(getUIFilterPill(multipleChoice(MultipleChoiceUIFilterMode.Or, 2)).value).toBe('Aanmelden, Betalen');
    });

    test('joins two values with “en” when all of them are needed', () => {
        expect(getUIFilterPill(multipleChoice(MultipleChoiceUIFilterMode.And, 2)).value).toBe(`Aanmelden ${$t('%M1')} Betalen`);
    });

    test('shows two values in full and counts the others', () => {
        expect(getUIFilterPill(multipleChoice(MultipleChoiceUIFilterMode.Or, 4)).value).toBe('Aanmelden, Betalen +2');
    });

    test('starts the name with a capital letter, like in the list of filters', () => {
        const builder = new MultipleChoiceFilterBuilder({
            name: 'inschrijvingsgroep',
            options: [new MultipleChoiceUIFilterOption('Givers', 'givers')],
            wrapper: { groupId: { $in: FilterWrapperMarker } },
        });
        const filter = builder.create();
        filter.selectedOptions = builder.multipleChoiceOptions;

        expect(getUIFilterPill(filter).name).toBe('Inschrijvingsgroep');
    });

    test('shows the values of a relation filter with their images and icons', () => {
        const builder = { name: 'Leeftijdsgroep', icon: 'group' } as RelationFilterBuilder<string>;
        const filter = new RelationUIFilter<string>({
            builder,
            values: [
                { name: 'Kapoenen', value: 'kapoenen', icon: 'group' },
                { name: 'Welpen', value: 'welpen' },
                { name: 'Givers', value: 'givers' },
            ],
        });

        const pill = getUIFilterPill(filter);

        expect([pill.icon, pill.name, pill.value]).toEqual(['group', 'Leeftijdsgroep', 'Kapoenen, Welpen +1']);
        expect(pill.visuals.map(visual => visual.icon)).toEqual(['group']);
    });
});
