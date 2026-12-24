// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import type { Organization } from '@stamhoofd/models';
import { BalanceItem, MemberFactory, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { appToUri, Permissions, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { TableHelper, WorkerData } from '../helpers/index.js';
import { initMembershipOrganization } from '../init/initMembershipOrganization.js';

test.describe('Charge a selection in the admin app @charge-admin', () => {
    let chargingOrganization: Organization;

    test.beforeAll(async () => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
        chargingOrganization = await initMembershipOrganization();
    });

    test.afterAll(async () => {
        await WorkerData.resetDatabase();
    });

    async function openAdmin(page: Page, path: string) {
        const admin = await new UserFactory({
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = await SessionService.createSession(admin);
        const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));
        await page.addInitScript(({ tokenString }) => {
            window.localStorage.setItem('token-platform', tokenString);
        }, { tokenString });
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('admin')}/${path}`);
        return new TableHelper(page);
    }

    async function charge(page: Page, text: string) {
        const view = page.getByTestId('save-view');
        await view.getByPlaceholder('Naam van de aanrekening').fill('Lidgeld');
        await view.getByTestId('input-errors').filter({ hasText: 'Eenheidsprijs' }).locator('input').first().fill('50');
        await view.getByTestId('save-button').click();
        const confirmation = page.getByTestId('centered-message');
        await expect(confirmation).toContainText(text);
        await confirmation.getByTestId('centered-message-button').filter({ hasText: 'Aanrekenen' }).click();
        await expect(page.getByTestId('toast-box')).toContainText('Het bedrag werd aangerekend');
    }

    test('only charges the organizations found by a search', async ({ page }) => {
        const suffix = Math.random().toString(36).slice(2, 8);
        const found = [
            await new OrganizationFactory({ name: `Chiro ${suffix} Noord` }).create(),
            await new OrganizationFactory({ name: `Chiro ${suffix} Zuid` }).create(),
        ];
        await new OrganizationFactory({ name: `Scouts ${suffix}` }).create();

        const table = await openAdmin(page, 'verenigingen/allemaal');
        await table.waitForFirstRow();
        await table.search(`Chiro ${suffix}`);
        await expect(table.getRows()).toHaveCount(2);

        await page.getByTestId('more-button').click();
        await expect(page.getByTestId('context-menu-item').filter({ hasText: 'Bedrag aanrekenen' })).toHaveClass(/disabled/);
        await page.getByTestId('context-menu-item-title').filter({ hasText: 'Selecteer alles' }).click();
        await table.clickAction('Bedrag aanrekenen');
        await expect(page.getByTestId('save-view')).toContainText('bij de 2 geselecteerde');
        await charge(page, 'aan 2');

        const items = await BalanceItem.select().where('organizationId', chargingOrganization.id).fetch();
        expect(items.map(item => item.payingOrganizationId).sort()).toEqual(found.map(o => o.id).sort());
    });

    test('counts the members again for another charging organization', async ({ page }) => {
        const suffix = Math.random().toString(36).slice(2, 8);
        const north = await new OrganizationFactory({ name: `Jeugdhuis ${suffix} Noord` }).create();
        const south = await new OrganizationFactory({ name: `Jeugdhuis ${suffix} Zuid` }).create();
        const lastName = `Kampmans${suffix}`;
        for (const [firstName, organization] of [['Anna', north], ['Bram', north], ['Cas', south]] as const) {
            await new MemberFactory({ organization, firstName, lastName }).create();
        }

        const table = await openAdmin(page, 'leden');
        await table.waitForFirstRow();
        await table.search(lastName);
        await expect(table.getRows()).toHaveCount(3);
        await table.clickAction('Selecteer alles');
        await table.clickAction('Bedrag aanrekenen');

        const view = page.getByTestId('save-view');
        const select = async (organization: Organization) => {
            await view.locator('.input.selectable').first().click();
            await page.getByTestId('organization-search-input').fill(organization.name);
            await page.getByTestId('organization-button').filter({ hasText: organization.name }).click();
        };
        await select(north);
        await expect(view).toContainText('bij de 2 geselecteerde leden');
        await select(south);
        await expect(view).toContainText('bij het geselecteerde lid');
        await charge(page, 'aan 1 lid');

        const items = await BalanceItem.select().where('organizationId', [north.id, south.id]).fetch();
        expect(items.map(item => item.organizationId)).toEqual([south.id]);
    });
});
