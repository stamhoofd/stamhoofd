// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { devices, expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import type { User } from '@stamhoofd/models';
import { GroupFactory, MemberFactory, MemberResponsibilityRecordFactory, OrganizationFactory, OrganizationRegistrationPeriodFactory, Platform, PlatformResponsibilityFactory, RegistrationFactory, RegistrationPeriod, UserFactory } from '@stamhoofd/models';
import { appToUri, GroupCategory, GroupCategorySettings, judicialRecordFeatureFlag, Permissions, STPackageBundle, Token as TokenStruct, TranslatedString, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { WorkerData } from '../helpers/index.js';

const judicialRecord = 'Uittreksel uit het strafregister';

async function loginAs(page: Page, user: User) {
    const token = await SessionService.createSession(user);
    const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));

    // Reload permissions and flags from the API, keeping the user's table preferences.
    await page.addInitScript(({ scope, tokenString }) => {
        window.localStorage.removeItem('platform');
        window.localStorage.removeItem('user-' + scope);
        window.localStorage.setItem('token-' + scope, tokenString);
    }, { scope: user.organizationId ?? 'platform', tokenString });
}

async function seedMember() {
    const organization = await new OrganizationFactory({ packages: [STPackageBundle.Members] }).create();
    await STPackageService.updateOrganizationPackages(organization.id);
    const period = await RegistrationPeriod.getByID(organization.periodId);
    if (!period) {
        throw new Error('Missing registration period');
    }

    // The members menu offers the overview of the current period from two groups onwards.
    const organizationPeriod = await new OrganizationRegistrationPeriodFactory({ organization, period }).create();
    const group = await new GroupFactory({ organization, period, name: new TranslatedString('Leiding'), price: 0 }).create();
    const other = await new GroupFactory({ organization, period, name: new TranslatedString('Welpen') }).create();
    const category = GroupCategory.create({
        settings: GroupCategorySettings.create({ name: 'Takken' }),
        groupIds: [group.id, other.id],
    });
    organizationPeriod.settings.categories.push(category);
    organizationPeriod.settings.rootCategory?.categoryIds.push(category.id);
    await organizationPeriod.save();

    const responsibility = await new PlatformResponsibilityFactory({ name: 'Takleiding', judicialRecordMinimumAge: 18 }).create();
    const member = await new MemberFactory({
        organization, firstName: 'Nora', lastName: 'Peeters', birthDay: { year: 1992, month: 3, day: 10 },
    }).create();
    await new RegistrationFactory({ member, group }).create();
    await new MemberResponsibilityRecordFactory({
        member, responsibility, organizationId: organization.id, startDate: new Date(2024, 0, 1),
    }).create();

    const user = await new UserFactory({ organization, permissions: Permissions.create({ level: PermissionLevel.Full }) }).create();
    return { organization, user };
}

function field(page: Page, name: string) {
    return page.getByRole('listbox').getByRole('option', { name, exact: true });
}

async function openDisplay(page: Page, mobile: boolean) {
    const button = page.getByRole('button', { name: 'Weergave', exact: true });
    if (mobile) {
        await button.tap();
    } else {
        await button.click();
    }
    const display = page.getByRole('dialog', { name: 'Weergave' });
    await expect(display).toBeVisible();
    await expect(display.getByRole('radio', { name: 'Kolommen' })).toHaveCount(mobile ? 0 : 1);
    await expect(field(page, 'Naam')).toHaveCount(0);
}

async function closeDisplay(page: Page, mobile: boolean) {
    if (mobile) {
        await page.touchscreen.tap(10, 10);
    } else {
        await page.keyboard.press('Escape');
    }
    await expect(page.getByRole('dialog', { name: 'Weergave' })).toHaveCount(0);
}

