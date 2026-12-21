// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { GroupService } from '@stamhoofd/backend/services/GroupService';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import type { Organization, User } from '@stamhoofd/models';
import { GroupFactory, MemberFactory, OrganizationFactory, RegistrationFactory, UserFactory } from '@stamhoofd/models';
import { Address, appToUri, MemberDetails, Permissions, STPackageBundle, Token as TokenStruct, TranslatedString, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { Country } from '@stamhoofd/types/Country';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { WorkerData } from '../helpers/index.js';

/**
 * On a phone a table shows no filter pills, only a dot on its filter button. The filter button opens the active filters
 * in a bottom sheet, where filters are added, edited and removed.
 */
test.describe('Filters of a table in a bottom sheet on a phone @filter-pills', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    async function seed(): Promise<{ organization: Organization; user: User }> {
        const runId = `${WorkerData.id}-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
        const organization = await new OrganizationFactory({
            name: `Filter Sheet ${runId}`,
            uri: `filter-sheet-${runId}`,
            packages: [STPackageBundle.Members],
        }).create();
        await STPackageService.updateOrganizationPackages(organization.id);

        const members = [
            { firstName: 'Jan', lastName: 'Peeters', street: 'Kerkstraat', group: 'Kapoenen' },
            { firstName: 'Piet', lastName: 'Peeters', street: 'Dorpstraat', group: 'Kapoenen' },
            { firstName: 'An', lastName: 'Peeters', street: 'Kerkstraat', group: 'Welpen' },
            { firstName: 'Jan', lastName: 'Janssens', street: 'Kerkstraat', group: null },
        ];
        const groups = new Map<string, Awaited<ReturnType<GroupFactory['create']>>>();
        for (const name of ['Kapoenen', 'Welpen']) {
            groups.set(name, await new GroupFactory({ organization, name: new TranslatedString(name) }).create());
        }
        for (const { firstName, lastName, street, group } of members) {
            const member = await new MemberFactory({
                organization,
                details: MemberDetails.create({
                    firstName,
                    lastName,
                    address: Address.create({ street, number: '1', postalCode: '9000', city: 'Gent', country: Country.Belgium }),
                }),
                generateData: false,
            }).create();
            if (group) {
                await new RegistrationFactory({ member, group: groups.get(group)! }).create();
            }
        }
        for (const group of groups.values()) {
            await GroupService.refreshOccupancy(group);
            await group.save();
        }

        const user = await new UserFactory({
            firstName: 'Filter',
            lastName: 'Admin',
            email: `filter-sheet-${runId}@test.be`,
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        return { organization, user };
    }

    async function openAllMembers(page: Page, { organization, user }: { organization: Organization; user: User }) {
        const token = await SessionService.createSession(user);
        const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));
        await page.addInitScript(({ organizationId, tokenString }) => {
            window.localStorage.setItem('token-' + organizationId, tokenString);
        }, { organizationId: organization.id, tokenString });

        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}`);
        const membersMenu = page.getByTestId('members-menu');
        await membersMenu.locator('button.menu-button', { hasText: 'Meer' }).click();
        await page.getByTestId('context-menu-item-title').filter({ hasText: 'Alle leden (alle werkjaren)' }).click();
    }

    test('opens the filter list without active filters, and adds, edits and removes filters in the bottom sheet', async ({ page }) => {
        test.setTimeout(90_000);
        await openAllMembers(page, await seed());

        const count = page.locator('.title-suffix');
        await expect(count).toHaveText('4');

        const filterButton = page.locator('.input-with-buttons button:has(.icon.filter)');
        const dot = filterButton.locator('.icon.dot');
        await expect(dot).toHaveCount(0);

        // Without active filters, the filter button opens the list of filters right away. Closing it adds nothing.
        const sheet = page.getByRole('dialog');
        const filterList = sheet.getByRole('combobox', { name: 'Filter op…' });
        const activeFilters = sheet.getByRole('group', { name: 'Filters' });
        await filterButton.click();
        await expect(filterList).toBeVisible();
        await expect(activeFilters).toHaveCount(0);
        await page.goBack();
        await expect(sheet).toHaveCount(0);
        await expect(dot).toHaveCount(0);

        // A tick changes the table right away, without Toepassen. Back shows the active filters with the new pill.
        const pills = sheet.getByTestId('filter-pill');
        await filterButton.click();
        await sheet.getByRole('option', { name: 'Leeftijdsgroep', exact: true }).click();
        await sheet.getByRole('option', { name: /Kapoenen/ }).click();
        await expect(sheet.getByRole('option', { name: /Kapoenen/ })).toHaveAttribute('aria-checked', 'true');
        await expect(count).toHaveText('2 van 4');
        await expect(sheet.getByRole('button', { name: 'Toepassen' })).toHaveCount(0);
        await sheet.getByRole('button', { name: 'Terug' }).click();

        await expect(activeFilters).toBeVisible();
        await expect(pills).toHaveText([/Leeftijdsgroep\s*is\s*Kapoenen/]);
        await expect(count).toHaveText('2 van 4');

        // The active filters replaced the list and the editor: back in the browser closes the sheet
        await page.goBack();
        await expect(sheet).toHaveCount(0);
        await expect(count).toHaveText('2 van 4');
        await filterButton.click();
        await expect(activeFilters).toBeVisible();
        await expect(pills).toHaveText([/Leeftijdsgroep\s*is\s*Kapoenen/]);

        await sheet.getByRole('button', { name: 'Filter', exact: true }).click();
        await sheet.getByRole('option', { name: 'Straatnaam', exact: true }).click();
        await sheet.getByTestId('menu-field').fill('Kerkstraat');
        await sheet.getByRole('button', { name: 'Toepassen' }).click();

        await expect(pills).toHaveText([/Leeftijdsgroep\s*is\s*Kapoenen/, /Straatnaam\s*bevat\s*Kerkstraat/]);
        await expect(count).toHaveText('1 van 4');

        // The value of a pill opens the editor of its filter. The name is only text.
        await expect(pills.nth(0).getByRole('button', { name: 'Leeftijdsgroep', exact: true })).toHaveCount(0);
        await pills.nth(0).getByRole('button', { name: 'Kapoenen', exact: true }).click();
        await sheet.getByRole('option', { name: /Welpen/ }).click();
        await expect(count).toHaveText('2 van 4');
        await sheet.getByRole('button', { name: 'Terug' }).click();
        await expect(pills.nth(0)).toHaveText(/Leeftijdsgroep\s*is\s*Kapoenen, Welpen/);

        // Ticking in a pill and tapping next to the sheet keeps the tick
        await pills.nth(0).getByRole('button', { name: 'Kapoenen, Welpen', exact: true }).click();
        await sheet.getByRole('option', { name: /Kapoenen/ }).click();
        await expect(count).toHaveText('1 van 4');
        await page.getByTestId('bottom-sheet-backdrop').click({ position: { x: 20, y: 20 } });
        await expect(sheet).toHaveCount(0);
        await filterButton.click();
        await expect(pills.nth(0)).toHaveText(/Leeftijdsgroep\s*is\s*Welpen/);
        await expect(count).toHaveText('1 van 4');
        await sheet.getByRole('button', { name: 'Leeftijdsgroep verwijderen' }).click();
        await sheet.getByRole('button', { name: 'Filter', exact: true }).click();
        await sheet.getByRole('option', { name: 'Leeftijdsgroep', exact: true }).click();
        await sheet.getByRole('option', { name: /Kapoenen/ }).click();
        await sheet.getByRole('option', { name: /Welpen/ }).click();
        await sheet.getByRole('button', { name: 'Terug' }).click();
        await expect(pills).toHaveText([/Straatnaam\s*bevat\s*Kerkstraat/, /Leeftijdsgroep\s*is\s*Kapoenen, Welpen/]);
        await expect(count).toHaveText('2 van 4');

        await sheet.getByRole('button', { name: 'Straatnaam verwijderen' }).click();
        await expect(pills).toHaveCount(1);
        await expect(count).toHaveText('3 van 4');

        // Done: a tap next to the sheet closes it. The table shows the dot instead of pills.
        await page.getByTestId('bottom-sheet-backdrop').click({ position: { x: 20, y: 20 } });
        await expect(sheet).toHaveCount(0);
        await expect(dot).toHaveCount(1);
        await expect(page.getByTestId('filter-pill')).toHaveCount(0);

        // With active filters, the filter button opens them. Wissen keeps the empty list of active filters.
        await filterButton.click();
        await expect(pills).toHaveCount(1);
        await sheet.getByRole('button', { name: 'Wissen' }).click();
        await expect(pills).toHaveCount(0);
        await expect(count).toHaveText('4');
        await expect(activeFilters).toBeVisible();
        await expect(sheet.getByRole('button', { name: 'Filter', exact: true })).toBeVisible();
    });

    test('builds a filter group (en/of) in the bottom sheet: back from a condition comes back to the group, back from the group to the filters', async ({ page }) => {
        test.setTimeout(90_000);
        await openAllMembers(page, await seed());

        const count = page.locator('.title-suffix');
        await expect(count).toHaveText('4');

        // Without active filters, the filter button opens the list of filters right away
        await page.locator('.input-with-buttons button:has(.icon.filter)').click();
        const sheet = page.getByRole('dialog');
        await sheet.getByRole('option', { name: 'Filtergroep (en/of)' }).click();

        // The group starts empty, with only + Filter
        const group = sheet.getByRole('group', { name: 'Filtergroep' });
        await expect(sheet.getByRole('heading', { name: 'Filtergroep' })).toBeVisible();
        const conditions = group.getByTestId('condition-pill');
        await expect(conditions).toHaveCount(0);
        const toepassen = sheet.getByRole('button', { name: 'Toepassen' });
        const back = sheet.getByRole('button', { name: 'Terug' });

        // A tick is in the table right away, and back comes back to the group
        await group.getByRole('button', { name: 'Filter', exact: true }).click();
        await sheet.getByRole('listbox', { name: 'Filtergroep' }).getByRole('option', { name: 'Leeftijdsgroep', exact: true }).click();
        await sheet.getByRole('option', { name: /Welpen/ }).click();
        await expect(count).toHaveText('1 van 4');
        await expect(toepassen).toHaveCount(0);
        await back.click();
        await expect(conditions).toHaveText([/Leeftijdsgroep\s*is\s*Welpen/]);

        // A text filter keeps Toepassen
        await group.getByRole('button', { name: 'Filter', exact: true }).click();
        await sheet.getByRole('listbox', { name: 'Filtergroep' }).getByRole('option', { name: 'Straatnaam', exact: true }).click();
        await sheet.getByTestId('menu-field').fill('Dorpstraat');
        await toepassen.click();
        await expect(conditions).toHaveText([/Leeftijdsgroep\s*is\s*Welpen/, /Straatnaam\s*bevat\s*Dorpstraat/]);
        await expect(group.getByRole('combobox', { name: 'Combineer de voorwaarden met' })).toHaveValue('or');

        // The group itself has no Toepassen: back shows the active filters
        await expect(toepassen).toHaveCount(0);
        await back.click();
        await expect(sheet.getByRole('group', { name: 'Filters' })).toBeVisible();
        await expect(sheet.getByTestId('filter-pill')).toHaveText([/Leeftijdsgroep is Welpen of Straatnaam bevat Dorpstraat/]);
        await expect(count).toHaveText('2 van 4');
    });
});
