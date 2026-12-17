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
import { appToUri, Gender, MemberDetails, Permissions, STPackageBundle, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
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

        const members: [string, string, Gender][] = [
            ['Jan', 'Peeters', Gender.Male],
            ['Piet', 'Peeters', Gender.Male],
            ['An', 'Peeters', Gender.Female],
            ['Jan', 'Janssens', Gender.Male],
        ];
        for (const [firstName, lastName, gender] of members) {
            await new MemberFactory({
                organization,
                details: MemberDetails.create({ firstName, lastName, gender }),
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
     * Adds a filter with the existing filter editor, which the add button of the pills opens too.
     */
    async function addFilter(page: Page, opener: Locator, name: string, fill: (sheet: Locator) => Promise<void>) {
        await opener.click();
        const sheet = page.locator('.positionable-sheet');
        await sheet.locator('.st-list-item').filter({ has: page.getByRole('heading', { name, exact: true }) }).click();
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

        await addFilter(page, filterButton, 'Gender', async (editor) => {
            await editor.getByText('Man', { exact: true }).click();
        });
        await expect(pills).toHaveCount(1);
        await expect(count).toHaveText('3 van 4');

        await addFilter(page, addButton, 'Voornaam', async (editor) => {
            await editor.locator('input.input.option').fill('Jan');
        });
        await addFilter(page, addButton, 'Achternaam', async (editor) => {
            await editor.locator('input.input.option').fill('Peeters');
        });

        await expect(pills).toHaveCount(3);
        await expect(pills.nth(0)).toHaveText(/Gender\s*is\s*Man/);
        await expect(pills.nth(1)).toHaveText(/Voornaam\s*bevat\s*Jan/);
        await expect(pills.nth(2)).toHaveText(/Achternaam\s*bevat\s*Peeters/);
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

        await page.getByRole('button', { name: 'Achternaam verwijderen' }).click();
        await expect(pills).toHaveCount(2);
        await expect(count).toHaveText('2 van 4');
        await expect(rows.filter({ hasText: 'Janssens' })).toHaveCount(1);

        // A click on a pill opens the editor of that filter
        await pills.nth(1).getByRole('button', { name: 'Voornaam', exact: true }).click();
        const sheet = page.locator('.positionable-sheet');
        await sheet.locator('input.input.option').fill('Piet');
        await sheet.getByRole('button', { name: 'Toepassen' }).click();
        await expect(sheet).toHaveCount(0);
        await expect(pills.nth(1)).toHaveText(/Voornaam\s*bevat\s*Piet/);
        await expect(count).toHaveText('1 van 4');
        await expect(rows.filter({ hasText: 'Piet' })).toHaveCount(1);

        await page.getByRole('button', { name: 'Wissen' }).click();
        await expect(pills).toHaveCount(0);
        await expect(count).toHaveText('4');
        await expect(rows).toHaveCount(4);
    });
});
