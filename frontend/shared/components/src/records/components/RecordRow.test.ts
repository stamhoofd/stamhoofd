import { PropertyFilter, RecordCategory, RecordSettings, RecordType, TranslatedString } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { GroupUIFilterBuilder } from '../../filters/GroupUIFilter';
import { NumberFilterBuilder } from '../../filters/NumberUIFilter';
import { buildPropertyFilter, OptionalFor } from '../../filters/PropertyFilterChoices';
import type { NumberUIFilter } from '../../filters/NumberUIFilter';
import { UINumberFilterMode } from '../../filters/UINumberFilterMode';
import STListItem from '../../layout/STListItem.vue';
import { RecordEditorSettings } from '../RecordEditorSettings';
import RecordRow from './RecordRow.vue';

const ageBuilder = new NumberFilterBuilder({ name: 'Leeftijd', icon: 'history', key: 'age' });
const settings = new RecordEditorSettings({
    filterBuilder: () => new GroupUIFilterBuilder({ builders: [ageBuilder] }),
});

function age(mode: UINumberFilterMode, value: number) {
    const filter = ageBuilder.create() as NumberUIFilter;
    filter.mode = mode;
    filter.value = value;
    return filter.build();
}

function renderRow(filter: PropertyFilter | null) {
    const record = RecordSettings.create({ name: TranslatedString.create('Medicatie'), type: RecordType.Text, filter });
    const category = RecordCategory.create({ name: TranslatedString.create('Medische fiche'), records: [record] });
    return render(RecordRow, {
        props: { record, category, rootCategories: [category], settings },
        global: {
            components: { STListItem },
            directives: { 'long-press': {}, 'tooltip': {} },
        },
    }).container;
}

test('shows the conditions of a question as read-only pills instead of a sentence', () => {
    const container = renderRow(new PropertyFilter(age(UINumberFilterMode.GreaterThanOrEqual, 18), null));

    const pill = container.querySelector('.st-filter-pill[data-readonly]');
    expect(pill?.querySelector('.name-segment')?.textContent?.trim()).toBe('Leeftijd');
    expect(pill?.querySelector('.operator-segment')?.textContent?.trim()).toBe('≥');
    expect(pill?.querySelector('.value-segment')?.textContent?.trim()).toBe('18');
    expect(pill?.querySelector('button')).toBeNull();
    expect(container.textContent).toContain('Gevraagd als');
    expect(container.textContent).not.toContain($t('%bq'));
});

test('shows no pills for a question without conditions', () => {
    const container = renderRow(null);

    expect(container.querySelector('[data-testid="property-filter-pills"]')).toBeNull();
});

test('shows when a question is asked and when it is optional, as two phrases', () => {
    const filter = buildPropertyFilter({
        onlySome: true,
        enabledConditions: age(UINumberFilterMode.GreaterThanOrEqual, 12),
        optionalFor: OptionalFor.Some,
        optionalConditions: age(UINumberFilterMode.GreaterThanOrEqual, 18),
    });
    const container = renderRow(filter);

    const sections = [...container.querySelectorAll('.st-filter-pill-bar-section')];
    expect(sections.map(section => [...section.children].map(child => child.textContent!.trim()).join(' '))).toEqual([
        'Gevraagd als Leeftijd≥12',
        'Optioneel als Leeftijd≥18',
    ]);
    expect(container.textContent).not.toContain($t('%bO'));
    expect(container.textContent).not.toContain('·');
});
