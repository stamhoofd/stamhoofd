import type { StamhoofdFilter } from '@stamhoofd/structures';
import { PropertyFilter, RecordCategory, RecordSettings, RecordType, TranslatedString } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { getFilterBuilderGroupsForRecordCategories } from '../../filters/filter-builders/record-categories';
import { GroupUIFilterBuilder } from '../../filters/GroupUIFilter';
import STListItem from '../../layout/STListItem.vue';
import { RecordEditorSettings } from '../RecordEditorSettings';
import RecordCategoryRow from './RecordCategoryRow.vue';

const settings = new RecordEditorSettings({
    filterBuilder: (categories: RecordCategory[]) => new GroupUIFilterBuilder({ builderGroups: getFilterBuilderGroupsForRecordCategories(categories) }),
});

test('shows a condition on a question of a questionnaire that comes later in the list', () => {
    const tetanus = RecordSettings.create({ name: TranslatedString.create('Tetanus'), type: RecordType.Checkbox });
    const notTicked: StamhoofdFilter = { recordAnswers: { [tetanus.id]: { selected: { $in: [false] } } } };
    const followUp = RecordCategory.create({ name: TranslatedString.create('Opvolging'), filter: new PropertyFilter(notTicked, {}) });
    const medical = RecordCategory.create({ name: TranslatedString.create('Medische fiche'), records: [tetanus] });

    const { container } = render(RecordCategoryRow, {
        props: { category: followUp, categories: [followUp, medical], settings },
        global: {
            config: { globalProperties: { $t: (key: string, replacements?: Record<string, string>) => $t(key, replacements) } as any },
            components: { STListItem },
            directives: { 'long-press': {}, 'tooltip': {} },
        },
    });

    const pill = container.querySelector('.st-filter-pill');
    expect(pill?.querySelector('.name-segment')?.textContent).toContain('Tetanus');
    expect(pill?.querySelector('.value-segment')?.textContent?.trim()).toBe($t('%BN'));
});
