// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import type { User } from '@stamhoofd/models';
import { BalanceItemFactory, CachedBalance, OrganizationFactory, Platform, UserFactory } from '@stamhoofd/models';
import { appToUri, OrganizationTag, Permissions, ReceivableBalanceType, ResourcePermissions, STPackageBundle, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { Country } from '@stamhoofd/types/Country';
import { Language } from '@stamhoofd/types/Language';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { TableHelper, WorkerData } from '../helpers/index.js';

async function loginAs({ page, user }: { page: Page; user: User }) {
    const token = await SessionService.createSession(user);
    const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));

    await page.addInitScript(({ key, tokenString }) => {
        window.localStorage.setItem(key, tokenString);
    }, { key: `token-${user.organizationId ?? 'platform'}`, tokenString });
}

const debtorTag = OrganizationTag.create({ name: 'Regio van de schuldenaar' });
const otherTag = OrganizationTag.create({ name: 'Andere regio' });

/** An organization with an outstanding balance of another organization */
async function createOrganizations() {
    const suffix = Math.random().toString(36).slice(2);
    const seller = await new OrganizationFactory({ name: `Koepel ${suffix}`, packages: [STPackageBundle.Members] }).create();
    seller.privateMeta.featureFlags.push('organization-receivable-balances');
    // A different country than the default, so a change of the locale of the app is visible in the url
    seller.address.country = Country.Netherlands;
    await seller.save();
    await STPackageService.updateOrganizationPackages(seller.id);

    const debtor = await new OrganizationFactory({ name: `Zwaluwen ${suffix}`, tags: [debtorTag.id] }).create();
    await new BalanceItemFactory({ organizationId: seller.id, payingOrganizationId: debtor.id, amount: 1, unitPrice: 80_0000 }).create();
    await CachedBalance.updateForObjects(seller.id, [debtor.id], ReceivableBalanceType.organization);
    return { seller, debtor };
}

async function openBalance(page: Page, { seller, debtor }: Awaited<ReturnType<typeof createOrganizations>>) {
    await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${seller.uri}/boekhouding/openstaande-bedragen`);
    await new TableHelper(page).getRow(debtor.name).click();
    const title = page.locator('h1.style-navigation-title', { hasText: debtor.name });
    await expect(title).toBeVisible();
    return title;
}

async function expectOpensDashboard(page: Page, uri: string) {
    await page.getByTestId('view-actions-more').filter({ visible: true }).click();
    const opened = page.context().waitForEvent('page');
    await page.getByTestId('context-menu-item-title').filter({ hasText: $t('%zv') }).click();
    await expect(await opened).toHaveURL(new RegExp(`/${appToUri('dashboard')}/${uri}`));
}

test.describe('Open the organization of a receivable balance @receivable-balance-organization', () => {
    test.beforeAll(async () => {
        TestUtils.setPermanentEnvironment('userMode', 'platform');
        TestUtils.setPermanentEnvironment('locales', { BE: [Language.Dutch], NL: [Language.Dutch] });

        const platform = await Platform.getForEditing();
        platform.config.tags = [debtorTag, otherTag];
        await platform.save();
    });

    test.afterAll(async () => {
        await WorkerData.resetDatabase();
    });

    test('A platform admin can open the dashboard and the view of the administration portal', async ({ page }) => {
        const organizations = await createOrganizations();
        const { seller, debtor } = organizations;
        const user = await new UserFactory({ globalPermissions: Permissions.create({ level: PermissionLevel.Full }) }).create();
        await loginAs({ page, user });

        const title = await openBalance(page, organizations);
        await expectOpensDashboard(page, debtor.uri);

        await expect(page).toHaveURL(/\/nl-NL\//);

        const countRequest = page.waitForRequest(request => request.url().includes('/members/count'));
        await title.click();
        const organizationView = page.locator('.st-view').filter({ has: page.getByRole('heading', { name: $t('%6u'), exact: true }) });
        await expect(organizationView.locator('h1.style-navigation-title', { hasText: debtor.name })).toBeVisible();

        // The view uses the platform, not the organization of the dashboard
        expect(new URL((await countRequest).url()).host).not.toContain(seller.id);

        await organizationView.getByText($t('%K5'), { exact: true }).click();
        const adminsView = page.locator('.st-view').filter({ has: page.getByTestId('add-admin-button') });
        await adminsView.getByTestId('close-button').click();
        await expect(adminsView).toHaveCount(0);

        // The other sessions don't change the locale of the dashboard
        await expect(page).toHaveURL(/\/nl-NL\//);

        await organizationView.getByTestId('close-button').click();
        await expect(organizationView).toHaveCount(0);
        await expect(title).toBeVisible();
    });

    for (const { name, tag, canOpen } of [
        { name: 'A platform admin with access to the tag of the organization can open it', tag: debtorTag, canOpen: true },
        { name: 'A platform admin with access to another tag can not open the organization', tag: otherTag, canOpen: false },
    ]) {
        test(name, async ({ page }) => {
            const organizations = await createOrganizations();
            const user = await new UserFactory({
                globalPermissions: Permissions.create({
                    resources: new Map([
                        [PermissionsResourceType.OrganizationTags, new Map([
                            [tag.id, ResourcePermissions.create({ level: PermissionLevel.Read })],
                        ])],
                    ]),
                }),
            }).create();
            user.permissions!.organizationPermissions.set(organizations.seller.id, Permissions.create({ level: PermissionLevel.Full }));
            await user.save();
            await loginAs({ page, user });

            const title = await openBalance(page, organizations);
            await expect(title.locator('.icon')).toHaveCount(canOpen ? 1 : 0);
            await title.click();
            await expect(page.getByRole('heading', { name: $t('%6u'), exact: true })).toHaveCount(canOpen ? 1 : 0);
        });
    }

    test('An admin of both organizations without platform access can only open the dashboard', async ({ page }) => {
        const organizations = await createOrganizations();
        const { seller, debtor } = organizations;
        const user = await new UserFactory({ organization: seller, permissions: Permissions.create({ level: PermissionLevel.Full }) }).create();
        user.permissions!.organizationPermissions.set(debtor.id, Permissions.create({ level: PermissionLevel.Full }));
        await user.save();
        await loginAs({ page, user });

        const title = await openBalance(page, organizations);
        await expect(title.locator('.icon')).toHaveCount(0);
        await expectOpensDashboard(page, debtor.uri);
    });

    test('An admin of only the seller can not open the organization', async ({ page }) => {
        const organizations = await createOrganizations();
        const user = await new UserFactory({ organization: organizations.seller, permissions: Permissions.create({ level: PermissionLevel.Full }) }).create();
        await loginAs({ page, user });

        const title = await openBalance(page, organizations);
        await expect(title.locator('.icon')).toHaveCount(0);
        await expect(page.getByTestId('view-actions-more').filter({ visible: true })).toHaveCount(0);
    });
});
