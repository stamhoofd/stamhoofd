// test should always be imported first
import { test, setup } from '../test-fixtures/base.js';
setup();

// other imports
import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import type { Organization, User } from '@stamhoofd/models';
import { MemberFactory, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { Address, appToUri, MemberDetails, Permissions, STPackageBundle, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { Country } from '@stamhoofd/types/Country';
import { WorkerData } from '../helpers/index.js';

test.describe('Active filters as pills below the search bar of a table @filter-pills', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    async function seed(): Promise<{ organization: Organization; user: User }> {
        const runId = `${WorkerData.id}-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
        const organization = await new OrganizationFactory({
            name: `Filter Pills ${runId}`,
            uri: `filter-pills-${runId}`,
            packages: [STPackageBundle.Members],
        }).create();
        await STPackageService.updateOrganizationPackages(organization.id);

        // Filters that every members table has, regardless of the settings of the organization
        const members: { firstName: string; lastName: string; street: string; city: string }[] = [
            { firstName: 'Jan', lastName: 'Peeters', street: 'Kerkstraat', city: 'Gent' },
            { firstName: 'Piet', lastName: 'Peeters', street: 'Dorpstraat', city: 'Gent' },
            { firstName: 'An', lastName: 'Peeters', street: 'Kerkstraat', city: 'Antwerpen' },
            { firstName: 'Jan', lastName: 'Janssens', street: 'Kerkstraat', city: 'Gent' },
        ];
        for (const { firstName, lastName, street, city } of members) {
            await new MemberFactory({
                organization,
                details: MemberDetails.create({
                    firstName,
                    lastName,
                    email: `${firstName}@${lastName}.test`.toLowerCase(),
                    address: Address.create({ street, number: '1', postalCode: '9000', city, country: Country.Belgium }),
                }),
                generateData: false,
            }).create();
        }

        const user = await new UserFactory({
            firstName: 'Filter',
            lastName: 'Admin',
            email: `filter-pills-${runId}@test.be`,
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

    /**
     * Adds a filter with the compact filter sheet, which the add button of the pills opens too.
     */
    async function addFilter(page: Page, opener: Locator, name: string, fill: (sheet: Locator) => Promise<void>) {
        await opener.click();
        const sheet = page.locator('.positionable-sheet');
        await sheet.getByRole('option', { name, exact: true }).click();
        await fill(sheet);
        await sheet.getByRole('button', { name: 'Toepassen' }).click();
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(0);
    }

    test('shows a pill per filter, edits and removes one, and removes all of them with Wissen', async ({ page }) => {
        test.setTimeout(90_000);
        await page.setViewportSize({ width: 1280, height: 900 });
        await openAllMembers(page, await seed());

        const rows = page.getByTestId('table').locator('[data-testid="table-row"]:visible');
        const count = page.locator('.title-suffix');
        await expect(count).toHaveText('4');

        const pills = page.getByTestId('filter-pill');
        const filterButton = page.locator('.input-with-buttons').getByRole('button', { name: 'Filter' });
        const addButton = page.getByRole('button', { name: 'Filter toevoegen' });

        await addFilter(page, filterButton, 'Gemeente', async (editor) => {
            await editor.locator('input.input.option').fill('Gent');
        });
        await expect(pills).toHaveCount(1);
        await expect(count).toHaveText('3 van 4');

        await addFilter(page, addButton, 'E-mailadres lid', async (editor) => {
            await editor.locator('input.input.option').fill('peeters');
        });
        await addFilter(page, addButton, 'Straatnaam', async (editor) => {
            await editor.locator('input.input.option').fill('Kerkstraat');
        });

        await expect(pills).toHaveCount(3);
        await expect(pills.nth(0)).toHaveText(/Gemeente\s*bevat\s*Gent/);
        await expect(pills.nth(1)).toHaveText(/E-mailadres lid\s*bevat\s*peeters/);
        await expect(pills.nth(2)).toHaveText(/Straatnaam\s*bevat\s*Kerkstraat/);
        await expect(count).toHaveText('1 van 4');
        await expect(rows).toHaveCount(1);
        // The pills replace the dot on the filter button, except on small screens
        const dot = page.locator('.input-with-buttons .icon.dot');
        await expect(dot).toHaveCount(0);
        await page.setViewportSize({ width: 700, height: 900 });
        await expect(pills).toHaveCount(0);
        await expect(dot).toHaveCount(1);
        await page.setViewportSize({ width: 1280, height: 900 });
        await expect(pills).toHaveCount(3);

        await page.getByRole('button', { name: 'Straatnaam verwijderen' }).click();
        await expect(pills).toHaveCount(2);
        await expect(count).toHaveText('2 van 4');
        await expect(rows.filter({ hasText: 'Piet Peeters' })).toHaveCount(1);

        // A click on a pill opens the editor of that filter
        await pills.nth(1).getByRole('button', { name: 'E-mailadres lid', exact: true }).click();
        const sheet = page.locator('.positionable-sheet');
        await sheet.locator('input.input.option').fill('janssens');
        await sheet.getByRole('button', { name: 'Toepassen' }).click();
        await expect(sheet).toHaveCount(0);
        await expect(pills.nth(1)).toHaveText(/E-mailadres lid\s*bevat\s*janssens/);
        await expect(count).toHaveText('1 van 4');
        await expect(rows.filter({ hasText: 'Jan Janssens' })).toHaveCount(1);

        await page.getByRole('button', { name: 'Wissen' }).click();
        await expect(pills).toHaveCount(0);
        await expect(count).toHaveText('4');
        await expect(rows).toHaveCount(4);
    });

    test('searches the compact filter sheet, also inside relations, and edits a filter that already has a pill', async ({ page }) => {
        test.setTimeout(90_000);
        await page.setViewportSize({ width: 1280, height: 900 });
        await openAllMembers(page, await seed());
        const count = page.locator('.title-suffix');
        await expect(count).toHaveText('4');

        await page.locator('.input-with-buttons').getByRole('button', { name: 'Filter' }).click();
        const sheet = page.locator('.positionable-sheet');
        const search = sheet.getByRole('combobox', { name: 'Filter op…' });
        await expect(search).toBeFocused();
        await expect(sheet.getByRole('group', { name: 'Geavanceerd' }).getByRole('option', { name: 'Filtergroep (en/of)' })).toBeVisible();

        // A filter inside a relation shows up below the name of the relation
        await search.fill('werkjaar');
        await expect(sheet.getByRole('group', { name: 'Historische inschrijving' }).getByRole('option', { name: 'Werkjaar' })).toBeVisible();

        // Enter opens the first result in the same sheet, applying goes back to the list
        await search.fill('gemeente');
        await expect(sheet.getByRole('option').first()).toHaveText('Gemeente');
        await search.press('Enter');
        await sheet.locator('input.input.option').fill('Gent');
        await sheet.getByRole('button', { name: 'Toepassen' }).click();
        await expect(search).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(0);

        const pills = page.getByTestId('filter-pill');
        await expect(pills).toHaveText([/Gemeente\s*bevat\s*Gent/]);
        await expect(count).toHaveText('3 van 4');

        // Choosing the same filter again edits its pill instead of adding a second one
        await page.getByRole('button', { name: 'Filter toevoegen' }).click();
        await sheet.getByRole('option', { name: 'Gemeente', exact: true }).click();
        await expect(sheet.locator('input.input.option')).toHaveValue('Gent');
        await sheet.locator('input.input.option').fill('Antwerpen');
        await sheet.getByRole('button', { name: 'Toepassen' }).click();
        await page.keyboard.press('Escape');

        await expect(pills).toHaveText([/Gemeente\s*bevat\s*Antwerpen/]);
        await expect(count).toHaveText('1 van 4');
    });
});
