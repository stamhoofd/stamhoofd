import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Organization, OrganizationRecordsConfiguration, Platform, PropertyFilter, RecordCategory, RecordSettings, RecordType, TranslatedString } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import InheritedRecordsConfigurationBox from './InheritedRecordsConfigurationBox.vue';

test('shows a condition of an inherited questionnaire on the answer to an inherited question', () => {
    const tetanus = RecordSettings.create({ name: TranslatedString.create('Tetanus'), type: RecordType.Checkbox });
    const medical = RecordCategory.create({ name: TranslatedString.create('Medische fiche'), defaultEnabled: true, records: [tetanus] });
    const followUp = RecordCategory.create({
        name: TranslatedString.create('Opvolging'),
        defaultEnabled: true,
        filter: new PropertyFilter({ recordAnswers: { [tetanus.id]: { selected: { $in: [false] } } } }, {}),
    });

    const { container } = render(InheritedRecordsConfigurationBox, {
        props: {
            recordsConfiguration: OrganizationRecordsConfiguration.create({}),
            inheritedRecordsConfiguration: OrganizationRecordsConfiguration.create({ recordCategories: [medical, followUp] }),
        },
        global: {
            config: { globalProperties: { $t: (key: string, replacements?: Record<string, string>) => $t(key, replacements) } as any },
            provide: { $context: new SessionContext(Organization.create({ name: 'Scouts Gent' }), Platform.create({})), stamhoofd_app: 'dashboard' },
            directives: { tooltip: {} },
        },
    });

    const pill = container.querySelector('.st-filter-pill');
    expect(pill?.querySelector('.name-segment')?.textContent).toContain('Tetanus');
    expect(pill?.querySelector('.value-segment')?.textContent?.trim()).toBe($t('%BN'));
});
