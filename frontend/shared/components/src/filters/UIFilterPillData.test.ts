import { FilterWrapperMarker } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { GroupUIFilterBuilder, GroupUIFilterMode } from './GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterMode, MultipleChoiceUIFilterOption } from './MultipleChoiceUIFilter';
import type { RelationFilterBuilder } from './RelationUIFilter';
import { RelationUIFilter } from './RelationUIFilter';
import { getUIFilterPill } from './UIFilterPillData';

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
            values: ['Kapoenen', 'Welpen', 'Jonggivers', 'Givers', 'Jins'].map(name => ({ name, value: name, initials: { letters: name[0], color: '#006622' } })),
        });

        const pill = getUIFilterPill(filter);

        expect(pill.value).toBe('Kapoenen, Welpen +3');
        expect(pill.visuals.map(visual => visual.initials?.letters)).toEqual(['K', 'W']);
    });

    test('shows the initials of a value without an image', () => {
        const builder = { name: 'Leeftijdsgroep', icon: 'group' } as RelationFilterBuilder<string>;
        const initials = { letters: 'JG', color: '#006622' };
        const filter = new RelationUIFilter<string>({
            builder,
            values: [
                { name: 'Jong Givers', value: 'jong-givers', initials },
                { name: 'Welpen', value: 'welpen' },
            ],
        });

        expect(getUIFilterPill(filter).visuals).toEqual([{ name: 'Jong Givers', value: 'jong-givers', initials }]);
    });

    test('leaves out the name of the filter at the start of a related object', () => {
        const period = new RelationUIFilter<string>({
            builder: { name: 'Werkjaar', icon: 'calendar' } as RelationFilterBuilder<string>,
            values: [{ name: 'Werkjaar 2024 - 2025', value: 'period' }],
        });
        expect(getUIFilterPill(period).value).toBe('2024 - 2025');

        // Also in the conditions of a relation, and in another case than the name
        const waitingList = new RelationUIFilter<string>({
            builder: { name: 'wachtlijst', icon: 'hourglass' } as RelationFilterBuilder<string>,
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
