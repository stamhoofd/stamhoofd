import type { ObjectFetcher } from '#tables/classes/ObjectFetcher.ts';
import type { LimitedFilteredRequest } from '@stamhoofd/structures';
import { FilterWrapperMarker } from '@stamhoofd/structures';
import { describe, expect, test, vi } from 'vitest';
import { computed } from 'vue';
import { GroupUIFilterBuilder, GroupUIFilterMode } from './GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterMode, MultipleChoiceUIFilterOption } from './MultipleChoiceUIFilter';
import { RelationFetcher } from './RelationFetcher';
import { RelationFilterBuilder, RelationUIFilter } from './RelationUIFilter';
import { getUIFilterPill } from './UIFilterPillData';

type Group = { id: string; name: string };

/** A relation fetcher of groups that shows their initials, and loads them from the server with `fetch`. */
function groupsRelationFetcher(fetch: ObjectFetcher<Group>['fetch'] = () => Promise.resolve({ results: [] })) {
    return new RelationFetcher<Group, string>({
        fetcher: { fetch, fetchCount: () => Promise.resolve(0) },
        getName: group => group.name,
        getValue: group => group.id,
        getInitials: group => ({ letters: group.name[0], color: '#006622' }),
        valueFilterKey: 'id',
    });
}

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

    test('starts a relation with its operator, followed by its lowercase name and its conditions', () => {
        const condition = multipleChoice(MultipleChoiceUIFilterMode.Or, 1);
        const relation = new GroupUIFilterBuilder({
            name: 'historische inschrijving',
            icon: 'links',
            builders: [condition.builder],
            wrapper: { registrations: { $elemMatch: FilterWrapperMarker } },
        });
        const filter = relation.create();
        filter.filters = [condition];

        expect(getUIFilterPill(filter)).toMatchObject({
            icon: 'links',
            operator: 'Heeft',
            name: 'historische inschrijving',
            conditions: [{ name: 'Stappen', operator: 'is', value: 'Aanmelden' }],
        });

        filter.isInverted = true;
        expect(getUIFilterPill(filter).operator).toBe('Heeft geen');

        // Inside the conditions of another group, a relation is one short condition
        const group = new GroupUIFilterBuilder({ builders: [relation] }).create();
        group.filters = [filter];
        expect(getUIFilterPill(group).conditions).toEqual([{ name: 'Heeft geen historische inschrijving' }]);
    });

    test('starts a filter group with its en/of, and shows a subgroup as (…)', () => {
        const condition = multipleChoice(MultipleChoiceUIFilterMode.Or, 1);
        const builder = new GroupUIFilterBuilder({ builders: [condition.builder] });
        const subgroup = builder.create();
        subgroup.filters = [condition, condition];
        const group = builder.create();
        group.mode = GroupUIFilterMode.Or;
        group.filters = [condition, subgroup];

        expect(getUIFilterPill(group)).toMatchObject({
            operator: 'of',
            name: undefined,
            connector: 'of',
            conditions: [{ name: 'Stappen', operator: 'is', value: 'Aanmelden' }, { name: '(…)' }],
        });
        expect(getUIFilterPill(subgroup).operator).toBe('en');

        // A filter group “Niet” shows its en/of only in its popover
        subgroup.isInverted = true;
        expect(getUIFilterPill(subgroup)).toMatchObject({ operator: undefined, name: 'Niet', connector: 'en' });
    });

    test('shows no en/of in a filter group with one condition, and nothing to switch', () => {
        const condition = multipleChoice(MultipleChoiceUIFilterMode.Or, 1);
        const group = new GroupUIFilterBuilder({ builders: [condition.builder] }).create();
        group.mode = GroupUIFilterMode.Or;
        group.filters = [condition];

        expect(getUIFilterPill(group)).toMatchObject({
            operator: undefined,
            name: undefined,
            conditions: [{ name: 'Stappen', operator: 'is', value: 'Aanmelden' }],
            interactive: ['name', 'value'],
        });
    });

    test('shows the values of a relation filter with their images and icons', () => {
        const builder = { name: 'Leeftijdsgroep', icon: 'group' } as RelationFilterBuilder<string>;
        const filter = new RelationUIFilter<string>({
            builder,
            relationFetcher: groupsRelationFetcher(),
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

    test('shows the images of the values named in the text only, not of the values counted in +N', () => {
        const builder = { name: 'Leeftijdsgroep', icon: 'group' } as RelationFilterBuilder<string>;
        const filter = new RelationUIFilter<string>({
            builder,
            relationFetcher: groupsRelationFetcher(),
            values: ['Kapoenen', 'Welpen', 'Jonggivers', 'Givers', 'Jins'].map(name => ({ name, value: name, initials: { letters: name[0], color: '#006622' } })),
        });

        const pill = getUIFilterPill(filter);

        expect(pill.value).toBe('Kapoenen, Welpen +3');
        expect(pill.visuals.map(visual => visual.initials?.letters)).toEqual(['K', 'W']);
    });

    test('keeps every value of a pill that counts some of them, to list them in a menu', () => {
        const pill = getUIFilterPill(multipleChoice(MultipleChoiceUIFilterMode.Or, 4));
        expect(pill.allValues?.map(values => values.map(value => value.name))).toEqual([['Aanmelden', 'Betalen', 'Bevestigen', 'Afronden']]);
        expect(getUIFilterPill(multipleChoice(MultipleChoiceUIFilterMode.Or, 2)).allValues).toBeUndefined();
    });

    test('shows the initials of a value without an image', () => {
        const builder = { name: 'Leeftijdsgroep', icon: 'group' } as RelationFilterBuilder<string>;
        const initials = { letters: 'JG', color: '#006622' };
        const filter = new RelationUIFilter<string>({
            builder,
            relationFetcher: groupsRelationFetcher(),
            values: [
                { name: 'Jong Givers', value: 'jong-givers', initials },
                { name: 'Welpen', value: 'welpen' },
            ],
        });

        expect(getUIFilterPill(filter).visuals).toEqual([{ name: 'Jong Givers', value: 'jong-givers', initials }]);
    });

    test('loads the initials of the values of a filter read from a stored filter, such as from the URL', async () => {
        const groups: Group[] = [{ id: 'kapoenen', name: 'Kapoenen' }, { id: 'welpen', name: 'Welpen' }, { id: 'givers', name: 'Givers' }];
        const fetch = vi.fn((request: LimitedFilteredRequest) => {
            const ids = (request.filter as { id: { $in: string[] } }).id.$in;
            return Promise.resolve({ results: groups.filter(group => ids.includes(group.id)) });
        });
        const builder = new RelationFilterBuilder<string>({ key: 'groupId', name: 'Leeftijdsgroep', icon: 'group', relationFetcher: groupsRelationFetcher(fetch) });
        const filter = new GroupUIFilterBuilder({ builders: [builder] }).fromStoredFilter({
            groupId: { $in: groups.map(group => ({ $: '$rel', name: group.name, value: group.id })) },
        }).filters[0];
        const pill = computed(() => getUIFilterPill(filter));

        // The stored filter only has the names and values
        expect(pill.value.value).toBe('Kapoenen, Welpen +1');
        expect(pill.value.visuals).toEqual([]);

        await vi.waitFor(() => expect(pill.value.visuals.map(visual => visual.initials?.letters)).toEqual(['K', 'W']));
        // One request, only for the values named in the text
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(fetch.mock.calls[0][0].filter).toEqual({ id: { $in: ['kapoenen', 'welpen'] } });
    });

    test('loads no images for the conditions of a relation, which only shows their text', async () => {
        const fetch = vi.fn(() => Promise.resolve({ results: [] }));
        const groups = new RelationUIFilter<string>({
            builder: { name: 'Inschrijvingsgroep', icon: 'group' } as RelationFilterBuilder<string>,
            relationFetcher: groupsRelationFetcher(fetch),
            values: [{ name: 'Juniors', value: 'juniors' }],
        });
        const relation = new GroupUIFilterBuilder({
            name: 'huidige inschrijving',
            builders: [],
            wrapper: { registrations: { $elemMatch: FilterWrapperMarker } },
        }).create();
        relation.filters = [groups];

        expect(getUIFilterPill(relation).conditions).toEqual([{ name: 'Inschrijvingsgroep', operator: 'is', value: 'Juniors' }]);
        await new Promise(resolve => setTimeout(resolve));
        expect(fetch).not.toHaveBeenCalled();
    });

    test('leaves out the name of the filter at the start of a related object', () => {
        const period = new RelationUIFilter<string>({
            builder: { name: 'Werkjaar', icon: 'calendar' } as RelationFilterBuilder<string>,
            relationFetcher: groupsRelationFetcher(),
            values: [{ name: 'Werkjaar 2024 - 2025', value: 'period' }],
        });
        expect(getUIFilterPill(period).value).toBe('2024 - 2025');

        // Also in the conditions of a relation, and in another case than the name
        const waitingList = new RelationUIFilter<string>({
            builder: { name: 'wachtlijst', icon: 'hourglass' } as RelationFilterBuilder<string>,
            relationFetcher: groupsRelationFetcher(),
            values: [{ name: 'Wachtlijst Givers (2024 - 2025)', value: 'givers' }, { name: 'Wachtlijst', value: 'other' }],
        });
        const relation = new GroupUIFilterBuilder({
            name: 'historische inschrijving',
            builders: [],
            wrapper: { registrations: { $elemMatch: FilterWrapperMarker } },
        }).create();
        relation.filters = [waitingList];
        // A value that is only the name of the filter stays complete
        expect(getUIFilterPill(relation).conditions).toEqual([{ name: 'Wachtlijst', operator: 'is', value: 'Givers (2024 - 2025), Wachtlijst' }]);
    });

    test('keeps a value of a list of choices that starts with the name of the filter', () => {
        const builder = new MultipleChoiceFilterBuilder({
            name: 'Betaald',
            options: [new MultipleChoiceUIFilterOption('Betaald via overschrijving', 'transfer')],
            wrapper: { paymentMethod: { $in: FilterWrapperMarker } },
        });
        const filter = builder.create();
        filter.selectedOptions = builder.multipleChoiceOptions;

        expect(getUIFilterPill(filter).value).toBe('Betaald via overschrijving');
    });
});
