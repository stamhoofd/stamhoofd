import { FilterWrapperMarker } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import type { GroupUIFilter } from './GroupUIFilter';
import { GroupUIFilterBuilder, GroupUIFilterMode } from './GroupUIFilter';
import { addFilterToGroup, cleanUpFilterInGroup, cleanUpFiltersInGroup, createFilterEditHandlers, oppositeMode, removeFilterFromGroup, replaceFilterInGroup, wrapFilterInRelation } from './GroupUIFilterEditing';
import { NumberFilterBuilder } from './NumberUIFilter';
import type { NumberUIFilter } from './NumberUIFilter';
import { StringFilterBuilder } from './StringUIFilter';

const age = new NumberFilterBuilder({ key: 'age', name: 'Leeftijd' });
const name = new StringFilterBuilder({ key: 'name', name: 'Naam' });
const registration = new GroupUIFilterBuilder({
    name: 'huidige inschrijving',
    builders: [age],
    wrapper: { registrations: { $elemMatch: FilterWrapperMarker } },
});
const root = new GroupUIFilterBuilder({ builders: [age, name, registration] });

function read(filter: Parameters<GroupUIFilterBuilder['fromFilter']>[0]) {
    return root.fromFilter(filter) as GroupUIFilter;
}

describe('addFilterToGroup', () => {
    test('adds the filters of a group that combines like the root as separate filters', () => {
        const group = read({ age: { $gte: 7 } });
        const added = read({ $and: [{ name: { $contains: 'Peeters' } }, { age: { $lt: 12 } }] });

        addFilterToGroup(group, added);

        expect(group.filters).toHaveLength(3);
        expect(group.build()).toEqual({ $and: [{ age: { $gte: 7 } }, { name: { $contains: 'Peeters' } }, { age: { $lt: 12 } }] });
    });

    test('keeps a group that combines with “or” as one filter', () => {
        const group = read({ age: { $gte: 7 } });
        const added = read({ $or: [{ name: { $contains: 'Peeters' } }, { age: { $lt: 12 } }] });

        addFilterToGroup(group, added);

        expect(group.build()).toEqual({ $and: [{ age: { $gte: 7 } }, { $or: [{ name: { $contains: 'Peeters' } }, { age: { $lt: 12 } }] }] });
    });

    test('adds a filter to a root that combines with “or” as an extra condition', () => {
        const group = read({ $or: [{ name: { $contains: 'Peeters' } }, { age: { $lt: 12 } }] });

        addFilterToGroup(group, read({ age: { $gte: 7 } }));

        expect(group.mode).toBe(GroupUIFilterMode.And);
        expect(group.build()).toEqual({ $and: [{ $or: [{ name: { $contains: 'Peeters' } }, { age: { $lt: 12 } }] }, { age: { $gte: 7 } }] });
    });

    test('adds a filter to a relation or filter group with “or” as one more condition when it follows its mode', () => {
        const group = read({ $or: [{ name: { $contains: 'Peeters' } }, { age: { $lt: 12 } }] });

        addFilterToGroup(group, read({ age: { $gte: 7 } }), { followMode: true });

        expect(group.build()).toEqual({ $or: [{ name: { $contains: 'Peeters' } }, { age: { $lt: 12 } }, { age: { $gte: 7 } }] });
    });

    test('does not add an empty filter, also not inside a relation', () => {
        const group = read({ age: { $gte: 7 } });

        addFilterToGroup(group, root.create());
        addFilterToGroup(group, wrapFilterInRelation(registration, root.create()));

        expect(group.build()).toEqual({ age: { $gte: 7 } });
    });

    test('adds a filter at a position and returns the filters it added', () => {
        const group = read({ $and: [{ age: { $gte: 7 } }, { name: { $contains: 'Peeters' } }] });
        const added = read({ age: { $lt: 12 } }).filters[0];

        expect(addFilterToGroup(group, added, { index: 1 })).toEqual([added]);
        expect(group.build()).toEqual({ $and: [{ age: { $gte: 7 } }, { age: { $lt: 12 } }, { name: { $contains: 'Peeters' } }] });
        expect(addFilterToGroup(group, root.create())).toEqual([]);
    });

    test('keeps a new filter group with one condition as a group', () => {
        const group = read({ age: { $gte: 7 } });
        const filterGroup = root.create();
        filterGroup.mode = GroupUIFilterMode.Or;
        filterGroup.filters = read({ name: { $contains: 'Peeters' } }).filters;

        const [added] = addFilterToGroup(group, filterGroup, { keepGroup: true });

        expect(group.filters[1]).toBe(added);
        expect((added as GroupUIFilter).filters).toHaveLength(1);
        expect(addFilterToGroup(group, root.create(), { keepGroup: true })).toEqual([]);
        expect(group.build()).toEqual({ $and: [{ age: { $gte: 7 } }, { name: { $contains: 'Peeters' } }] });
    });

    test('wraps a filter in a relation', () => {
        const group = root.create();
        const child = age.create();
        child.value = 7;

        addFilterToGroup(group, wrapFilterInRelation(registration, child));

        expect(group.build()).toEqual({ registrations: { $elemMatch: { age: { $eq: 7 } } } });
    });
});

