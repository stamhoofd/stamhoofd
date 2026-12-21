import type { StamhoofdFilter } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { DateFilterBuilder, DateUIFilter, UIDateFilterMode } from './DateUIFilter';
import type { GroupUIFilter } from './GroupUIFilter';
import { GroupUIFilterBuilder } from './GroupUIFilter';
import { StringFilterBuilder } from './StringUIFilter';
import { getOperatorChoices } from './UIFilter';
import { getUIFilterPill } from './UIFilterPillData';

describe('DateUIFilter', () => {
    const builder = new DateFilterBuilder({
        key: 'createdAt',
        name: 'Created at',
    });

    // 1 March 2026 in Belgian time (UTC+1), as chosen by DateSelection
    const value = new Date('2026-02-28T23:00:00.000Z');
    const startOfDay = new Date('2026-02-28T23:00:00.000Z');
    const endOfDay = new Date('2026-03-01T22:59:59.999Z');

    test('uses the day in Belgian time, regardless of the browser timezone', () => {
        expect(new DateUIFilter({ builder, value, mode: UIDateFilterMode.Equals }).build()).toEqual({
            $and: [
                { createdAt: { $gte: startOfDay } },
                { createdAt: { $lte: endOfDay } },
            ],
        });

        expect(new DateUIFilter({ builder, value, mode: UIDateFilterMode.NotEquals }).build()).toEqual({
            $or: [
                { createdAt: { $lt: startOfDay } },
                { createdAt: { $gt: endOfDay } },
            ],
        });

        expect(new DateUIFilter({ builder, value, mode: UIDateFilterMode.GreaterThan }).build()).toEqual({
            createdAt: { $gt: endOfDay },
        });

        expect(new DateUIFilter({ builder, value, mode: UIDateFilterMode.LessThan }).build()).toEqual({
            createdAt: { $lt: startOfDay },
        });
    });

    describe('reads a built filter back', () => {
        const root = new GroupUIFilterBuilder({ builders: [builder, new StringFilterBuilder({ key: 'name', name: 'Name' })] });
        const nameFilter = { name: { $contains: 'Peeters' } };

        test.each(Object.values(UIDateFilterMode))('%s', (mode) => {
            const built = new DateUIFilter({ builder, value, mode }).build()!;

            const decoded = builder.fromFilter(built) as DateUIFilter;
            expect(decoded).toBeInstanceOf(DateUIFilter);
            expect(decoded.mode).toBe(mode);
            expect(decoded.build()).toEqual(built);

            const alone = root.fromFilter(built) as GroupUIFilter;
            expect(alone.filters).toHaveLength(1);
            expect((alone.filters[0] as DateUIFilter).mode).toBe(mode);
            expect(alone.build()).toEqual(built);

            const withOtherFilter = root.fromFilter({ $and: [built, nameFilter] }) as GroupUIFilter;
            expect(withOtherFilter.filters).toHaveLength(2);
            expect((withOtherFilter.filters[0] as DateUIFilter).mode).toBe(mode);
            expect(withOtherFilter.build()).toEqual({ $and: [built, nameFilter] });
        });

        test('keeps an or group whose first filter another builder reads on its own', () => {
            const group: StamhoofdFilter = {
                $or: [
                    { name: { $eq: '' } },
                    { createdAt: { $lt: startOfDay } },
                ],
            };

            const decoded = root.fromFilter(group) as GroupUIFilter;
            expect(decoded.filters).toHaveLength(2);
            expect(decoded.build()).toEqual(group);
        });

        test('reads a day inside an or group', () => {
            const day = new DateUIFilter({ builder, value, mode: UIDateFilterMode.Equals }).build()!;
            const group: StamhoofdFilter = { $or: [day, nameFilter] };

            const decoded = root.fromFilter(group) as GroupUIFilter;
            expect(decoded.filters).toHaveLength(2);
            expect((decoded.filters[0] as DateUIFilter).mode).toBe(UIDateFilterMode.Equals);
            expect(decoded.build()).toEqual(group);
        });

        test('keeps a day with an extra condition as it is', () => {
            const filter: StamhoofdFilter = {
                $and: [
                    { createdAt: { $gte: startOfDay, $ne: null } },
                    { createdAt: { $lte: endOfDay } },
                ],
            };

            expect(builder.fromFilter(filter)).toBeNull();
            expect(root.fromFilter({ $or: [filter, nameFilter] })!.build()).toEqual({ $or: [filter, nameFilter] });
        });

        test('keeps a range over more than one day', () => {
            const range: StamhoofdFilter = {
                $and: [
                    { createdAt: { $gte: startOfDay } },
                    { createdAt: { $lte: new Date('2026-03-02T22:59:59.999Z') } },
                ],
            };

            expect(builder.fromFilter(range)).toBeNull();
            expect(root.fromFilter(range)!.build()).toEqual(range);
        });
    });

    describe('without a date on a nullable builder', () => {
        const nullableBuilder = new DateFilterBuilder({ key: 'invoicedAt', name: 'Invoice date', nullable: true });

        test.each([
            [UIDateFilterMode.Equals, { invoicedAt: { $eq: null } }],
            [UIDateFilterMode.NotEquals, { $not: { invoicedAt: { $eq: null } } }],
        ])('%s filters on an empty date and reads back', (mode, expected) => {
            const built = new DateUIFilter({ builder: nullableBuilder, value: null, mode }).build()!;
            expect(built).toEqual(expected);

            const decoded = nullableBuilder.fromFilter(built) as DateUIFilter;
            expect(decoded).toBeInstanceOf(DateUIFilter);
            expect(decoded.mode).toBe(mode);
            expect(decoded.value).toBeNull();
            expect(decoded.build()).toEqual(built);

            const group = new GroupUIFilterBuilder({ builders: [nullableBuilder] }).fromFilter(built) as GroupUIFilter;
            expect(group.filters).toHaveLength(1);
            expect((group.filters[0] as DateUIFilter).mode).toBe(mode);
            expect(group.build()).toEqual(built);
        });

        // The backend and the in-memory filter read a comparison with null differently
        test.each([UIDateFilterMode.GreaterThan, UIDateFilterMode.LessThan])('%s builds no comparison with an empty date', (mode) => {
            expect(new DateUIFilter({ builder: nullableBuilder, value: null, mode }).build()).toBeNull();
        });

        test.each([UIDateFilterMode.GreaterThan, UIDateFilterMode.LessThan])('choosing %s in the operator choices fills a date', (mode) => {
            const filter = new DateUIFilter({ builder: nullableBuilder, value: null, mode: UIDateFilterMode.Equals });
            filter.styledDescription.find(s => s.choices)!.choices!.find(c => c.id === (mode as string))!.action();

            expect(filter.mode).toBe(mode);
            expect(filter.value).toBeInstanceOf(Date);
            expect(filter.build()).not.toBeNull();
        });

        test.each([
            [UIDateFilterMode.Equals, 'Invoice date is leeg', 'is leeg'],
            [UIDateFilterMode.NotEquals, 'Invoice date is niet leeg', 'is niet leeg'],
        ])('%s without a date is the operator “Is leeg” or “Is niet leeg”, without a value', (mode, description, operator) => {
            const filter = new DateUIFilter({ builder: nullableBuilder, value: null, mode });

            expect(filter.description).toBe(description);
            expect(getUIFilterPill(filter)).toMatchObject({ operator, value: undefined });
        });

        test('choosing “Is leeg” clears the date, and another operator fills it again', () => {
            const filter = new DateUIFilter({ builder: nullableBuilder, value: new Date(), mode: UIDateFilterMode.GreaterThan });
            const choice = (id: string) => getOperatorChoices(filter).find(c => c.id === id)!;

            choice('Empty').action();
            expect(filter.mode).toBe(UIDateFilterMode.Equals);
            expect(filter.value).toBeNull();
            expect(choice('Empty').isSelected()).toBe(true);
            expect(choice(UIDateFilterMode.Equals).isSelected()).toBe(false);

            choice(UIDateFilterMode.Equals).action();
            expect(filter.value).toBeInstanceOf(Date);
            expect(choice(UIDateFilterMode.Equals).isSelected()).toBe(true);
            expect(choice('Empty').isSelected()).toBe(false);
        });

        test.each([
            { invoicedAt: { $gt: null } },
            { invoicedAt: { $lt: null } },
        ])('keeps %j as it is', (filter) => {
            expect(nullableBuilder.fromFilter(filter)).toBeNull();
            expect(new GroupUIFilterBuilder({ builders: [nullableBuilder] }).fromFilter(filter)!.build()).toEqual(filter);
        });
    });

    test('every operator choice has a short form', () => {
        const filter = builder.create();
        const choices = filter.styledDescription.find(s => s.choices)?.choices ?? [];

        expect(Object.fromEntries(choices.map(c => [c.id, c.short]))).toEqual({
            [UIDateFilterMode.Equals]: 'op',
            [UIDateFilterMode.NotEquals]: 'niet op',
            [UIDateFilterMode.GreaterThan]: 'na',
            [UIDateFilterMode.LessThan]: 'voor',
        });
    });

    test('new date filters start on after', () => {
        expect(builder.create().mode).toBe(UIDateFilterMode.GreaterThan);
    });

    test('new filters start on the default mode of the builder', () => {
        const customBuilder = new DateFilterBuilder({ key: 'createdAt', name: 'Created at', defaultMode: UIDateFilterMode.LessThan });
        expect(customBuilder.create().mode).toBe(UIDateFilterMode.LessThan);
    });
});
