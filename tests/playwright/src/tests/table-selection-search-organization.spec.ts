// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { GroupFactory, MemberFactory, OrganizationFactory, OrganizationRegistrationPeriodFactory, Registration, RegistrationFactory, RegistrationPeriod, UserFactory } from '@stamhoofd/models';
import { appToUri, GroupCategory, GroupCategorySettings, MemberDetails, Permissions, STPackageBundle, Token as TokenStruct, TranslatedString, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { TableHelper, WorkerData } from '../helpers/index.js';

/** More than the first pages, so a search on the last name stays partly loaded. */
const peetersCount = 160;

test.describe('Checked rows outside the search stay out of actions @table-selection', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    async function openMembers(page: Page) {
        const organization = await new OrganizationFactory({ packages: [STPackageBundle.Members] }).create();
        await STPackageService.updateOrganizationPackages(organization.id);
        const period = (await RegistrationPeriod.getByID(organization.periodId))!;
        const organizationPeriod = await new OrganizationRegistrationPeriodFactory({ organization, period }).create();
        const group = await new GroupFactory({ organization, period, name: new TranslatedString('Kapoenen') }).create();
        const otherGroup = await new GroupFactory({ organization, period, name: new TranslatedString('Welpen') }).create();
        // The list of a whole category is only offered from two groups onwards
        const category = GroupCategory.create({
            settings: GroupCategorySettings.create({ name: 'Takken' }),
            groupIds: [group.id, otherGroup.id],
        });
        organizationPeriod.settings.categories.push(category);
        organizationPeriod.settings.rootCategory?.categoryIds.push(category.id);
        await organizationPeriod.save();

        const registrations = new Map<string, Registration>();
        const names = ['Bram', 'Zita', ...Array.from({ length: peetersCount - 2 }, (_, i) => `Lid ${String(i).padStart(3, '0')}`)];
        for (const [firstName, lastName] of [['Anna', 'Kampmans'], ...names.map(name => [name, 'Peeters'])]) {
            const member = await new MemberFactory({ organization, details: MemberDetails.create({ firstName, lastName }), generateData: false }).create();
            registrations.set(firstName, await new RegistrationFactory({ member, group }).create());
        }

        const user = await new UserFactory({ organization, permissions: Permissions.create({ level: PermissionLevel.Full }) }).create();
        const token = await SessionService.createSession(user);
        const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));
        await page.addInitScript(({ organizationId, tokenString }) => {
            window.localStorage.setItem('token-' + organizationId, tokenString);
        }, { organizationId: organization.id, tokenString });
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}`);
        await page.getByTestId('members-menu').getByText('Takken').click();
        await page.locator('.st-list-item').filter({ hasText: 'Alle leden in deze categorie' }).click();

        const table = new TableHelper(page);
        await expect(table.getResultCount()).toHaveText((peetersCount + 1).toString());
        return { table, registrations };
    }

    async function searchAndCheck(table: TableHelper, query: string, name: string) {
        await table.search(query);
        const row = table.getRow(name);
        await row.getByTestId('checkbox').click();
        await expect(row.getByRole('checkbox')).toBeChecked();
    }

    async function getUnsubscribed(registrations: Map<string, Registration>) {
        const current = await Registration.getByIDs(...[...registrations.values()].map(registration => registration.id));
        return [...registrations].filter(([, { id }]) => current.find(registration => registration.id === id)!.deactivatedAt).map(([name]) => name);
    }

    test('unsubscribes only the checked members that match the search', async ({ page }) => {
        test.setTimeout(120_000);
        const { table, registrations } = await openMembers(page);
        await searchAndCheck(table, 'Anna', 'Anna Kampmans');
        await searchAndCheck(table, 'Zita', 'Zita Peeters');
        const pages: Promise<string>[] = [];
        page.on('response', response => response.url().includes('/members?') && pages.push(response.text()));
        await searchAndCheck(table, 'Peeters', 'Bram Peeters');
        // Zita matches as well, but is not loaded
        await expect(table.getResultCount()).toHaveText(`${peetersCount} van ${peetersCount + 1}`);
        const loaded = (await Promise.all(pages)).join('');
        expect(loaded).toContain('Bram');
        expect(loaded).not.toContain('Zita');

        const warning = page.getByTestId('centered-message');
        await table.clickAction('Uitschrijven');
        await expect(warning).toContainText('1 aangevinkte rij wordt niet meegenomen');
        await warning.getByRole('button', { name: 'Annuleren' }).click();
        await expect(warning).toHaveCount(0);
        await expect(page.getByTestId('save-view')).toHaveCount(0);

        await page.route('**/members?*', route => route.abort());
        await table.clickAction('Uitschrijven');
        await expect(page.getByTestId('toast-box')).toContainText('Geen of slechte internetverbinding');
        await expect(warning).toHaveCount(0);
        await expect(page.getByTestId('save-view')).toHaveCount(0);
        await page.unroute('**/members?*');

        await table.clickAction('Uitschrijven');
        await warning.getByRole('button', { name: 'Doorgaan met 2 rijen' }).click();
        const view = page.getByTestId('save-view');
        await expect(view.locator('.st-list-item h3')).toHaveText(['Zita Peeters', 'Bram Peeters']);
        await view.getByTestId('save-button').click();
        await expect(view).toHaveCount(0);
        expect(await getUnsubscribed(registrations)).toEqual(['Bram', 'Zita']);

        await table.search('');
        await expect(table.getRow('Anna Kampmans').getByRole('checkbox')).toBeChecked();
    });

    test('explains that no checked member matches the search', async ({ page }) => {
        const { table, registrations } = await openMembers(page);
        await searchAndCheck(table, 'Anna', 'Anna Kampmans');
        await table.search('Peeters');
        await expect(table.getRow('Bram Peeters')).toBeVisible();

        await table.clickAction('Uitschrijven');
        const message = page.getByTestId('centered-message');
        await expect(message).toContainText('Geen enkele aangevinkte rij voldoet aan je zoekopdracht of filters');
        await expect(message.getByRole('button')).toHaveText(['Sluiten']);
        await message.getByRole('button').click();
        await expect(page.getByTestId('save-view')).toHaveCount(0);
        expect(await getUnsubscribed(registrations)).toEqual([]);
    });
});
