// test should always be imported first
import { test, setup } from '../test-fixtures/base.js';
setup();

// other imports
import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import type { Member, Organization, User } from '@stamhoofd/models';
import { GroupFactory, MemberFactory, OrganizationFactory, OrganizationRegistrationPeriodFactory, RegistrationFactory, RegistrationPeriod, UserFactory } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { Address, appToUri, MemberDetails, Permissions, STPackageBundle, Token as TokenStruct, TranslatedString, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { Country } from '@stamhoofd/types/Country';
import { WorkerData } from '../helpers/index.js';

test.describe('The filters of a table are kept in the URL @filter-url', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    async function seed(): Promise<{ organization: Organization; user: User; members: Member[] }> {
        const runId = `${WorkerData.id}-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
        const organization = await new OrganizationFactory({
            name: `Filter URL ${runId}`,
            uri: `filter-url-${runId}`,
            packages: [STPackageBundle.Members],
        }).create();
        await STPackageService.updateOrganizationPackages(organization.id);

        const members = [
            { firstName: 'Jan', lastName: 'Peeters', city: 'Gent' },
            { firstName: 'Piet', lastName: 'Peeters', city: 'Gent' },
            { firstName: 'An', lastName: 'Peeters', city: 'Antwerpen' },
            { firstName: 'Jan', lastName: 'Janssens', city: 'Gent' },
        ];
        const created: Member[] = [];
        for (const { firstName, lastName, city } of members) {
            created.push(await new MemberFactory({
                organization,
                details: MemberDetails.create({
                    firstName,
                    lastName,
                    email: `${firstName}@${lastName}.test`.toLowerCase(),
                    address: Address.create({ street: 'Kerkstraat', number: '1', postalCode: '9000', city, country: Country.Belgium }),
                }),
                generateData: false,
            }).create());
        }

        const user = await new UserFactory({
            firstName: 'Filter',
            lastName: 'Admin',
            email: `filter-url-${runId}@test.be`,
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        return { organization, user, members: created };
    }

    async function signIn(page: Page, { organization, user }: { organization: Organization; user: User }) {
        const token = await SessionService.createSession(user);
        const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));
        await page.context().addInitScript(({ organizationId, tokenString }) => {
            window.localStorage.setItem('token-' + organizationId, tokenString);
        }, { organizationId: organization.id, tokenString });
    }

    async function openAllMembers(page: Page, organization: Organization) {
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}`);
        const membersMenu = page.getByTestId('members-menu');
        await membersMenu.locator('button.menu-button', { hasText: 'Meer' }).click();
        await page.getByTestId('context-menu-item-title').filter({ hasText: 'Alle leden (alle werkjaren)' }).click();
    }

    async function addTextFilter(page: Page, opener: Locator, name: string, text: string) {
        await opener.click();
        const sheet = page.locator('.positionable-sheet');
        await sheet.getByRole('option', { name, exact: true }).click();
        await sheet.getByTestId('menu-field').fill(text);
        await sheet.getByRole('button', { name: 'Toepassen' }).click();
        await expect(sheet).toHaveCount(0);
    }

    async function expectFilteredTable(page: Page) {
        const pills = page.getByTestId('filter-pill');
        await expect(pills).toHaveCount(2);
        await expect(pills.nth(0)).toHaveText(/Gemeente\s*bevat\s*Gent/);
        await expect(pills.nth(1)).toHaveText(/E-mailadres lid\s*bevat\s*jan@peeters\.test/);
        await expect(page.locator('.title-suffix')).toHaveText('1 van 4');
        const rows = page.getByTestId('table').locator('[data-testid="table-row"]:visible');
        await expect(rows).toHaveCount(1);
        await expect(rows.filter({ hasText: 'Jan Peeters' })).toHaveCount(1);
    }

    test('restores the filters after a reload and in a new page with the same link', async ({ page }) => {
        test.setTimeout(120_000);
        await page.setViewportSize({ width: 1280, height: 900 });
        const seeded = await seed();
        await signIn(page, seeded);
        await openAllMembers(page, seeded.organization);
        await expect(page.locator('.title-suffix')).toHaveText('4');

        await addTextFilter(page, page.locator('.input-with-buttons').getByRole('button', { name: 'Filter' }), 'Gemeente', 'Gent');
        await addTextFilter(page, page.getByRole('button', { name: 'Filter toevoegen' }), 'E-mailadres lid', 'jan@peeters.test');
        await expectFilteredTable(page);

        // Readable Rison in the URL (browsers write ' as %27)
        await expect(page).toHaveURL(/\?filter=\(\$and:!\(.*\$contains:Gent.*\$contains:(%27|')jan@peeters\.test(%27|')/);
        const url = page.url();

        await page.reload();
        await expectFilteredTable(page);
        expect(page.url()).toBe(url);

        const sharedPage = await page.context().newPage();
        await sharedPage.setViewportSize({ width: 1280, height: 900 });
        await sharedPage.goto(url);
        await expectFilteredTable(sharedPage);
        expect(sharedPage.url()).toBe(url);

        // Opening a member and going back keeps the filters
        await sharedPage.getByTestId('table').locator('[data-testid="table-row"]:visible').filter({ hasText: 'Jan Peeters' }).click();
        await expect(sharedPage).not.toHaveURL(url);
        await sharedPage.goBack();
        await expect(sharedPage).toHaveURL(url);
        await expectFilteredTable(sharedPage);

        // Removing the filters removes them from the URL, which is replaced instead of adding a history entry
        const historyLength = await page.evaluate(() => history.length);
        await page.getByRole('button', { name: 'Wissen' }).click();
        await expect(page.getByTestId('filter-pill')).toHaveCount(0);
        await expect(page).toHaveURL(url.split('?')[0]);
        expect(await page.evaluate(() => history.length)).toBe(historyLength);
        await page.reload();
        await expect(page.locator('.title-suffix')).toHaveText('4');
        await expect(page.getByTestId('filter-pill')).toHaveCount(0);
    });

    test('keeps a filter that is ticked in the sheet after a reload while the sheet is still open', async ({ page }) => {
        test.setTimeout(120_000);
        await page.setViewportSize({ width: 1280, height: 900 });
        const seeded = await seed();
        const period = await RegistrationPeriod.getByID(seeded.organization.periodId);
        if (!period) {
            throw new Error('Missing registration period for organization');
        }
        await new OrganizationRegistrationPeriodFactory({ organization: seeded.organization, period }).create();
        const juniors = await new GroupFactory({ organization: seeded.organization, period, name: new TranslatedString('Juniors') }).create();
        await new RegistrationFactory({ member: seeded.members[0], group: juniors }).create();

        await signIn(page, seeded);
        await openAllMembers(page, seeded.organization);
        await expect(page.locator('.title-suffix')).toHaveText('4');

        await page.locator('.input-with-buttons').getByRole('button', { name: 'Filter' }).click();
        const sheet = page.locator('.positionable-sheet');
        await sheet.getByRole('option', { name: 'Leeftijdsgroep', exact: true }).click();
        await sheet.getByRole('option', { name: /Juniors/ }).click();
        await expect(page.locator('.title-suffix')).toHaveText('1 van 4');
        // The URL follows the filter while the sheet is open
        await expect(page).toHaveURL(/[?&]filter=/);
        await expect(sheet).toBeVisible();

        await page.reload();
        await expect(page.locator('.title-suffix')).toHaveText('1 van 4');
        await expect(page.getByTestId('filter-pill')).toHaveText([/Leeftijdsgroep\s*is\s*Juniors/]);
    });

    test('keeps a filter that is too long for the URL after a reload', async ({ page }) => {
        test.setTimeout(120_000);
        await page.setViewportSize({ width: 1280, height: 900 });
        const seeded = await seed();
        await signIn(page, seeded);
        await openAllMembers(page, seeded.organization);
        await expect(page.locator('.title-suffix')).toHaveText('4');
        const url = page.url();

        const longText = 'Gent'.repeat(600);
        await addTextFilter(page, page.locator('.input-with-buttons').getByRole('button', { name: 'Filter' }), 'Gemeente', longText);
        const pill = page.getByTestId('filter-pill');
        await expect(pill).toHaveCount(1);
        await expect(pill).toContainText('GentGent');
        expect(page.url()).toBe(url);

        await page.reload();
        await expect(pill).toHaveCount(1);
        await expect(pill).toContainText('GentGent');
        expect(page.url()).toBe(url);

        // The empty table also has a "Filter wissen" button
        await page.getByRole('button', { name: 'Wissen', exact: true }).click();
        await expect(pill).toHaveCount(0);
        await page.reload();
        await expect(page.locator('.title-suffix')).toHaveText('4');
        await expect(pill).toHaveCount(0);
    });

    test('ignores a broken filter in the link with a message', async ({ page }) => {
        test.setTimeout(90_000);
        await page.setViewportSize({ width: 1280, height: 900 });
        const seeded = await seed();
        await signIn(page, seeded);
        await openAllMembers(page, seeded.organization);
        await addTextFilter(page, page.locator('.input-with-buttons').getByRole('button', { name: 'Filter' }), 'Gemeente', 'Gent');
        await expect(page).toHaveURL(/\?filter=/);
        const base = page.url().split('?')[0];

        await page.goto(base + '?filter=(city:($contains:Gent)');
        await expect(page.getByText('De filter in de link is ongeldig en werd genegeerd')).toBeVisible();
        await expect(page.locator('.title-suffix')).toHaveText('4');
        await expect(page.getByTestId('filter-pill')).toHaveCount(0);
        await expect(page).toHaveURL(base);
    });
});
