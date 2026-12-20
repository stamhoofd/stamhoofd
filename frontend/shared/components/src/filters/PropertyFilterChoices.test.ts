import type { StamhoofdFilter } from '@stamhoofd/structures';
import { FilterWrapperMarker, PropertyFilter } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { GroupUIFilter, GroupUIFilterBuilder } from './GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from './MultipleChoiceUIFilter';
import { NumberFilterBuilder } from './NumberUIFilter';
import type { PropertyFilterChoices } from './PropertyFilterChoices';
import { buildPropertyFilter, OptionalFor, readPropertyFilter } from './PropertyFilterChoices';
import { UIFilter } from './UIFilter';
import { UnknownUIFilter } from './UnknownUIFilter';
import { getUIFilterPills } from './UIFilterPillData';

const ageGroup: StamhoofdFilter = { groupId: { $in: ['givers', 'jins'] } };
const adult: StamhoofdFilter = { age: { $gte: 18 } };
const leiding: StamhoofdFilter = { groupId: { $in: ['leiding'] } };
const ageGroupAndAdult: StamhoofdFilter = { $and: [ageGroup, adult] };

const builder = new GroupUIFilterBuilder({
    builders: [
        new MultipleChoiceFilterBuilder({
            name: 'Leeftijdsgroep',
            options: ['givers', 'jins', 'leiding'].map(id => new MultipleChoiceUIFilterOption(id, id)),
            wrapper: { groupId: { $in: FilterWrapperMarker } },
        }),
        new NumberFilterBuilder({ name: 'Leeftijd', key: 'age' }),
    ],
});

type EnabledCase = { name: string; enabledWhen: StamhoofdFilter | null; onlySome: boolean; enabledConditions: StamhoofdFilter | null };
type RequiredCase = { name: string; requiredWhen: StamhoofdFilter | null; optionalFor: OptionalFor; optionalConditions: StamhoofdFilter | null };

function choices(onlySome: boolean, enabledConditions: StamhoofdFilter | null, optionalFor: OptionalFor, optionalConditions: StamhoofdFilter | null): PropertyFilterChoices {
    return { onlySome, enabledConditions, optionalFor, optionalConditions };
}

/** A pill as one line of text, such as “Leeftijd ≥ 18” or “Niet: Leeftijdsgroep is givers en Leeftijd ≥ 18”. */
function pillTexts(filter: StamhoofdFilter) {
    return getUIFilterPills(filter, builder).map((pill) => {
        const conditions = pill.conditions?.map(c => [c.name, c.operator, c.value].filter(Boolean).join(' ')).join(` ${pill.connector} `);
        return [pill.name, pill.operator, pill.value].filter(Boolean).join(' ') + (conditions ? `: ${conditions}` : '');
    });
}

