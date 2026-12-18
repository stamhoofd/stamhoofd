import { FilterWrapperMarker } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from './MultipleChoiceUIFilter';
import { RelationUIFilter } from './RelationUIFilter';

// The filter editor edits a clone and only keeps it on apply, so editing the clone must leave the original as it was
describe('UIFilter.clone', () => {
    test('a multiple choice filter gets its own selected options', () => {
        const builder = new MultipleChoiceFilterBuilder({
            name: 'Gender',
            options: [new MultipleChoiceUIFilterOption('Man', 'M'), new MultipleChoiceUIFilterOption('Vrouw', 'F')],
            wrapper: { gender: { $in: FilterWrapperMarker } },
        });
        const filter = builder.create();
        filter.selectedOptions = [builder.multipleChoiceOptions[0]];

        const clone = filter.clone();
        clone.selectedOptions.push(builder.multipleChoiceOptions[1]);

        expect(filter.selectedOptions.map(o => o.name)).toEqual(['Man']);
        expect(clone.selectedOptions.map(o => o.name)).toEqual(['Man', 'Vrouw']);
    });

    test('a relation filter gets its own values', () => {
        const filter = new RelationUIFilter<string>({ values: [{ name: 'Kapoenen', value: 'kapoenen' }] });

        const clone = filter.clone();
        clone.values.splice(0, 1);

        expect(filter.values.map(v => v.name)).toEqual(['Kapoenen']);
        expect(clone.values).toEqual([]);
    });
});
