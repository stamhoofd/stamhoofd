import { describe, expect, test } from 'vitest';
import type { MultipleChoiceUIFilter } from '../MultipleChoiceUIFilter';
import { simpleBooleanFilterFactory } from './helpers';

describe('simpleBooleanFilterFactory', () => {
    const builder = simpleBooleanFilterFactory({
        name: 'Verwijderd',
        optionNames: { true: 'Ja', false: 'Nee' },
        filterIfTrue: { deletedAt: { $neq: null } },
    });

    /**
     * A view that starts with one of these filters shows it in the filter editor, so it has to be recognised
     */
    test.each([true, false])('recognises the filter it builds for %s', (value) => {
        const built = builder.create();
        built.selectedOptions = builder.multipleChoiceOptions.filter(o => o.value === value);
        const filter = built.build();
        expect(filter).toEqual(value ? { deletedAt: { $neq: null } } : { $not: { deletedAt: { $neq: null } } });

        const decoded = builder.fromFilter(filter!) as MultipleChoiceUIFilter | null;
        expect(decoded?.selectedOptions.map(o => o.value)).toEqual([value]);
        expect(decoded?.build()).toEqual(filter);
    });
});