async function enableList(page: Page, name: string) {
    await expect(page.getByTestId('table-row').filter({ hasText: name })).toBeVisible();
    await expect(page.getByTestId('table-head')).toHaveCount(1);
    await expect(page.getByTestId('table-list')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Weergave', exact: true })).toHaveCount(0);

    const platform = await Platform.getForEditing();
    platform.config.featureFlags.push('table-list-view');
    await platform.save();
    await page.reload({ waitUntil: 'domcontentloaded' });

    const row = page.getByTestId('table-list').getByTestId('table-row').filter({ hasText: name });
    await expect(row).toBeVisible();
    await expect(row.getByRole('button', { name: 'Open ' + name, exact: true })).toBeVisible();
    await expect(page.getByTestId('table-head')).toBeHidden();
    return row;
}

for (const mobile of [false, true]) {
    test.describe(`Table list rows on ${mobile ? 'mobile' : 'desktop'} @member-organization-list-rows`, () => {
        if (mobile) {
            const { viewport, userAgent, isMobile, hasTouch } = devices['iPhone 13'];
            test.use({ viewport, userAgent, isMobile, hasTouch });
        }

        test.beforeAll(() => {
            TestUtils.setPermanentEnvironment('userMode', 'organization');
        });

        test.beforeEach(async () => {
            const platform = await Platform.getForEditing();
            platform.config.featureFlags = [...platform.config.featureFlags.filter(flag => flag !== 'table-list-view' && flag !== judicialRecordFeatureFlag), judicialRecordFeatureFlag];
            await platform.save();
        });

        test.afterEach(async () => {
            const platform = await Platform.getForEditing();
            platform.config.featureFlags = platform.config.featureFlags.filter(flag => flag !== 'table-list-view' && flag !== judicialRecordFeatureFlag);
            await platform.save();
            await WorkerData.resetDatabase();
        });

        if (mobile) {
            test('drags the display menu without losing the selected member fields', async ({ page }) => {
                test.slow();
                const { organization, user } = await seedMember();
                await loginAs(page, user);
                await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}/leden/allemaal`);
                const row = await enableList(page, 'Nora Peeters');
                await openDisplay(page, mobile);
                const display = page.getByRole('dialog', { name: 'Weergave' });
                const handle = display.getByTestId('sheet-handle');
                await expect(handle).toBeVisible();
                const bar = (await handle.boundingBox())!;
                const x = bar.x + bar.width / 2;
                const y = bar.y + bar.height / 2;
                const top = () => handle.evaluate(element => element.getBoundingClientRect().top);

                await page.mouse.move(x, y);
                await page.mouse.down();
                await page.mouse.move(x, y + 40);
                await expect.poll(top).toBeCloseTo(bar.y + 40);
                await page.mouse.move(x, y + 10);
                await page.mouse.up();
                await expect.poll(top).toBeCloseTo(bar.y);

                await field(page, 'Geboortedatum').tap();
                await page.mouse.move(x, y);
                await page.mouse.down();
                await page.mouse.move(x, y + 350, { steps: 5 });
                await page.mouse.up();
                await expect(display).toHaveCount(0);
                await expect(page.getByRole('button', { name: 'Weergave', exact: true })).toBeFocused();
                await expect(row).toContainText('Geboortedatum: 10/03/1992');
            });
        }

        for (const table of ['members', 'registrations']) {
            test(`restores only permitted fields in the ${table} list after losing access`, async ({ page }) => {
                test.slow();
                const { organization, user } = await seedMember();
                await loginAs(page, user);
                const path = table === 'members' ? 'allemaal' : 'leiding/inschrijvingen';
                await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}/leden/${path}`);
                const row = await enableList(page, 'Nora Peeters');
                await openDisplay(page, mobile);
                const financial = table === 'members' ? 'Openstaand bedrag' : 'Prijs';
                for (const name of ['Geboortedatum', financial, judicialRecord]) {
                    const option = field(page, name);
                    await expect(option).toHaveAttribute('aria-checked', 'false');
                    await option.click();
                    await expect(option).toHaveAttribute('aria-checked', 'true');
                }
                await closeDisplay(page, mobile);
                await expect(row).toContainText('Geboortedatum: 10/03/1992');
                await expect(row).toContainText(table === 'members' ? 'Openstaand bedrag:' : 'Prijs: Gratis');
                await expect(row).toContainText(judicialRecord + ': Ontbreekt');

                user.permissions!.organizationPermissions.set(organization.id, Permissions.create({ level: PermissionLevel.Read }));
                await user.save();
                await page.reload({ waitUntil: 'domcontentloaded' });
                await expect(row).toContainText('Geboortedatum: 10/03/1992');
                await expect(row).not.toContainText(financial + ':');
                await expect(row).not.toContainText(judicialRecord);
                await openDisplay(page, mobile);
                await expect(field(page, 'Geboortedatum')).toHaveAttribute('aria-checked', 'true');
                await expect(field(page, financial)).toHaveCount(0);
                await expect(field(page, judicialRecord)).toHaveCount(0);
            });
        }

        test('keeps the organization avatar and name when hiding its city', async ({ page }) => {
            test.slow();
            const organization = await new OrganizationFactory({ name: 'Scouts Rode Vos', uri: 'rode-vos', city: 'Gent' }).create();
            const admin = await new UserFactory({ isStamhoofd: true, globalPermissions: Permissions.create({ level: PermissionLevel.Full }) }).create();
            await loginAs(page, admin);
            await page.goto(`${WorkerData.urls.dashboard}/${appToUri('admin')}/verenigingen/allemaal`);
            const row = await enableList(page, organization.name);
            const initials = row.locator('[data-initials="SRV"]');
            await expect(initials).toBeVisible();
            await expect(row).toContainText('Gent');
            await openDisplay(page, mobile);
            await field(page, 'Gemeente').click();
            await expect(field(page, 'Gemeente')).toHaveAttribute('aria-checked', 'false');
            await closeDisplay(page, mobile);
            await expect(row).not.toContainText('Gent');
            await page.reload({ waitUntil: 'domcontentloaded' });
            await expect(initials).toBeVisible();
            await expect(row).toContainText(organization.uri);
            await expect(row).not.toContainText('Gent');
        });
    });
}
