import { FilterWrapperMarker } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { GroupUIFilter, GroupUIFilterBuilder, GroupUIFilterMode } from './GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from './MultipleChoiceUIFilter';
import { NumberFilterBuilder } from './NumberUIFilter';
import { StringFilterBuilder, StringFilterMode } from './StringUIFilter';

function createTypeBuilder(name: string, types: string[]) {
    return new MultipleChoiceFilterBuilder({
        name,
        options: types.map(type => new MultipleChoiceUIFilterOption(type, type)),
        wrapper: { type: { $in: FilterWrapperMarker } },
    });
}

describe('GroupUIFilterBuilder', () => {
    test('combines filters with and', () => {
        const members = createTypeBuilder('Leden', ['MemberAdded', 'MemberDeleted']);
        const builder = new GroupUIFilterBuilder({ name: 'Type', builders: [members] });
        expect(builder.create().mode).toBe(GroupUIFilterMode.And);
    });

    test('reads “is leeg” of a text filter in a list of filters as one filter', () => {
        const firstName = new StringFilterBuilder({ name: 'Voornaam', key: 'firstName' });
        const names = new GroupUIFilterBuilder({ name: 'Naam', builders: [firstName] });
        const root = new GroupUIFilterBuilder({ builders: [names] });
        const empty = firstName.create();
        empty.mode = StringFilterMode.Empty;

        const read = root.fromFilter(empty.build()) as GroupUIFilter;

        expect(read.filters).toHaveLength(1);
        expect(read.filters[0]).toMatchObject({ builder: firstName, mode: StringFilterMode.Empty });
        expect(read.build()).toEqual(empty.build());
    });

    test('still splits an “of” that only a filter inside a relation could read as one filter', () => {
        const relation = new GroupUIFilterBuilder({
            name: 'ouder',
            builders: [new StringFilterBuilder({ name: 'Voornaam', key: 'firstName' })],
            wrapper: { parent: FilterWrapperMarker },
        });
        const root = new GroupUIFilterBuilder({ builders: [relation] });

        const read = root.fromFilter({ $or: [{ firstName: { $eq: '' } }, { firstName: { $eq: null } }] }) as GroupUIFilter;

        expect(read.mode).toBe(GroupUIFilterMode.Or);
        expect(read.filters).toHaveLength(2);
    });
});

describe('GroupUIFilter relation', () => {
    const members = createTypeBuilder('Leden', ['MemberAdded', 'MemberDeleted']);
    const relation = new GroupUIFilterBuilder({
        name: 'huidige inschrijving',
        builders: [members],
        wrapper: { registrations: { $elemMatch: FilterWrapperMarker } },
    });

    test('builds nothing without conditions, also when inverted', () => {
        const filter = relation.create();
        expect(filter.build()).toBeNull();

        filter.isInverted = true;
        expect(filter.build()).toBeNull();
    });

    test('wraps its conditions', () => {
        const filter = relation.create();
        const condition = members.create();
        condition.selectedOptions = [members.multipleChoiceOptions[0]];
        filter.filters = [condition];
        filter.isInverted = true;

        expect(filter.build()).toEqual({ $not: { registrations: { $elemMatch: { type: { $in: ['MemberAdded'] } } } } });
    });
});

describe('GroupUIFilterBuilder.fromStoredFilter', () => {
    const age = new NumberFilterBuilder({ key: 'age', name: 'Leeftijd' });
    const name = new StringFilterBuilder({ key: 'name', name: 'Naam' });
    const root = new GroupUIFilterBuilder({ builders: [age, name] });

    test('merges groups that combine like their parent and replaces a group with one condition by that condition', () => {
        const filter = root.fromStoredFilter({ $and: [{ $and: [{ age: { $gte: 7 } }, { name: { $contains: 'Peeters' } }] }, { $or: [{ age: { $lt: 12 } }] }] });

        expect(filter.mode).toBe(GroupUIFilterMode.And);
        expect(filter.filters).toHaveLength(3);
        expect(filter.filters.some(f => f instanceof GroupUIFilter)).toBe(false);
        expect(filter.build()).toEqual({ $and: [{ age: { $gte: 7 } }, { name: { $contains: 'Peeters' } }, { age: { $lt: 12 } }] });
    });

    test('reads a filter with “of” as one filter group in a root with “en”', () => {
        const filter = root.fromStoredFilter({ $or: [{ age: { $gte: 7 } }, { name: { $contains: 'Peeters' } }] });

        expect(filter.mode).toBe(GroupUIFilterMode.And);
        expect(filter.filters).toHaveLength(1);
        const [group] = filter.filters as GroupUIFilter[];
        expect(group.mode).toBe(GroupUIFilterMode.Or);
        expect(filter.build()).toEqual({ $or: [{ age: { $gte: 7 } }, { name: { $contains: 'Peeters' } }] });
    });

    test('reads one condition as a root with that condition, and no filter as an empty root', () => {
        expect(root.fromStoredFilter({ age: { $gte: 7 } }).filters).toHaveLength(1);
        expect(root.fromStoredFilter({ $and: [] }).filters).toHaveLength(0);
    });
});