describe('replaceFilterInGroup', () => {
    test('replaces the filter at its position and removes a filter that became empty', () => {
        const group = read({ $and: [{ age: { $gte: 7 } }, { name: { $contains: 'Peeters' } }] });
        const [first, second] = group.filters;
        const edited = first.clone() as NumberUIFilter;
        edited.value = 9;

        expect(replaceFilterInGroup(group, first, edited)).toEqual([edited]);
        expect(group.build()).toEqual({ $and: [{ age: { $gte: 9 } }, { name: { $contains: 'Peeters' } }] });

        expect(replaceFilterInGroup(group, second, root.create())).toEqual([]);
        expect(group.build()).toEqual({ age: { $gte: 9 } });
    });
});

describe('removeFilterFromGroup', () => {
    test('removes the filter and ignores a filter that is not in the group', () => {
        const group = read({ $and: [{ age: { $gte: 7 } }, { name: { $contains: 'Peeters' } }] });

        removeFilterFromGroup(group, age.create());
        removeFilterFromGroup(group, group.filters[0]);

        expect(group.build()).toEqual({ name: { $contains: 'Peeters' } });
    });
});

describe('cleanUpFilterInGroup', () => {
    test('removes a filter group or relation without conditions', () => {
        const group = read({ $and: [{ age: { $gte: 7 } }, { $or: [{ age: { $lt: 3 } }, { name: { $contains: 'Peeters' } }] }, { registrations: { $elemMatch: { age: { $eq: 7 } } } }] });
        const [, filterGroup, relation] = group.filters as GroupUIFilter[];
        filterGroup.filters = [];
        relation.filters = [];

        cleanUpFilterInGroup(group, filterGroup);
        cleanUpFilterInGroup(group, relation);

        expect(group.build()).toEqual({ age: { $gte: 7 } });
    });

    test('replaces a filter group with one condition by that condition', () => {
        const group = read({ $and: [{ age: { $gte: 7 } }, { $or: [{ age: { $lt: 3 } }, { name: { $contains: 'Peeters' } }] }] });
        const filterGroup = group.filters[1] as GroupUIFilter;
        filterGroup.filters.splice(0, 1);

        cleanUpFilterInGroup(group, filterGroup);

        expect(group.filters).toHaveLength(2);
        expect(group.filters[1]).toBe(filterGroup.filters[0]);
    });

    test('merges a filter group that combines like its parent, also inside a relation', () => {
        const group = read({ $and: [{ age: { $gte: 7 } }, { $or: [{ age: { $lt: 3 } }, { name: { $contains: 'Peeters' } }] }] });
        const filterGroup = group.filters[1] as GroupUIFilter;
        filterGroup.mode = GroupUIFilterMode.And;

        cleanUpFilterInGroup(group, filterGroup);

        expect(group.filters).toHaveLength(3);
        expect(group.build()).toEqual({ $and: [{ age: { $gte: 7 } }, { age: { $lt: 3 } }, { name: { $contains: 'Peeters' } }] });

        const relation = read({ registrations: { $elemMatch: { $or: [{ age: { $eq: 7 } }, { $and: [{ age: { $gt: 3 } }, { age: { $lt: 5 } }] }] } } }).filters[0] as GroupUIFilter;
        const subgroup = relation.filters[1] as GroupUIFilter;
        subgroup.mode = GroupUIFilterMode.Or;

        cleanUpFilterInGroup(relation, subgroup);

        expect(relation.filters).toHaveLength(3);
    });

    test('takes over the conditions and en/of of a filter group that is its only filter', () => {
        const group = read({ $and: [{ age: { $gte: 7 } }, { $or: [{ age: { $lt: 3 } }, { name: { $contains: 'Peeters' } }] }] });
        removeFilterFromGroup(group, group.filters[0]);

        cleanUpFilterInGroup(group, group.filters[0] as GroupUIFilter);

        expect(group.mode).toBe(GroupUIFilterMode.Or);
        expect(group.filters).toHaveLength(2);
        expect(group.build()).toEqual({ $or: [{ age: { $lt: 3 } }, { name: { $contains: 'Peeters' } }] });
    });

    test('keeps a filter group with “of” in a table with “en”, and a relation with one condition', () => {
        const group = read({ $and: [{ $or: [{ age: { $lt: 3 } }, { name: { $contains: 'Peeters' } }] }, { registrations: { $elemMatch: { age: { $eq: 7 } } } }] });
        const [filterGroup, relation] = group.filters as GroupUIFilter[];

        cleanUpFilterInGroup(group, filterGroup);
        cleanUpFilterInGroup(group, relation);

        expect(group.filters).toEqual([filterGroup, relation]);
    });
});

