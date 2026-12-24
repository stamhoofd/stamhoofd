// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import type { Organization } from '@stamhoofd/models';
import { BalanceItem, Member, MemberFactory, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { appToUri, MemberDetails, Permissions, STPackageBundle, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { TableHelper, WorkerData } from '../helpers/index.js';

const camp = ['Anna', 'Bram', 'Cas'];
const others = ['Dirk', 'Elke', 'Fien', 'Gust', 'Hanne'];

test.describe('Charge the members found by a search @charge-members', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    async function createMember(organization: Organization, firstName: string, lastName: string) {
        await new MemberFactory({
            organization,
            details: MemberDetails.create({ firstName, lastName, email: `${firstName}@example.com`.toLowerCase() }),
            generateData: false,
        }).create();
    }

    async function openMembers(page: Page) {
        const organization = await new OrganizationFactory({ packages: [STPackageBundle.Members] }).create();
        await STPackageService.updateOrganizationPackages(organization.id);
        for (const firstName of [...camp, ...others]) {
            await createMember(organization, firstName, camp.includes(firstName) ? 'Kampmans' : 'Peeters');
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
        await table.search('Kampmans');
        await expect(table.getResultCount()).toHaveText('3 van 8');
        await expect(table.getRows()).toHaveCount(3);
        return { organization, table };
    }

    async function fillCharge(page: Page) {
        const view = page.getByTestId('save-view');
        await view.getByPlaceholder('Naam van de aanrekening').fill('Kampgeld');
        await view.getByTestId('input-errors').filter({ hasText: 'Eenheidsprijs' }).locator('input').first().fill('50');
        return view;
    }

    async function confirmCharge(page: Page, text: string) {
        await page.getByTestId('save-view').getByTestId('save-button').click();
        const confirmation = page.getByTestId('centered-message');
        await expect(confirmation).toContainText(text);
        await confirmation.getByTestId('centered-message-button').filter({ hasText: 'Aanrekenen' }).click();
    }

    async function getChargedNames(organization: Organization) {
        const items = await BalanceItem.select().where('organizationId', organization.id).fetch();
        const members = await Member.getByIDs(...items.map(item => item.memberId!));
        expect(members).toHaveLength(items.length);
        return members.map(member => member.details.firstName).sort();
    }

    test('only charges the search results, and only after selecting them', async ({ page }) => {
        const { organization, table } = await openMembers(page);

        await page.getByTestId('more-button').click();
        await expect(page.getByTestId('context-menu-item').filter({ hasText: 'Bedrag aanrekenen' })).toHaveClass(/disabled/);
        await page.getByTestId('context-menu-item-title').filter({ hasText: 'Selecteer alles' }).click();

        await table.clickAction('Bedrag aanrekenen');
        await expect(page.getByTestId('save-view')).toContainText('3 geselecteerde leden');
        await fillCharge(page);
        await confirmCharge(page, 'aan 3 leden');

        await expect(page.getByTestId('toast-box')).toContainText('Het bedrag werd aangerekend');
        expect(await getChargedNames(organization)).toEqual(camp);
    });

    test('asks to confirm again when the selection changed', async ({ page }) => {
        const { organization, table } = await openMembers(page);
        await table.clickAction('Selecteer alles');
        await table.clickAction('Bedrag aanrekenen');
        await expect(page.getByTestId('save-view')).toContainText('3 geselecteerde leden');
        const view = await fillCharge(page);

        await createMember(organization, 'Dora', 'Kampmans');
        await confirmCharge(page, 'aan 3 leden');

        await expect(view.getByTestId('input-error')).toContainText('Er werd niets aangerekend');
        await expect(page.getByTestId('save-view')).toContainText('4 geselecteerde leden');
        expect(await getChargedNames(organization)).toEqual([]);

        await confirmCharge(page, 'aan 4 leden');
        await expect(page.getByTestId('toast-box')).toContainText('Het bedrag werd aangerekend');
        expect(await getChargedNames(organization)).toEqual([...camp, 'Dora']);
    });

    test('cannot charge until the count is loaded', async ({ page }) => {
        const { table } = await openMembers(page);
        await table.clickAction('Selecteer alles');

        await page.route('**/members/count', async route => route.request().method() === 'POST' ? await route.abort() : await route.continue());
        await table.clickAction('Bedrag aanrekenen');
        const error = page.getByTestId('charge-count-error');
        await expect(error).toBeVisible();
        const view = await fillCharge(page);
        await expect(view.getByTestId('save-button')).toBeDisabled();

        await page.unroute('**/members/count');
        await error.getByRole('button', { name: 'Opnieuw proberen' }).click();
        await expect(page.getByTestId('save-view')).toContainText('3 geselecteerde leden');
        await expect(view.getByTestId('save-button')).toBeEnabled();
    });
});
