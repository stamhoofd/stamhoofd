import { FilterWrapperMarker } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { GroupUIFilter, GroupUIFilterBuilder, GroupUIFilterMode } from './GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from './MultipleChoiceUIFilter';
import { NumberFilterBuilder } from './NumberUIFilter';
import { StringFilterBuilder } from './StringUIFilter';

function createTypeBuilder(name: string, types: string[]) {
    return new MultipleChoiceFilterBuilder({
        name,
        options: types.map(type => new MultipleChoiceUIFilterOption(type, type)),
        wrapper: { type: { $in: FilterWrapperMarker } },
    });
}

describe('GroupUIFilterBuilder default mode', () => {
    const members = createTypeBuilder('Leden', ['MemberAdded', 'MemberDeleted']);
    const webshops = createTypeBuilder('Webshops', ['WebshopAdded', 'OrderAdded']);

    test('combines filters with and by default', () => {
        const builder = new GroupUIFilterBuilder({ name: 'Type', builders: [members, webshops] });
        expect(builder.create().mode).toBe(GroupUIFilterMode.And);
    });

    test('creates groups in the default mode', () => {
        const builder = new GroupUIFilterBuilder({ name: 'Type', builders: [members, webshops], defaultMode: GroupUIFilterMode.Or });

        const filter = builder.create();
        expect(filter.mode).toBe(GroupUIFilterMode.Or);

        const membersFilter = members.create();
        membersFilter.selectedOptions = [members.multipleChoiceOptions[0]];
        const webshopsFilter = webshops.create();
        webshopsFilter.selectedOptions = [webshops.multipleChoiceOptions[1]];
        filter.filters = [membersFilter, webshopsFilter];

        expect(filter.build()).toEqual({
            $or: [
                { type: { $in: ['MemberAdded'] } },
                { type: { $in: ['OrderAdded'] } },
            ],
        });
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
