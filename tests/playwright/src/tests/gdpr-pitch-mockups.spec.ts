// Throwaway spec that takes screenshots of mockups for the GDPR pitch. Never commit.
import { setup, test } from '../test-fixtures/base.js';
setup();

import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import type { Organization, User } from '@stamhoofd/models';
import { GroupFactory, MemberFactory, OrganizationFactory, RegistrationFactory, OrganizationRegistrationPeriodFactory, Platform, RegistrationPeriod, UserFactory } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { appToUri, DataRetentionCategory, MemberDetails, GroupCategory, GroupCategorySettings, Permissions, RecordCategory, STPackageBundle, RecordSettings, RecordType, Token as TokenStruct, TranslatedString, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import fs from 'fs';
import { WorkerData } from '../helpers/index.js';

const OUTPUT = process.env.MOCKUP_OUTPUT ?? '/private/tmp/claude-501/-Users-bjarne-Projects-stamhoofd/43aeae05-6e01-4ff1-b05f-c6b4d29e8e88/scratchpad/mockups';

test.use({
    viewport: { width: 1280, height: 1000 },
});

async function loginAs(page: Page, user: User) {
    const token = await SessionService.createSession(user, { authenticatedAt: new Date() });
    const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));
    const organizationId = user.organizationId;
    await page.addInitScript(({ organizationId, tokenString }) => {
        window.localStorage.setItem('token-' + organizationId, tokenString);
    }, { organizationId, tokenString });
}

async function selectTab(page: Page, tabId: string) {
    await expect(page.locator('[data-testid="tab-button"]:visible').first()).toBeVisible();
    const directTab = page.locator(`[data-testid="tab-button"][data-tab-id="${tabId}"]:visible`).first();
    if (await directTab.count() > 0) {
        await directTab.click();
        return;
    }
    await page.locator('[data-testid="tab-button"][data-tab-id="more"]:visible').first().click();
    await page.locator(`[data-testid="tab-dropdown-item"][data-tab-id="${tabId}"]:visible`).first().click();
}

function activePopup(page: Page) {
    return page.locator('div.popup.focused').last();
}

async function createOrganizationWithAdmin(name: string) {
    const platform = await Platform.getForEditing();
    platform.config.featureFlags = [...platform.config.featureFlags.filter(f => f !== 'data-retention'), 'data-retention'];
    await platform.save();

    const organization = await new OrganizationFactory({ name, packages: [STPackageBundle.Members] }).create();
    organization.privateMeta.featureFlags = ['data-retention'];
    await organization.save();
    await STPackageService.updateOrganizationPackages(organization.id);

    const admin = await new UserFactory({
        organization,
        email: `mockup-${Math.random().toString(36).slice(2)}@example.com`,
        password: 'testAbc123456',
        permissions: Permissions.create({ level: PermissionLevel.Full }),
    }).create();
    return { organization, admin };
}

async function screenshotPopup(page: Page, name: string) {
    fs.mkdirSync(OUTPUT, { recursive: true });
    await page.mouse.move(0, 0);
    await page.waitForTimeout(800);
    // Make the screen as tall as the content, and let the popup use the full screen height
    const contentHeight = await activePopup(page).locator('.st-view > main').last().evaluate(el => el.scrollHeight);
    await page.setViewportSize({ width: 1280, height: contentHeight + 260 });
    await page.addStyleTag({ content: `
        div.popup { --popup-padding-top-outside: 20px !important; --popup-padding-bottom-outside: 20px !important; }
    ` });
    await page.waitForTimeout(800);
    await activePopup(page).screenshot({ path: `${OUTPUT}/${name}.png` });
}

