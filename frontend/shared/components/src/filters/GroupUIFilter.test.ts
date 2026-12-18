import { FilterWrapperMarker } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { GroupUIFilterBuilder, GroupUIFilterMode } from './GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from './MultipleChoiceUIFilter';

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
