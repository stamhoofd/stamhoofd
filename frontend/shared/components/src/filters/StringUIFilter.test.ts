import { describe, expect, test } from 'vitest';
import type { GroupUIFilter } from './GroupUIFilter';
import { GroupUIFilterBuilder } from './GroupUIFilter';
import type { StringUIFilter } from './StringUIFilter';
import { StringFilterBuilder, StringFilterMode } from './StringUIFilter';

describe('StringUIFilter', () => {
    const builder = new StringFilterBuilder({
        key: 'name',
        name: 'Name',
    });

    test('every operator choice has a short form', () => {
        const filter = builder.create();
        const choices = filter.styledDescription.find(s => s.choices)?.choices ?? [];

        expect(Object.fromEntries(choices.map(c => [c.id, c.short]))).toEqual({
            [StringFilterMode.Contains]: 'bevat',
            [StringFilterMode.NotContains]: 'bevat niet',
            [StringFilterMode.Equals]: 'is',
            [StringFilterMode.NotEquals]: 'is niet',
            [StringFilterMode.Empty]: 'is leeg',
            [StringFilterMode.NotEmpty]: 'is niet leeg',
        });
    });

    test('new text filters start on contains', () => {
        const filter = builder.create();
        filter.value = 'Jan';

        expect(filter.mode).toBe(StringFilterMode.Contains);
        expect(filter.build()).toEqual({ name: { $contains: 'Jan' } });
    });

    test('new filters start on the default mode of the builder', () => {
        const customBuilder = new StringFilterBuilder({ key: 'name', name: 'Name', defaultMode: StringFilterMode.Equals });
        expect(customBuilder.create().mode).toBe(StringFilterMode.Equals);
    });

    test('a new text filter without a value is dropped', () => {
        expect(builder.create().flatten()).toBeNull();
    });

    test('a group reads an empty filter back as one filter', () => {
        const root = new GroupUIFilterBuilder({ builders: [builder] });
        const filter = builder.create();
        filter.mode = StringFilterMode.Empty;
        const built = filter.build()!;

        const decoded = root.fromFilter(built) as GroupUIFilter;
        expect(decoded.filters).toHaveLength(1);
        expect((decoded.filters[0] as StringUIFilter).mode).toBe(StringFilterMode.Empty);
        expect(decoded.build()).toEqual(built);
    });
});