describe('PropertyFilterChoices', () => {
    // Every stored combination of enabledWhen and requiredWhen, the checkboxes it shows, and how it is saved again
    const enabledCases: EnabledCase[] = [
        { name: 'always asked', enabledWhen: null, onlySome: false, enabledConditions: null },
        { name: 'asked for some', enabledWhen: ageGroupAndAdult, onlySome: true, enabledConditions: ageGroupAndAdult },
    ];
    const requiredCases: RequiredCase[] = [
        { name: 'always required', requiredWhen: {}, optionalFor: OptionalFor.Nobody, optionalConditions: null },
        { name: 'optional for everyone', requiredWhen: null, optionalFor: OptionalFor.Everyone, optionalConditions: null },
        { name: 'optional for some (“niet X”)', requiredWhen: { $not: leiding }, optionalFor: OptionalFor.Some, optionalConditions: leiding },
        { name: 'required for one condition', requiredWhen: leiding, optionalFor: OptionalFor.Some, optionalConditions: { $not: leiding } },
        { name: 'required for several conditions', requiredWhen: ageGroupAndAdult, optionalFor: OptionalFor.Some, optionalConditions: { $not: ageGroupAndAdult } },
    ];

    for (const enabled of enabledCases) {
        for (const required of requiredCases) {
            test(`${enabled.name}, ${required.name}: reads the checkboxes and saves it unchanged`, () => {
                const stored = new PropertyFilter(enabled.enabledWhen, required.requiredWhen);
                const read = readPropertyFilter(stored);

                expect(read).toEqual(choices(enabled.onlySome, enabled.enabledConditions, required.optionalFor, required.optionalConditions));
                expect(buildPropertyFilter(read)).toEqual(stored);
            });
        }
    }

    test('reads an empty enabledWhen as always asked, and saves it as null', () => {
        const read = readPropertyFilter(new PropertyFilter({}, {}));
        expect(read).toEqual(choices(false, null, OptionalFor.Nobody, null));
        expect(buildPropertyFilter(read)).toEqual(new PropertyFilter(null, {}));
    });

    // Every combination of the checkboxes, the stored filter it saves, and how it reads back
    const onlySomeCases: EnabledCase[] = [
        { name: 'unchecked', onlySome: false, enabledConditions: null, enabledWhen: null },
        { name: 'checked with conditions', onlySome: true, enabledConditions: ageGroupAndAdult, enabledWhen: ageGroupAndAdult },
        { name: 'checked without conditions', onlySome: true, enabledConditions: null, enabledWhen: null },
        { name: 'unchecked with kept conditions', onlySome: false, enabledConditions: ageGroup, enabledWhen: null },
    ];
    const optionalCases: RequiredCase[] = [
        { name: 'Optioneel unchecked', optionalFor: OptionalFor.Nobody, optionalConditions: null, requiredWhen: {} },
        { name: 'Voor iedereen', optionalFor: OptionalFor.Everyone, optionalConditions: null, requiredWhen: null },
        { name: 'Voor sommige leden', optionalFor: OptionalFor.Some, optionalConditions: leiding, requiredWhen: { $not: leiding } },
        { name: 'Voor sommige leden, read from “verplicht als”', optionalFor: OptionalFor.Some, optionalConditions: { $not: leiding }, requiredWhen: leiding },
        { name: 'Voor sommige leden without conditions', optionalFor: OptionalFor.Some, optionalConditions: null, requiredWhen: {} },
    ];

    for (const onlySome of onlySomeCases) {
        for (const optional of optionalCases) {
            test(`Enkel voor sommige leden ${onlySome.name}, ${optional.name}: saves the right filter`, () => {
                const built = buildPropertyFilter(choices(onlySome.onlySome, onlySome.enabledConditions, optional.optionalFor, optional.optionalConditions));
                expect(built).toEqual(new PropertyFilter(onlySome.enabledWhen, optional.requiredWhen));

                // A checked box without conditions reads back as unchecked
                const read = readPropertyFilter(built);
                expect(read.onlySome).toBe(onlySome.enabledWhen !== null);
                expect(read.enabledConditions).toEqual(onlySome.enabledWhen);
                expect(read.optionalFor).toBe(optional.requiredWhen === null ? OptionalFor.Everyone : (Object.keys(optional.requiredWhen as object).length ? OptionalFor.Some : OptionalFor.Nobody));
                expect(read.optionalConditions).toEqual(read.optionalFor === OptionalFor.Some ? optional.optionalConditions : null);
            });
        }
    }

    describe('a stored “verplicht als” without “niet”', () => {
        test('shows one condition with the opposite operator', () => {
            const read = readPropertyFilter(new PropertyFilter(null, leiding));
            expect(pillTexts(read.optionalConditions!)).toEqual(['Leeftijdsgroep is niet leiding']);
        });

        test('shows a condition without an opposite operator as a filter group “Niet”', () => {
            const read = readPropertyFilter(new PropertyFilter(null, adult));
            expect(pillTexts(read.optionalConditions!)).toEqual(['Niet: Leeftijd ≥ 18']);
        });

        test('shows several conditions as one filter group “Niet”', () => {
            const read = readPropertyFilter(new PropertyFilter(null, ageGroupAndAdult));
            expect(pillTexts(read.optionalConditions!)).toEqual(['Niet: Leeftijdsgroep is givers, jins en Leeftijd ≥ 18']);
        });

        test.each([
            ['one condition', leiding],
            ['a condition without an opposite operator', adult],
            ['several conditions', ageGroupAndAdult],
        ])('keeps the same meaning when the pills of %s are saved again', (_name, requiredWhen) => {
            const read = readPropertyFilter(new PropertyFilter(null, requiredWhen));
            const pills = builder.fromFilter(read.optionalConditions!)!;
            const saved = buildPropertyFilter({ ...read, optionalConditions: pills.build() });
            expect(saved.requiredWhen).toEqual(requiredWhen);
        });

        test('reads conditions on a question and on the member as one group “Niet”, also with nested questionnaires', () => {
            // Like the filters of a member: each questionnaire is a group of its questions, without a relation
            const question = new MultipleChoiceFilterBuilder({
                name: 'Allergieën',
                options: [new MultipleChoiceUIFilterOption('Aangevinkt', true)],
                wrapper: { recordAnswers: { q1: { selected: { $in: FilterWrapperMarker } } } },
            });
            const questionnaire = new GroupUIFilterBuilder({ name: 'Medische fiche', builders: [question] });
            const memberBuilder = new GroupUIFilterBuilder({ builders: [...builder.builders, questionnaire] });
            const checked: StamhoofdFilter = { recordAnswers: { q1: { selected: { $in: [true] } } } };
            const requiredWhen: StamhoofdFilter = { $and: [adult, checked] };

            const read = readPropertyFilter(new PropertyFilter(null, requiredWhen));
            const root = memberBuilder.fromFilter(read.optionalConditions!) as GroupUIFilter;
            expect(root.filters).toHaveLength(1);
            const group = root.filters[0] as GroupUIFilter;
            expect(group.isInverted).toBe(true);
            expect(group.filters).toHaveLength(2);
            expect(group.filters.some(f => f instanceof UnknownUIFilter)).toBe(false);
            expect(buildPropertyFilter({ ...read, optionalConditions: root.build() }).requiredWhen).toEqual(requiredWhen);
        });

        test('reads a group “Niet” as an inverted filter group that keeps its filters', () => {
            const root = builder.fromFilter({ $not: ageGroupAndAdult }) as GroupUIFilter;
            expect(root.filters).toHaveLength(1);
            const group = root.filters[0];
            expect(group).toBeInstanceOf(GroupUIFilter);
            expect(group.isInverted).toBe(true);
            expect((group as GroupUIFilter).filters).toHaveLength(2);
            expect(UIFilter.invertFilter(root.build())).toEqual(ageGroupAndAdult);
        });
    });
});
