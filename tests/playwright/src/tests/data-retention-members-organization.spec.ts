// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import type { Organization, User } from '@stamhoofd/models';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { DataRetentionPlan, DataRetentionPolicy, Group, GroupFactory, Organization as OrganizationModel, OrganizationFactory, OrganizationRegistrationPeriodFactory, Platform, RegistrationPeriod, ROOT_TENANT_ID, UserFactory } from '@stamhoofd/models';
import { appToUri, DataRetentionKey, DataRetentionMemberField, DataRetentionPlanSummary, getDataRetentionMemberFieldKey, getDataRetentionPeriod, getDataRetentionRecordCategoryKey, GroupCategory, GroupCategorySettings, GroupType, Permissions, RecordCategory, STPackageBundle, Token as TokenStruct, TranslatedString, Version } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { TestUtils } from '@stamhoofd/test-utils';
import { WorkerData } from '../helpers/index.js';

const PASSWORD = 'testAbc123456';
const nationalRegisterNumberKey = getDataRetentionMemberFieldKey(DataRetentionMemberField.NationalRegisterNumber);

async function loginAs({ page, user, fresh }: { page: Page; user: User; fresh: boolean }) {
    const token = await SessionService.createSession(user, { authenticatedAt: fresh ? new Date() : null });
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

async function createOrganizationWithAdmin() {
    // In userMode organization, both the platform and the organization have to turn it on
    const platform = await Platform.getForEditing();
    platform.config.featureFlags = [...platform.config.featureFlags.filter(f => f !== 'data-retention'), 'data-retention'];
    await platform.save();

    const created = await new OrganizationFactory({ packages: [STPackageBundle.Members] }).create();
    await STPackageService.updateOrganizationPackages(created.id);
    const organization = (await OrganizationModel.getByID(created.id))!;
    organization.privateMeta.featureFlags = ['data-retention'];
    await organization.save();

    const admin = await new UserFactory({
        organization,
        email: `data-retention-${Math.random().toString(36).slice(2)}@example.com`,
        password: PASSWORD,
        permissions: Permissions.create({ level: PermissionLevel.Full }),
    }).create();
    return { organization, admin };
}

async function openMembers(page: Page, organization: Organization) {
    await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}`);
    await selectTab(page, 'settings');
    await page.getByTestId('open-privacy-and-data').click();
    await page.getByTestId('open-data-retention-settings').click();
    await activePopup(page).getByTestId('data-retention-members').click();
    await expect(page.getByTestId('data-retention-members-view')).toBeVisible();
}

async function eraseNationalRegisterNumberAfter(page: Page, years: string) {
    const row = page.getByTestId('data-retention-row-' + nationalRegisterNumberKey);
    await row.click();
    // A checked row shows the term after the last registration first, then the term after last checked
    const input = row.getByRole('textbox').first();
    await input.fill(years);
    await input.blur();
}

async function createRecordedPlan(organization: Organization, { executing }: { executing: boolean }) {
    const period = getDataRetentionPeriod(new Date());
    const plan = new DataRetentionPlan();
    plan.tenantId = ROOT_TENANT_ID;
    plan.organizationId = organization.id;
    if (executing) {
        plan.periodStart = getDataRetentionPeriod(new Date(period.start.getTime() - 1)).start;
        plan.executeAt = period.start;
    }
    else {
        plan.periodStart = period.start;
        plan.executeAt = period.end;
    }
    plan.recordedAt = new Date();
    await plan.save();
    return plan;
}

async function openPlan(page: Page, organization: Organization) {
    await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}`);
    await selectTab(page, 'settings');
    await page.getByTestId('open-privacy-and-data').click();
    await page.getByTestId('open-data-retention-settings').click();
    await activePopup(page).getByTestId('data-retention-open-plan').click();
    await expect(activePopup(page).getByTestId('data-retention-plan-view')).toBeVisible();
}

async function getStored(organization: Organization, key: string) {
    return await DataRetentionPolicy.select()
        .where('organizationId', organization.id)
        .where('key', key)
        .first(false);
}

