import type { StamhoofdFilter } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { getMemberBaseFilters } from './filter-builders/members';
import { NumberFilterFormat } from './NumberFilterFormat.ts';
import { NumberFilterBuilder, NumberUIFilter } from './NumberUIFilter';
import { UINumberFilterMode } from './UINumberFilterMode.ts';

describe('NumberUIFilter', () => {
    const builder = new NumberFilterBuilder({
        key: 'amount',
        name: 'Amount',
    });

    test('builds and decodes all modes round-trip', () => {
        const cases: { mode: UINumberFilterMode; expected: StamhoofdFilter }[] = [
            { mode: UINumberFilterMode.Equals, expected: { amount: { $eq: 5 } } },
            { mode: UINumberFilterMode.NotEquals, expected: { $not: { amount: { $eq: 5 } } } },
            { mode: UINumberFilterMode.GreaterThan, expected: { amount: { $gt: 5 } } },
            { mode: UINumberFilterMode.GreaterThanOrEqual, expected: { amount: { $gte: 5 } } },
            { mode: UINumberFilterMode.LessThan, expected: { amount: { $lt: 5 } } },
            { mode: UINumberFilterMode.LessThanOrEqual, expected: { amount: { $lte: 5 } } },
        ];

        for (const { mode, expected } of cases) {
            const filter = new NumberUIFilter({ builder, value: 5, mode });
            expect(filter.build()).toEqual(expected);

            const decoded = builder.fromFilter(expected);
            expect(decoded).not.toBeNull();
            expect((decoded as NumberUIFilter).mode).toBe(mode);
            expect((decoded as NumberUIFilter).value).toBe(5);
        }
    });

    test('decodes $gte filter (regression for STA-1101)', () => {
        const decoded = builder.fromFilter({ amount: { $gte: 10 } });
        expect(decoded).not.toBeNull();
        expect((decoded as NumberUIFilter).mode).toBe(UINumberFilterMode.GreaterThanOrEqual);
        expect((decoded as NumberUIFilter).value).toBe(10);
    });

    test('decodes $lte filter (regression for STA-1101)', () => {
        const decoded = builder.fromFilter({ amount: { $lte: 10 } });
        expect(decoded).not.toBeNull();
        expect((decoded as NumberUIFilter).mode).toBe(UINumberFilterMode.LessThanOrEqual);
        expect((decoded as NumberUIFilter).value).toBe(10);
    });

    test('every operator choice has a short form', () => {
        const filter = builder.create();
        const choices = filter.styledDescription.find(s => s.choices)?.choices ?? [];

        expect(Object.fromEntries(choices.map(c => [c.id, c.short]))).toEqual({
            [UINumberFilterMode.Equals]: '=',
            [UINumberFilterMode.NotEquals]: '≠',
            [UINumberFilterMode.GreaterThan]: '>',
            [UINumberFilterMode.GreaterThanOrEqual]: '≥',
            [UINumberFilterMode.LessThan]: '<',
            [UINumberFilterMode.LessThanOrEqual]: '≤',
        });
    });

    test('operator choices select the mode', () => {
        const filter = builder.create();
        const choices = filter.styledDescription.find(s => s.choices)?.choices ?? [];
        const lessThan = choices.find(c => c.id === (UINumberFilterMode.LessThan as string))!;

        lessThan.action();

        expect(filter.mode).toBe(UINumberFilterMode.LessThan);
        expect(lessThan.isSelected()).toBe(true);
        expect(choices.filter(c => c.isSelected())).toHaveLength(1);
    });

    test('new number filters start on equals', () => {
        expect(builder.create().mode).toBe(UINumberFilterMode.Equals);
    });

    test('new amount filters start on greater than', () => {
        const amountBuilder = new NumberFilterBuilder({ key: 'price', name: 'Price', type: NumberFilterFormat.Currency });
        expect(amountBuilder.create().mode).toBe(UINumberFilterMode.GreaterThan);
    });

    test('new filters start on the default mode of the builder', () => {
        const customBuilder = new NumberFilterBuilder({ key: 'amount', name: 'Amount', defaultMode: UINumberFilterMode.LessThanOrEqual });
        const filter = customBuilder.create();

        expect(filter.mode).toBe(UINumberFilterMode.LessThanOrEqual);
        expect(filter.build()).toEqual({ amount: { $lte: 0 } });
    });

    test('a new age filter for members starts on greater than or equal', () => {
        const ageBuilder = getMemberBaseFilters().find(b => b instanceof NumberFilterBuilder && b.key === 'age') as NumberFilterBuilder | undefined;

        expect(ageBuilder).toBeDefined();
        expect(ageBuilder!.create().mode).toBe(UINumberFilterMode.GreaterThanOrEqual);
    });
});