describe('cleanUpFiltersInGroup', () => {
    test('cleans up every filter group and relation in a group', () => {
        const group = read({ $or: [{ age: { $gte: 7 } }, { $and: [{ age: { $lt: 3 } }, { name: { $contains: 'Peeters' } }] }, { $or: [{ age: { $eq: 5 } }, { age: { $eq: 6 } }] }] });
        (group.filters[1] as GroupUIFilter).filters.splice(1, 1);

        cleanUpFiltersInGroup(group);

        expect(group.build()).toEqual({ $or: [{ age: { $gte: 7 } }, { age: { $lt: 3 } }, { age: { $eq: 5 } }, { age: { $eq: 6 } }] });
    });
});

describe('oppositeMode', () => {
    test('a new filter group combines the other way than its parent', () => {
        expect(oppositeMode(GroupUIFilterMode.And)).toBe(GroupUIFilterMode.Or);
        expect(oppositeMode(GroupUIFilterMode.Or)).toBe(GroupUIFilterMode.And);
    });
});

describe('createFilterEditHandlers', () => {
    function ageFilter(value: number) {
        const filter = age.create();
        filter.value = value;
        return filter;
    }

    test('adds a new filter at the first save and replaces it at later saves', () => {
        const group = read({ name: { $contains: 'Peeters' } });
        const { saveHandler, deleteHandler } = createFilterEditHandlers(group, undefined);

        saveHandler(ageFilter(7));
        saveHandler(ageFilter(9));

        expect(deleteHandler).toBeNull();
        expect(group.build()).toEqual({ $and: [{ name: { $contains: 'Peeters' } }, { age: { $eq: 9 } }] });
    });

    test('removes a filter that became empty and puts it back at the same position', () => {
        const group = read({ $and: [{ age: { $gte: 7 } }, { name: { $contains: 'Peeters' } }] });
        const { saveHandler } = createFilterEditHandlers(group, group.filters[0]);

        saveHandler(root.create());
        expect(group.build()).toEqual({ name: { $contains: 'Peeters' } });

        saveHandler(ageFilter(9));
        expect(group.build()).toEqual({ $and: [{ age: { $eq: 9 } }, { name: { $contains: 'Peeters' } }] });
    });

    test('wraps the filter, deletes it and reports every change', () => {
        const group = root.create();
        let changes = 0;
        const existing = wrapFilterInRelation(registration, ageFilter(7));
        addFilterToGroup(group, existing);
        const { saveHandler, deleteHandler } = createFilterEditHandlers(group, group.filters[0], {
            wrap: filter => wrapFilterInRelation(registration, filter),
            onChange: () => changes++,
        });

        saveHandler(ageFilter(9));
        expect(group.build()).toEqual({ registrations: { $elemMatch: { age: { $eq: 9 } } } });

        deleteHandler!();
        expect(group.build()).toBeNull();
        expect(changes).toBe(2);
    });
});