test.describe('GDPR pitch mockups @gdpr-mockups', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
        TestUtils.setPermanentEnvironment('singleOrganization', undefined);
    });

    test.afterAll(async () => {
        await WorkerData.resetDatabase();
    });

    async function openOverview(page: Page, name: string) {
        const { organization, admin } = await createOrganizationWithAdmin(name);
        await loginAs(page, admin);
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}`);
        await selectTab(page, 'settings');
        await page.getByTestId('open-privacy-and-data').click();
        await page.getByTestId('open-data-retention-settings').click();
        await expect(activePopup(page).getByRole('heading', { name: 'Termijnen', exact: true })).toBeVisible();
    }

    test('overzicht, plan en detail', async ({ page }) => {
        test.setTimeout(120_000);
        const { organization, admin } = await createOrganizationWithAdmin('Scouts Overzicht');
        const period = await RegistrationPeriod.getByID(organization.periodId);
        if (!period) {
            throw new Error('Missing period');
        }
        await new OrganizationRegistrationPeriodFactory({ organization, period }).create();
        const group = await new GroupFactory({ organization, period, name: new TranslatedString('Kapoenen') }).create();
        const names = ['Emma Peeters', 'Lars Janssens', 'Noor Maes', 'Wout De Smet', 'Lotte Claes', 'Arne Willems', 'Fien Goossens', 'Jules Wouters'];
        for (const [i, name] of names.entries()) {
            const [firstName, ...rest] = name.split(' ');
            const member = await new MemberFactory({
                organization,
                details: MemberDetails.create({ firstName, lastName: rest.join(' '), birthDay: new Date(2012 + (i % 4), i % 12, 10 + i) }),
            }).create();
            await new RegistrationFactory({ member, group }).create();
        }
        await loginAs(page, admin);
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}`);
        await selectTab(page, 'settings');
        await page.getByTestId('open-privacy-and-data').click();
        await page.getByTestId('open-data-retention-settings').click();
        await expect(activePopup(page).getByRole('heading', { name: 'Termijnen', exact: true })).toBeVisible();
        await screenshotPopup(page, 'overzicht');
        await page.setViewportSize({ width: 1280, height: 1000 });
        await activePopup(page).getByTestId('mock-open-plan').click();
        await expect(activePopup(page).getByRole('heading', { name: 'Binnenkort gewist', exact: true })).toBeVisible();
        await screenshotPopup(page, 'plan');
        await page.setViewportSize({ width: 1280, height: 1000 });
        await activePopup(page).getByTestId('mock-plan-nrn').click();
        await expect(activePopup(page).getByText('Emma Peeters').first()).toBeVisible();
        await page.waitForTimeout(1000);
        await page.mouse.move(0, 0);
        fs.mkdirSync(OUTPUT, { recursive: true });
        await activePopup(page).screenshot({ path: `${OUTPUT}/plan-detail.png` });
    });

    for (const [id, name] of [['members', 'leden'], ['registrations', 'inschrijvingen'], ['orders', 'bestellingen'], ['payments', 'betalingen'], ['documents', 'documenten'], ['audit-logs', 'logboek']] as const) {
        test(name, async ({ page }) => {
            test.setTimeout(120_000);
            await openOverview(page, 'Scouts ' + name);
            await activePopup(page).getByTestId('mock-open-' + id).click();
            await expect(activePopup(page).locator('h1').first()).toBeVisible();
            await screenshotPopup(page, name);
            if (id === 'payments') {
                const input = activePopup(page).locator('.float-input input').first();
                await input.fill('7');
                await input.blur();
                await screenshotPopup(page, 'betalingen-waarschuwing');
            }
            if (id === 'members') {
                await activePopup(page).locator('.float-input .button.icon.arrow-down-small').first().click();
                await page.waitForTimeout(500);
                fs.mkdirSync(OUTPUT, { recursive: true });
                await page.screenshot({ path: `${OUTPUT}/leden-eenheid.png`, clip: { x: 240, y: 0, width: 800, height: 450 } });
            }
        });
    }

    test('inschrijvingen koepel', async ({ page }) => {
        test.setTimeout(120_000);
        await openOverview(page, 'Scouts Koepel');
        await activePopup(page).getByTestId('mock-open-registrations-platform').dispatchEvent('click');
        await expect(activePopup(page).getByRole('heading', { name: 'Per soort activiteit' })).toBeVisible();
        await screenshotPopup(page, 'inschrijvingen-koepel');
    });

    test('vragenlijst groep', async ({ page }) => {
        test.setTimeout(120_000);
        const { organization, admin } = await createOrganizationWithAdmin('KSA Sint-Pieter');

        const period = await RegistrationPeriod.getByID(organization.periodId);
        if (!period) {
            throw new Error('Missing period');
        }
        const organizationPeriod = await new OrganizationRegistrationPeriodFactory({ organization, period }).create();
        const group = await new GroupFactory({ organization, period, name: new TranslatedString('Kamp 2027') }).create();
        group.settings.recordCategories = [
            RecordCategory.create({
                name: TranslatedString.create('Medische info kamp'),
                records: [
                    RecordSettings.create({ name: TranslatedString.create('Allergieën'), type: RecordType.Textarea }),
                    RecordSettings.create({ name: TranslatedString.create('Medicatie'), type: RecordType.Textarea }),
                    RecordSettings.create({ name: TranslatedString.create('Dieet'), type: RecordType.Text }),
                ],
            }),
        ];
        await group.save();

        const category = GroupCategory.create({
            settings: GroupCategorySettings.create({ name: 'Activiteiten' }),
            groupIds: [group.id],
        });
        organizationPeriod.settings.categories.push(category);
        organizationPeriod.settings.rootCategory?.categoryIds.push(category.id);
        await organizationPeriod.save();

        await loginAs(page, admin);
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}`);
        await page.locator(`[id="${group.id}"]`).first().click();
        await page.getByText('Algemeen', { exact: true }).first().click();
        await activePopup(page).getByText('Medische info kamp').first().click();
        await expect(activePopup(page).getByText('Bewaartermijn')).toBeVisible();
        await screenshotPopup(page, 'vragenlijst-groep');
        await activePopup(page).getByText('Sneller wissen dan de termijn van leden').click();
        await screenshotPopup(page, 'vragenlijst-groep-aangevinkt');
    });
});
