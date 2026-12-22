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

describe('ImportMembersQuestionsView', () => {
    test('refuses to import members that need a group in a period with only a waiting list', async () => {
        const waitingList = Group.create({
            type: GroupType.WaitingList,
            settings: GroupSettings.create({ name: new TranslatedString('Wachtlijst') }),
        });
        const period = OrganizationRegistrationPeriod.create({ period: RegistrationPeriod.create({}), groups: [waitingList] });
        const organization = Organization.create({ period });
        const member = new ImportMemberResult(1, { existingMember: null, organization });
        member.addPatch({ firstName: 'Lid', lastName: 'Een' });

        // A test renders the view right away, without loading it asynchronously
        // eslint-disable-next-line stamhoofd/async-component-with-properties
        const root = new ComponentWithProperties(ImportMembersQuestionsView, { period, importMemberResults: [member] });
        render({ render: () => h(ModalStackComponent, { root }) }, {
            global: {
                config: { globalProperties: { $t: (key: string, replacements?: Record<string, string>) => $t(key, replacements), STAMHOOFD: { userMode: 'organization' } } as any },
                components: { STErrorsDefault, STNavigationBar, SaveView },
                directives: { tooltip: {} },
                provide: { $context: new SessionContext(organization, Platform.create({})) },
            },
        });

        await page.getByRole('button', { name: 'Importeer 1 leden' }).click();

        await expect.element(page.getByText($t('Er zijn geen inschrijvingsgroepen waarin we deze leden kunnen inschrijven. Maak eerst een inschrijvingsgroep aan.'))).toBeVisible();
        expect(member.importRegistrationResult.autoAssignedGroup).toBeNull();
        expect(member.isMemberImported).toBe(false);
    });
});
