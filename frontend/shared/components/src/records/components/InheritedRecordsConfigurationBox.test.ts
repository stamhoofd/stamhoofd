import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { GroupType, Organization, OrganizationRecordsConfiguration, Platform, PropertyFilter, RecordCategory, RecordSettings, RecordType, TranslatedString } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import InheritedRecordsConfigurationBox from './InheritedRecordsConfigurationBox.vue';

function renderPill(props: { recordsConfiguration: OrganizationRecordsConfiguration; inheritedRecordsConfiguration?: OrganizationRecordsConfiguration }) {
    const { container } = render(InheritedRecordsConfigurationBox, {
        props,
        global: {
            config: { globalProperties: { $t: (key: string, replacements?: Record<string, string>) => $t(key, replacements) } as any },
            provide: { $context: new SessionContext(Organization.create({ name: 'Scouts Gent' }), Platform.create({})), stamhoofd_app: 'dashboard' },
            directives: { tooltip: {} },
        },
    });
    const pill = container.querySelector('.st-filter-pill');
    return { name: pill?.querySelector('.name-segment')?.textContent, value: pill?.querySelector('.value-segment')?.textContent?.trim() };
}

test('shows a condition of an inherited questionnaire on the answer to an inherited question', () => {
    const tetanus = RecordSettings.create({ name: TranslatedString.create('Tetanus'), type: RecordType.Checkbox });
    const medical = RecordCategory.create({ name: TranslatedString.create('Medische fiche'), records: [tetanus] });
    const followUp = RecordCategory.create({
        name: TranslatedString.create('Opvolging'),
        filter: new PropertyFilter({ recordAnswers: { [tetanus.id]: { selected: { $in: [false] } } } }, {}),
    });

    const pill = renderPill({
        recordsConfiguration: OrganizationRecordsConfiguration.create({}),
        inheritedRecordsConfiguration: OrganizationRecordsConfiguration.create({ recordCategories: [medical, followUp] }),
    });

    expect(pill.name).toContain('Tetanus');
    expect(pill.value).toBe($t('%BN'));
});

test('shows a condition of member data on the group of a registration', () => {
    const inKapoenen = { registrations: { $elemMatch: { groupId: { $: '$rel' as const, value: 'group-1', name: 'Kapoenen', type: GroupType.Membership } } } };

    const pill = renderPill({ recordsConfiguration: OrganizationRecordsConfiguration.create({ phone: new PropertyFilter(inKapoenen, {}) }) });

    expect(pill.value).toContain('Kapoenen');
});
