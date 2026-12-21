import type { StamhoofdFilter } from '@stamhoofd/structures';
import { FilterWrapperMarker, PropertyFilter, RecordCategory, RecordSettings, RecordType, TranslatedString } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { getFilterBuilderGroupsForRecordCategories } from '../filter-builders/record-categories';
import { GroupUIFilterBuilder } from '../GroupUIFilter';
import type { MultipleChoiceUIFilter } from '../MultipleChoiceUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from '../MultipleChoiceUIFilter';
import type { NumberUIFilter } from '../NumberUIFilter';
import { NumberFilterBuilder } from '../NumberUIFilter';
import { buildPropertyFilter, OptionalFor } from '../PropertyFilterChoices';
import { UINumberFilterMode } from '../UINumberFilterMode';
import PropertyFilterPills from './PropertyFilterPills.vue';

const allergies = RecordSettings.create({ name: TranslatedString.create('Allergieën'), type: RecordType.Checkbox });
const medical = RecordCategory.create({ name: TranslatedString.create('Medische fiche'), records: [allergies] });

const ageBuilder = new NumberFilterBuilder({ name: 'Leeftijd', icon: 'history', key: 'age' });
const statusBuilder = new MultipleChoiceFilterBuilder({
    name: 'Status',
    icon: 'flag',
    options: [new MultipleChoiceUIFilterOption('Nieuw', 'new', { icon: 'new', color: 'primary' })],
    wrapper: { status: { $in: FilterWrapperMarker } },
});
// Created in each test: the questionnaire builders translate their option names when they are created
function createRecordBuilders() {
    return getFilterBuilderGroupsForRecordCategories([medical]).flatMap(group => group.builders);
}

function age(mode: UINumberFilterMode, value: number): StamhoofdFilter {
    const filter = ageBuilder.create() as NumberUIFilter;
    filter.mode = mode;
    filter.value = value;
    return filter.build();
}

function allergiesChecked(): StamhoofdFilter {
    const recordBuilder = createRecordBuilders()[0] as MultipleChoiceFilterBuilder;
    const filter = recordBuilder.create();
    filter.selectedOptions = recordBuilder.multipleChoiceOptions.filter(option => option.value === true);
    return filter.build();
}

function renderPills(filter: PropertyFilter, customized = false) {
    const builder = new GroupUIFilterBuilder({ builders: [ageBuilder, statusBuilder, ...createRecordBuilders()] });
    return render(PropertyFilterPills, { props: { filter, builder, customized } }).container;
}

function text(element: Element) {
    return element.textContent!.replace(/\s+/g, ' ').trim();
}

/** The text of a pill, with a space between its parts */
function pillText(pill: Element) {
    return [...pill.querySelectorAll('.segment')].map(text).join(' ');
}

function pills(container: Element) {
    return [...container.querySelectorAll('.st-filter-pill')].map(pillText);
}

/** The phrases of the line, in order: each with its gray text, pills and labels */
function line(container: Element) {
    return [...container.querySelectorAll('.st-filter-pill-bar-section')].map(section => [...section.children].map((child) => {
        return child.classList.contains('st-filter-pill') ? `[${pillText(child)}]` : text(child);
    }));
}

/** Optional for the given conditions, stored the way the editor stores it */
function optionalWhen(enabledWhen: StamhoofdFilter | null, optionalConditions: StamhoofdFilter) {
    return buildPropertyFilter({ onlySome: enabledWhen !== null, enabledConditions: enabledWhen, optionalFor: OptionalFor.Some, optionalConditions });
}

describe('PropertyFilterPills', () => {
    test('shows “Gevraagd als” and “Optioneel als” as read-only pills, with the questionnaire gray before the question', () => {
        const container = renderPills(optionalWhen(age(UINumberFilterMode.GreaterThanOrEqual, 18), allergiesChecked()));

        expect(line(container)).toEqual([
            ['Gevraagd als', '[Leeftijd ≥ 18]'],
            ['Optioneel als', `[Medische fiche › Allergieën is ${$t('%BM')}]`],
        ]);
        expect(container.textContent).not.toContain('·');
        expect(container.querySelector('.st-filter-pill .muted')?.textContent).toBe('Medische fiche › ');
        expect(container.querySelectorAll('.st-filter-pill[data-readonly][data-size="small"]')).toHaveLength(2);
        expect(container.querySelectorAll('button')).toHaveLength(0);
    });

    test('shows “Optioneel” when it is never required', () => {
        const container = renderPills(new PropertyFilter(age(UINumberFilterMode.LessThan, 18), null));

        expect(line(container)).toEqual([['Gevraagd als', '[Leeftijd < 18]'], [$t('%14p')]]);
        expect(container.querySelector('.st-tag')?.textContent?.trim()).toBe($t('%14p'));
    });

    test('shows one pill per filter of the main group', () => {
        const both = { $and: [age(UINumberFilterMode.GreaterThanOrEqual, 12), allergiesChecked()] };
        const container = renderPills(new PropertyFilter(both, {}));

        expect(pills(container)).toEqual(['Leeftijd ≥ 12', `Medische fiche › Allergieën is ${$t('%BM')}`]);
        expect(container.querySelector('.st-tag')).toBeNull();
    });

    test('shows a filter group with “of” as one pill with its conditions', () => {
        const either = { $or: [age(UINumberFilterMode.LessThan, 12), age(UINumberFilterMode.GreaterThan, 18)] };
        const container = renderPills(new PropertyFilter(either, {}));

        expect(pills(container)).toEqual([`Leeftijd < 12 ${$t('%GT')} Leeftijd > 18`]);
    });

    test('shows the icon of a selected value before the value', () => {
        const status = statusBuilder.create() as MultipleChoiceUIFilter;
        status.selectedOptions = statusBuilder.multipleChoiceOptions;
        const container = renderPills(new PropertyFilter(status.build(), {}));

        expect(pills(container)).toEqual(['Status is Nieuw']);
        expect(container.querySelector('.value-prefix .st-icon.new')?.getAttribute('data-variant')).toBe('primary');
    });

    test('starts with “Optioneel als” when it is always asked', () => {
        const container = renderPills(optionalWhen(null, age(UINumberFilterMode.LessThanOrEqual, 12)));

        expect(line(container)).toEqual([['Optioneel als', '[Leeftijd ≤ 12]']]);
    });

    test('shows a stored “verplicht als” without “niet” as the opposite conditions, like the editor', () => {
        const container = renderPills(new PropertyFilter(null, allergiesChecked()));

        expect(line(container)).toEqual([['Optioneel als', `[Medische fiche › Allergieën ${$t('%bT')} ${$t('%BM')}]`]]);
    });

    test('shows only the label when the default setting was changed to always asked and required', () => {
        const container = renderPills(new PropertyFilter(null, {}), true);

        expect(line(container)).toEqual([[$t('%1It')]]);
    });

    test('shows nothing when it is always asked and required', () => {
        for (const enabledWhen of [null, {}]) {
            const container = renderPills(new PropertyFilter(enabledWhen, {}));
            expect(container.querySelector('[data-testid="property-filter-pills"]')).toBeNull();
        }
    });

    test('shows only “Optioneel” when an empty filter decides when it is asked', () => {
        const container = renderPills(new PropertyFilter({}, null));

        expect(line(container)).toEqual([[$t('%14p')]]);
    });
});
