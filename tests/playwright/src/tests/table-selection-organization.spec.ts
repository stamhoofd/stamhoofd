// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { MemberFactory, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { appToUri, MemberDetails, Permissions, STPackageBundle, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { readFile } from 'node:fs/promises';
import XLSX from 'xlsx';
import { TableHelper, WorkerData } from '../helpers/index.js';

const camp = ['Anna', 'Bram', 'Cas'];
const others = ['Dirk', 'Elke', 'Fien', 'Gust', 'Hanne'];

test.describe('Unchecked rows stay out of actions after a search @table-selection', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    async function openMembers(page: Page, { list }: { list: boolean }) {
        const organization = await new OrganizationFactory({ packages: [STPackageBundle.Members] }).create();
        await STPackageService.updateOrganizationPackages(organization.id);
        if (list) {
            organization.privateMeta.featureFlags = [...organization.privateMeta.featureFlags, 'table-list-view'];
            await organization.save();
        }

        for (const firstName of [...camp, ...others]) {
            const lastName = camp.includes(firstName) ? 'Kampmans' : 'Peeters';
            await new MemberFactory({
                organization,
                details: MemberDetails.create({ firstName, lastName, email: `${firstName}@example.com`.toLowerCase() }),
                generateData: false,
            }).create();
        }

        const user = await new UserFactory({ organization, permissions: Permissions.create({ level: PermissionLevel.Full }) }).create();
        const token = await SessionService.createSession(user);
        const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));
        await page.addInitScript(({ organizationId, tokenString }) => {
            window.localStorage.setItem('token-' + organizationId, tokenString);
        }, { organizationId: organization.id, tokenString });
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}`);
        await page.getByTestId('members-menu').locator('button.menu-button', { hasText: 'Meer' }).click();
        await page.getByTestId('context-menu-item-title').filter({ hasText: 'Alle leden (alle werkjaren)' }).click();

        const table = new TableHelper(page);
        await expect(table.getResultCount()).toHaveText('8');
        await expect(table.getRows()).toHaveCount(8);
        await expect(page.getByTestId('table-list')).toHaveCount(list ? 1 : 0);
        return table;
    }

    async function uncheck(table: TableHelper, names: string[]) {
        for (const name of names) {
            const checkbox = table.getRow(name).getByRole('checkbox');
            await expect(checkbox).toBeChecked();
            // In the list view, a label with a larger touch area covers the checkbox
            await table.getRow(name).getByTestId('checkbox').click({ force: true });
            await expect(checkbox).not.toBeChecked();
        }
    }

    async function searchCamp(table: TableHelper) {
        await table.search('Kampmans');
        await expect(table.getResultCount()).toHaveText('3 van 8');
        await expect(table.getRows()).toHaveCount(3);
    }

    async function expectMailRecipients(page: Page, table: TableHelper, count: number) {
        await table.clickAction('Bericht sturen');
        await expect(page.locator('#mail-subject')).toBeVisible();
        const recipients = page.locator('.st-list-item').filter({ hasText: 'Aan:' });
        await expect(recipients.locator('.style-description-small')).toHaveText(count.toString());
    }

    async function exportedNames(page: Page, table: TableHelper) {
        await table.clickActions(['Exporteren naar', 'Excel...']);
        await page.getByTestId('save-view').getByTestId('save-button').click();
        const toast = page.getByTestId('toast-box').locator('.toast-view').filter({ hasText: 'Downloaden' });
        await expect(toast).toBeVisible({ timeout: 60_000 });
        const downloadPromise = page.waitForEvent('download');
        await toast.click();
        const path = test.info().outputPath('members.xlsx');
        await (await downloadPromise).saveAs(path);

        const cells = XLSX.utils.sheet_to_json<string[]>(XLSX.read(await readFile(path)).Sheets['Leden'], { header: 1 }).flat();
        return [...camp, ...others].filter(name => cells.includes(name));
    }

    for (const list of [false, true]) {
        test(`in the ${list ? 'list' : 'columns'} view`, async ({ page }) => {
            test.setTimeout(120_000);
            const table = await openMembers(page, { list });
            await table.clickAction('Selecteer alles');
            await uncheck(table, ['Anna', 'Dirk', 'Elke', 'Fien', 'Gust']);
            await searchCamp(table);
            await expect(table.getRow('Anna').getByRole('checkbox')).not.toBeChecked();
            await expect(table.getRow('Bram').getByRole('checkbox')).toBeChecked();

            expect(await exportedNames(page, table)).toEqual(['Bram', 'Cas']);
            await expectMailRecipients(page, table, 2);
        });
    }

    test('and nobody is left when every result is unchecked', async ({ page }) => {
        const table = await openMembers(page, { list: false });
        await table.clickAction('Selecteer alles');
        await uncheck(table, camp);
        await searchCamp(table);
        await expectMailRecipients(page, table, 0);
    });
});