test.describe('Data retention of members @data-retention', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
        TestUtils.setPermanentEnvironment('singleOrganization', undefined);
    });

    test.afterAll(async () => {
        await WorkerData.resetDatabase();
    });

    test('a field can be erased sooner than anonymizing', async ({ page }) => {
        const { organization, admin } = await createOrganizationWithAdmin();
        await loginAs({ page, user: admin, fresh: true });
        await openMembers(page, organization);

        await eraseNationalRegisterNumberAfter(page, '2');
        await page.getByTestId('data-retention-members-view').getByRole('button', { name: 'Opslaan' }).click();
        await expect(page.getByTestId('data-retention-members-view')).toBeHidden();

        await expect(activePopup(page).getByTestId('data-retention-members')).toContainText('1 gegeven sneller');
        expect((await getStored(organization, nationalRegisterNumberKey))?.months).toBe(24);
        // Unchanged terms are not stored, so they keep following the default
        expect(await getStored(organization, DataRetentionKey.Members)).toBeNull();
    });

    test('a field can also be erased after it was last checked', async ({ page }) => {
        const { organization, admin } = await createOrganizationWithAdmin();
        await loginAs({ page, user: admin, fresh: true });
        await openMembers(page, organization);

        await eraseNationalRegisterNumberAfter(page, '2');
        const reviewed = page.getByTestId('data-retention-reviewed-' + nationalRegisterNumberKey).getByRole('textbox');
        await expect(reviewed).toHaveValue('');
        await reviewed.fill('1');
        await reviewed.blur();
        await page.getByTestId('data-retention-members-view').getByRole('button', { name: 'Opslaan' }).click();
        await expect(page.getByTestId('data-retention-members-view')).toBeHidden();

        const stored = await getStored(organization, nationalRegisterNumberKey);
        expect(stored?.months).toBe(24);
        expect(stored?.reviewedMonths).toBe(12);
    });

    test('erasing a field sooner than 2 years warns about documents', async ({ page }) => {
        const { organization, admin } = await createOrganizationWithAdmin();
        await loginAs({ page, user: admin, fresh: true });
        await openMembers(page, organization);

        const warning = page.getByTestId('data-retention-documents-warning');
        await eraseNationalRegisterNumberAfter(page, '2');
        await expect(warning).toBeHidden();

        const input = page.getByTestId('data-retention-row-' + nationalRegisterNumberKey).getByRole('textbox').first();
        await input.fill('1');
        await input.blur();
        await expect(warning).toBeVisible();
    });

    test('anonymizing sooner than 2 years warns about documents', async ({ page }) => {
        const { organization, admin } = await createOrganizationWithAdmin();
        await loginAs({ page, user: admin, fresh: true });
        await openMembers(page, organization);

        const warning = page.getByTestId('data-retention-documents-warning');
        const input = page.getByTestId('data-retention-anonymize').getByRole('textbox');
        await input.fill('2');
        await input.blur();
        await expect(warning).toBeHidden();

        await input.fill('1');
        await input.blur();
        await expect(warning).toBeVisible();
    });

    test('the term of payments is only shown once payments are erased', async ({ page }) => {
        const { organization, admin } = await createOrganizationWithAdmin();
        await loginAs({ page, user: admin, fresh: true });
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}`);
        await selectTab(page, 'settings');
        await page.getByTestId('open-privacy-and-data').click();
        await page.getByTestId('open-data-retention-settings').click();
        await expect(activePopup(page).getByTestId('data-retention-members')).toBeVisible();
        await expect(activePopup(page).getByTestId('data-retention-payments')).toBeHidden();

        const platform = await Platform.getForEditing();
        platform.config.featureFlags = [...platform.config.featureFlags, 'data-retention-payments'];
        await platform.save();
        try {
            await page.reload();
            await expect(activePopup(page).getByTestId('data-retention-payments')).toBeVisible();
        } finally {
            platform.config.featureFlags = platform.config.featureFlags.filter(f => f !== 'data-retention-payments');
            await platform.save();
        }
    });

    test('the plan opens in its own popup, like the terms', async ({ page }) => {
        const { organization, admin } = await createOrganizationWithAdmin();
        await loginAs({ page, user: admin, fresh: true });
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}`);
        await selectTab(page, 'settings');
        await page.getByTestId('open-privacy-and-data').click();
        await page.getByTestId('open-data-retention-settings').click();

        await activePopup(page).getByTestId('data-retention-open-plan').click();
        await expect(activePopup(page).getByTestId('data-retention-plan-view')).toBeVisible();
        await expect(page.locator('div.popup')).toHaveCount(2);

        await activePopup(page).getByTestId('close-button').click();
        await expect(page.getByTestId('data-retention-plan-view')).toBeHidden();
        await expect(activePopup(page).getByTestId('data-retention-open-plan')).toBeVisible();
    });

    test('a plan that is being executed shows why it cannot be recalculated', async ({ page }) => {
        const { organization, admin } = await createOrganizationWithAdmin();
        await createRecordedPlan(organization, { executing: true });
        await loginAs({ page, user: admin, fresh: true });
        await openPlan(page, organization);

        const view = activePopup(page).getByTestId('data-retention-plan-view');
        await view.getByTestId('data-retention-recalculate').click();
        await expect(view).toContainText('Dit plan wordt nu uitgevoerd en kan niet meer herberekend worden.');
    });

    test('an error while checking the recalculation is shown, and goes away when checking works again', async ({ page }) => {
        const { organization, admin } = await createOrganizationWithAdmin();
        const plan = await createRecordedPlan(organization, { executing: false });
        await loginAs({ page, user: admin, fresh: true });

        // The first plan says it is recalculating, so the view checks the status
        let overridden = false;
        await page.route(/\/data-retention\/plan(\?.*)?$/, async (route) => {
            if (overridden || route.request().method() !== 'GET') {
                await route.continue();
                return;
            }
            overridden = true;
            const summary = DataRetentionPlanSummary.create({ executeAt: plan.executeAt, recordedAt: plan.recordedAt, recalculating: true });
            await route.fulfill({ json: summary.encode({ version: Version }) });
        });
        await page.route('**/data-retention/plan/status**', route => route.fulfill({
            status: 400,
            json: { errors: [{ id: 'status-failed', code: 'status_failed', message: 'Status failed', human: 'Het controleren van de herberekening mislukte.' }] },
        }));

        await openPlan(page, organization);
        const view = activePopup(page).getByTestId('data-retention-plan-view');
        await expect(view).toContainText('Het controleren van de herberekening mislukte.', { timeout: 15_000 });

        await page.unroute('**/data-retention/plan/status**');
        await expect(view).not.toContainText('Het controleren van de herberekening mislukte.', { timeout: 15_000 });
        await expect(view.getByTestId('data-retention-recalculate')).toBeEnabled();
    });

    test('a field cannot be kept longer than anonymizing', async ({ page }) => {
        const { organization, admin } = await createOrganizationWithAdmin();
        await loginAs({ page, user: admin, fresh: true });
        await openMembers(page, organization);

        await eraseNationalRegisterNumberAfter(page, '6');
        await page.getByTestId('data-retention-members-view').getByRole('button', { name: 'Opslaan' }).click();

        await expect(page.getByTestId('data-retention-row-' + nationalRegisterNumberKey)).toContainText('Kies een termijn van maximaal 5 jaar');
        expect(await getStored(organization, nationalRegisterNumberKey)).toBeNull();
    });

    test('a session that is not fresh confirms the password before saving', async ({ page }) => {
        const { organization, admin } = await createOrganizationWithAdmin();
        await loginAs({ page, user: admin, fresh: false });
        await openMembers(page, organization);

        await eraseNationalRegisterNumberAfter(page, '2');
        await page.getByTestId('data-retention-members-view').getByRole('button', { name: 'Opslaan' }).click();

        const reauthView = page.getByTestId('reauthenticate-view');
        await expect(reauthView).toBeVisible({ timeout: 20_000 });
        await reauthView.getByTestId('reauth-password').fill(PASSWORD);
        await reauthView.getByTestId('reauth-submit').click();
        await expect(reauthView).toBeHidden({ timeout: 20_000 });

        await expect(page.getByTestId('data-retention-members-view')).toBeHidden();
        expect((await getStored(organization, nationalRegisterNumberKey))?.months).toBe(24);
    });

    test('a record category of a group gets its term when the group is saved', async ({ page, pages }) => {
        const { organization, admin } = await createOrganizationWithAdmin();
        const period = (await RegistrationPeriod.getByID(organization.periodId))!;
        const organizationPeriod = await new OrganizationRegistrationPeriodFactory({ organization, period }).create();
        const group = await new GroupFactory({ organization, period, name: new TranslatedString('Kapoenen') }).create();
        const category = RecordCategory.create({ name: new TranslatedString('Kampvragen') });
        group.settings.recordCategories = [category];
        await group.save();

        // The group must be part of a category to show up in the period groups
        const groupCategory = GroupCategory.create({ settings: GroupCategorySettings.create({ name: 'Takken' }), groupIds: [group.id] });
        organizationPeriod.settings.categories.push(groupCategory);
        organizationPeriod.settings.rootCategory?.categoryIds.push(groupCategory.id);
        await organizationPeriod.save();

        await loginAs({ page, user: admin, fresh: true });
        await pages.groupOverview({ group: (await Group.getByID(group.id))!, organization }).goto();
        await page.getByRole('heading', { name: 'Algemeen' }).click();

        await page.getByText('Kampvragen').click();
        const section = page.getByTestId('record-category-retention');
        await expect(section).toContainText('gegevens van het lid, na 5 jaar');
        await section.getByTestId('record-category-retention-enabled').click();
        const input = section.getByTestId('record-category-retention-months').getByRole('textbox');
        await input.fill('1');
        await input.blur();
        const reviewed = section.getByTestId('record-category-retention-reviewed-months').getByRole('textbox');
        await reviewed.fill('1');
        await reviewed.blur();
        await page.getByTestId('save-view').last().getByTestId('save-button').click();
        await expect(section).toBeHidden();

        // Closing the record category stores nothing yet
        const key = getDataRetentionRecordCategoryKey(category.id);
        expect(await getStored(organization, key)).toBeNull();

        await page.locator('.group-edit-view').getByRole('button', { name: 'Opslaan' }).click();
        await expect(page.locator('.group-edit-view')).toBeHidden();
        const stored = await getStored(organization, key);
        expect(stored?.months).toBe(12);
        expect(stored?.reviewedMonths).toBe(12);
    });

    test('a record category of a waiting list edited within its group gets its term when the group is saved', async ({ page, pages }) => {
        const { organization, admin } = await createOrganizationWithAdmin();
        const period = (await RegistrationPeriod.getByID(organization.periodId))!;
        const organizationPeriod = await new OrganizationRegistrationPeriodFactory({ organization, period }).create();
        const waitingList = await new GroupFactory({ organization, period, type: GroupType.WaitingList, name: new TranslatedString('Wachtlijst Kapoenen') }).create();
        const category = RecordCategory.create({ name: new TranslatedString('Wachtlijstvragen') });
        waitingList.settings.recordCategories = [category];
        await waitingList.save();
        const group = await new GroupFactory({ organization, period, name: new TranslatedString('Kapoenen'), waitingListId: waitingList.id }).create();

        const groupCategory = GroupCategory.create({ settings: GroupCategorySettings.create({ name: 'Takken' }), groupIds: [group.id] });
        organizationPeriod.settings.categories.push(groupCategory);
        organizationPeriod.settings.rootCategory?.categoryIds.push(groupCategory.id);
        await organizationPeriod.save();

        await loginAs({ page, user: admin, fresh: true });
        await pages.groupOverview({ group: (await Group.getByID(group.id))!, organization }).goto();
        await page.getByRole('heading', { name: 'Algemeen' }).click();

        await page.locator('.group-edit-view label', { hasText: 'Wachtlijst Kapoenen' }).locator('button.edit').click();
        const waitingListView = page.locator('.group-edit-view').last();
        await waitingListView.getByText('Wachtlijstvragen').click();
        const section = page.getByTestId('record-category-retention');
        await section.getByTestId('record-category-retention-enabled').click();
        const input = section.getByTestId('record-category-retention-months').getByRole('textbox');
        await input.fill('1');
        await input.blur();
        await page.getByTestId('save-view').last().getByTestId('save-button').click();
        await expect(section).toBeHidden();

        // Saving the waiting list stores nothing yet: it is only saved with its group
        await waitingListView.getByRole('button', { name: 'Opslaan' }).click();
        await expect(page.locator('.group-edit-view')).toHaveCount(1);
        const key = getDataRetentionRecordCategoryKey(category.id);
        expect(await getStored(organization, key)).toBeNull();

        await page.locator('.group-edit-view').getByRole('button', { name: 'Opslaan' }).click();
        await expect(page.locator('.group-edit-view')).toBeHidden();
        expect((await getStored(organization, key))?.months).toBe(12);
    });
});
