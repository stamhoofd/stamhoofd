import { ComponentWithProperties, ModalStackComponent } from '@stamhoofd/browser-navigation';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';
import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Group, GroupSettings, GroupType, Organization, OrganizationRegistrationPeriod, Platform, RegistrationPeriod, TranslatedString } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import { ImportMemberResult } from '../../../../../classes/import/ImportMemberResult';
import ImportMembersQuestionsView from './ImportMembersQuestionsView.vue';

function createGroup(name: string, type: GroupType) {
    return Group.create({ type, settings: GroupSettings.create({ name: new TranslatedString(name) }) });
}

function createImportedMember(organization: Organization, firstName: string, group: Group | null) {
    const member = new ImportMemberResult(1, { existingMember: null, organization });
    member.addPatch({ firstName, lastName: 'Peeters' });
    member.importRegistrationResult.group = group;
    return member;
}

function renderView(organization: Organization, importMemberResults: ImportMemberResult[]) {
    // A test renders the view right away, without loading it asynchronously
    // eslint-disable-next-line stamhoofd/async-component-with-properties
    const root = new ComponentWithProperties(ImportMembersQuestionsView, { period: organization.period, importMemberResults });
    render({ render: () => h(ModalStackComponent, { root }) }, {
        global: {
            config: { globalProperties: { $t: (key: string, replacements?: Record<string, string>) => $t(key, replacements), STAMHOOFD: { userMode: 'organization' } } as any },
            components: { STErrorsDefault, STNavigationBar, SaveView },
            directives: { tooltip: {} },
            provide: { $context: new SessionContext(organization, Platform.create({})) },
        },
    });
}

function createOrganization(groups: Group[]) {
    return Organization.create({ period: OrganizationRegistrationPeriod.create({ period: RegistrationPeriod.create({}), groups }) });
}

describe('ImportMembersQuestionsView', () => {
    test('refuses to import members that need a group in a period with only a waiting list', async () => {
        const organization = createOrganization([createGroup('Wachtlijst', GroupType.WaitingList)]);
        const member = createImportedMember(organization, 'Lid', null);
        renderView(organization, [member]);

        await page.getByRole('button', { name: 'Importeer 1 leden' }).click();

        await expect.element(page.getByText($t('Er zijn geen inschrijvingsgroepen waarin we deze leden kunnen inschrijven. Maak eerst een inschrijvingsgroep aan.'))).toBeVisible();
        expect(member.importRegistrationResult.autoAssignedGroup).toBeNull();
        expect(member.isMemberImported).toBe(false);
    });

    test('does not ask whether members of a waiting list paid', async () => {
        const waitingList = createGroup('Wachtlijst', GroupType.WaitingList);
        const organization = createOrganization([waitingList]);
        renderView(organization, [createImportedMember(organization, 'Lies', waitingList)]);

        await expect.element(page.getByRole('button', { name: 'Importeer 1 leden' })).toBeVisible();
        await expect.element(page.getByText($t('%19D'))).not.toBeInTheDocument();
    });

    test('asks whether members paid when their group has no waiting list to put them on', async () => {
        const group = createGroup('Welpen', GroupType.Membership);
        const waitingList = createGroup('Wachtlijst', GroupType.WaitingList);
        const groupWithWaitingList = createGroup('Kapoenen', GroupType.Membership);
        groupWithWaitingList.waitingList = waitingList;
        const organization = createOrganization([group, groupWithWaitingList, waitingList]);
        renderView(organization, [createImportedMember(organization, 'Eva', group)]);

        await page.getByText($t('%18t')).click();
        await expect.element(page.getByText($t('%1Bu', { groups: 'Welpen' }))).toBeVisible();
        await expect.element(page.getByText($t('%19D'))).toBeVisible();
    });

    test('shows for each member of a mixed file where they are registered, and only the payment status of registration groups', async () => {
        const group = createGroup('Kapoenen', GroupType.Membership);
        const waitingList = createGroup('Wachtlijst', GroupType.WaitingList);
        const organization = createOrganization([group, waitingList]);
        renderView(organization, [createImportedMember(organization, 'Eva', group), createImportedMember(organization, 'Lies', waitingList)]);

        await expect.element(page.getByText($t('%19D'))).toBeVisible();
        await page.getByText($t('%197')).click();

        await expect.element(page.getByText($t('%19X', { group: 'Kapoenen' }) + ' (' + $t('%199') + ')')).toBeVisible();
        await expect.element(page.getByText($t('%1Bw', { group: 'Wachtlijst' }))).toBeVisible();
        await expect.element(page.getByText($t('%1Bw', { group: 'Wachtlijst' }) + ' (')).not.toBeInTheDocument();
    });
});
