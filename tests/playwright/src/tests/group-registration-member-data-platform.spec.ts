// test should always be imported first
import { setup, test } from '../test-fixtures/platform.js';
setup();

// other imports
import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { Organization } from '@stamhoofd/models';
import {
    EventFactory,
    GroupFactory,
    OrganizationFactory,
    OrganizationRegistrationPeriodFactory,
    RegistrationPeriodFactory,
} from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    EventMeta,
    GroupOption,
    GroupOptionMenu,
    GroupPrice,
    GroupType,
    Permissions,
    PropertyFilter,
    RecordCategory,
    RecordSettings,
    RecordType,
    ReduceablePrice,
    TranslatedString,
} from '@stamhoofd/structures';
import { chooseViewAction } from '../helpers/page/chooseViewAction.js';
import { DashboardTab, TableHelper, TestMembers, TestOrganizations, WorkerData } from '../helpers/index.js';
import type { Pages, YouthOrganization1Context } from '../helpers/index.js';

function daysFromNow(days: number) {
    const date = new Date();
    date.setDate(date.getDate() + days);
    date.setHours(10, 0, 0, 0);
    return date;
}

function memberRow(view: Locator, name: string) {
    return view.locator('.st-list-item:visible').filter({ hasText: name });
}

function lastView(page: Page) {
    return page.getByTestId('save-view').last();
}

test.describe('Group registrations @group-registration-member-data', () => {
    let organizationContext: YouthOrganization1Context;
    let organization: Organization;

    test.beforeEach(async () => {
        organization = await new OrganizationFactory({}).create();
        organizationContext = await TestOrganizations.youthOrganization1(organization);

        // No optional member data, so only the data that is required for the activity is asked
        organization.meta.recordsConfiguration.financialSupport = false;
        organization.meta.recordsConfiguration.uitpasNumber = null;
        await organization.save();

        await WorkerData.configureUser
            .setOrganizationPermissions(
                Permissions.create({
                    level: PermissionLevel.Full,
                }),
                organization,
            )
            .save();
    });

    test.afterEach(async () => {
        await WorkerData.databaseHelper.clearRegistrations();
        await WorkerData.databaseHelper.clearMembers();
    });

    /**
     * An activity of another organization (such as the national organization) that local groups can register their members for.
     */
    async function createNationalActivity(options: { requireEmergencyContacts: boolean }) {
        const runId = `${WorkerData.id}-${Date.now()}`;

        const nationalOrganization = await new OrganizationFactory({
            name: `National organization ${runId}`,
        }).create();
        const nationalPeriod = await new RegistrationPeriodFactory({
            startDate: daysFromNow(-180),
            endDate: daysFromNow(180),
            organization: nationalOrganization,
        }).create();
        nationalOrganization.periodId = nationalPeriod.id;
        await nationalOrganization.save();
        await new OrganizationRegistrationPeriodFactory({
            period: nationalPeriod,
            organization: nationalOrganization,
        }).create();

        const group = await new GroupFactory({
            organization: nationalOrganization,
            period: nationalPeriod,
            type: GroupType.EventRegistration,
            price: 0,
        }).create();
        group.settings.name = TranslatedString.create(`National activity ${runId}`);
        group.settings.allowRegistrationsByOrganization = true;
        group.settings.registrationStartDate = null;
        group.settings.registrationEndDate = daysFromNow(20);
        if (options.requireEmergencyContacts) {
            group.settings.recordsConfiguration.emergencyContacts = new PropertyFilter(null, {});
        }
        await group.save();

        const event = await new EventFactory({
            name: `National activity ${runId}`,
            group,
            startDate: daysFromNow(30),
            endDate: daysFromNow(31),
            meta: EventMeta.create({ visible: true }),
        }).create();

        // Activities require a platform membership by default, the test member has none
        group.settings.requirePlatformMembershipOn = null;
        await group.save();

        return { group, event };
    }

    async function openActivityMemberSearch(page: Page, pages: Pages, eventName: string) {
        expect(await pages.dashboard.openOrganizationDashboard({ organizationUri: organization.uri })).toBe('dashboard');
        await pages.dashboard.openTab(DashboardTab.Events);
        await page.locator('#settings-view .st-list-item:visible h3 span').filter({ hasText: eventName }).click();
        await chooseViewAction(page, 'Handmatig leden inschrijven');
        await page.getByRole('button', { name: 'Zoek bestaande leden' }).click();
        // By title, because the registration flow opens other views on top of it
        return page.getByTestId('save-view').filter({ hasText: 'Zoek bestaande leden voor' });
    }

    /**
     * A local group registers its members for an activity of another organization. The activity requires
     * emergency contacts, so the admin has to fill them in, just like a member that registers itself.
     */
    test('asks the data that the activity requires when registering an existing member', async ({ page, pages }) => {
        const { event } = await createNationalActivity({ requireEmergencyContacts: true });

        const member = await TestMembers.defaultMemberFromId({
            id: 1,
            organization,
            group: organizationContext.groups.bevers,
        });
        member.details.emergencyContacts = [];
        await member.save();
        const memberName = `${member.details.firstName} ${member.details.lastName}`;

        const searchView = await openActivityMemberSearch(page, pages, event.name.toString());

        await memberRow(searchView, memberName).locator('label.checkbox').click();

        await test.step('should open the registration flow instead of adding the member directly', async () => {
            const registerItemView = page.locator('.register-item-view');
            await expect(registerItemView).toBeVisible();
            await registerItemView.getByTestId('save-button').click();
        });

        await test.step('should ask the emergency contacts that the activity requires', async () => {
            await expect(page.locator('h1[will-mark-reviewed]:visible').filter({ hasText: /^Noodcontactpersonen$/ })).toBeVisible();
        });
    });

    /**
     * Optional member data (UiTPAS, financial support) is asked, but an admin can skip it. It never blocks the registrations.
     */
    test('confirms a group registration when optional member data is left empty', async ({ page, pages }) => {
        organization.meta.recordsConfiguration.financialSupport = true;
        organization.meta.recordsConfiguration.uitpasNumber = new PropertyFilter(null, null);
        await organization.save();

        const { event } = await createNationalActivity({ requireEmergencyContacts: false });
        const member = await TestMembers.defaultMemberFromId({ id: 1, organization, group: organizationContext.groups.bevers });
        const memberName = `${member.details.firstName} ${member.details.lastName}`;

        const searchView = await openActivityMemberSearch(page, pages, event.name.toString());
        const checkbox = memberRow(searchView, memberName).locator('input[type="checkbox"]');
        await memberRow(searchView, memberName).locator('label.checkbox').click();

        await test.step('should go through the optional steps without filling them in', async () => {
            const registerItemView = page.locator('.register-item-view');
            await expect(registerItemView).toBeVisible();
            await registerItemView.getByTestId('save-button').click();

            for (const title of ['UiTPAS-nummer', 'Financiële ondersteuning']) {
                const stepTitle = page.locator('h1:visible').filter({ hasText: title }).last();
                await expect(stepTitle).toBeVisible();
                await page.getByTestId('save-button').last().click();
                await expect(stepTitle).toHaveCount(0);
            }
            await expect(checkbox).toBeChecked();
        });

        await searchView.getByTestId('save-button').click();

        await test.step('should continue to the checkout without missing data', async () => {
            const cartView = lastView(page);
            await expect(cartView.getByTestId('register-item-row').filter({ hasText: memberName })).toBeVisible();
            await expect(cartView.getByTestId('register-item-missing-data')).toHaveCount(0);
            await cartView.getByTestId('save-button').click();
            // The next step of a group registration: the invoice details of the paying group
            await expect(page.locator('h1:visible').filter({ hasText: 'Facturatiegegevens' })).toBeVisible();
            await expect(page.locator('.error-box').filter({ hasText: 'Vul eerst de ontbrekende gegevens aan' })).toHaveCount(0);
        });
    });

    /**
     * Admins that register members of their own organization pick the default price with the checkbox or the row.
     * When the price is the only choice, it is changed with a dropdown in the row, in the list and in the cart.
     */
    test('selects the default price and lets admins change the only choice in the row', async ({ page, pages }) => {
        const group = organizationContext.groups.welpen;
        group.settings.prices = [
            GroupPrice.create({
                name: TranslatedString.create('Eerste kind'),
                price: ReduceablePrice.create({ price: 50_0000 }),
            }),
            GroupPrice.create({
                name: TranslatedString.create('Tweede kind'),
                price: ReduceablePrice.create({ price: 40_0000 }),
            }),
        ];
        group.settings.registrationEndDate = daysFromNow(20);
        await group.save();
        const [firstPrice, secondPrice] = group.settings.prices;

        const members = await Promise.all([1, 2, 3].map(id => TestMembers.defaultMemberFromId({
            id,
            organization,
            group: organizationContext.groups.bevers,
        })));
        const [memberName, otherMemberName, thirdMemberName] = members.map(m => `${m.details.firstName} ${m.details.lastName}`);

        await pages.groupOverview({ organization, group }).gotoRegistrations();
        await page.locator('button.button.icon.add:visible').first().click();
        await page.getByRole('button', { name: 'Zoek bestaande leden' }).click();

        const searchView = lastView(page);

        await test.step('should deselect a member when clicking its row again', async () => {
            const row = memberRow(searchView, thirdMemberName);
            await row.locator('h3').click();
            await expect(row.locator('input[type="checkbox"]')).toBeChecked();
            await row.locator('h3').click();
            await expect(row.locator('input[type="checkbox"]')).not.toBeChecked();
            await expect(page.locator('.register-item-view')).toHaveCount(0);
        });

        await test.step('should add the member with the default price, with the checkbox and with the row', async () => {
            await memberRow(searchView, memberName).locator('label.checkbox').click();
            await memberRow(searchView, otherMemberName).locator('h3').click();
            await expect(memberRow(searchView, memberName).locator('input[type="checkbox"]')).toBeChecked();
            await expect(memberRow(searchView, otherMemberName).locator('input[type="checkbox"]')).toBeChecked();
            await expect(page.locator('.register-item-view')).toHaveCount(0);
        });

        await test.step('should change the price in the list', async () => {
            await memberRow(searchView, otherMemberName).getByTestId('register-item-price-choice').selectOption({ label: 'Tweede kind (€ 40)' });
        });

        await searchView.getByTestId('save-button').click();

        await test.step('should change the price in the cart without repeating it', async () => {
            const cartView = lastView(page);
            const row = cartView.getByTestId('register-item-row').filter({ hasText: memberName });
            const otherRow = cartView.getByTestId('register-item-row').filter({ hasText: otherMemberName });
            await expect(otherRow.getByTestId('register-item-price-choice')).toHaveValue(secondPrice.id);
            await expect(row.getByTestId('register-item-price-choice')).toHaveValue(firstPrice.id);
            await expect(row.getByTestId('register-item-price')).toHaveCount(0);
            await expect(cartView.getByText('€ 90', { exact: true })).toBeVisible();

            await row.getByTestId('register-item-price-choice').selectOption({ label: 'Tweede kind (€ 40)' });
            await expect(row.getByTestId('register-item-price-choice')).toHaveValue(secondPrice.id);
            await expect(cartView.getByText('€ 80', { exact: true })).toBeVisible();
        });
    });

    /**
     * A single choice menu is changed in the cart. The total differs from the option price, so it stays visible.
     */
    test('lets admins change the only option menu in the cart', async ({ page, pages }) => {
        const group = organizationContext.groups.welpen;
        group.settings.prices = [GroupPrice.create({ name: TranslatedString.create('Standaard'), price: ReduceablePrice.create({ price: 50_0000 }) })];
        group.settings.optionMenus = [GroupOptionMenu.create({
            name: 'Bus',
            options: [
                GroupOption.create({ name: 'Zelf brengen' }),
                GroupOption.create({ name: 'Met de bus', price: ReduceablePrice.create({ price: 10_0000 }) }),
            ],
        })];
        group.settings.registrationEndDate = daysFromNow(20);
        await group.save();
        const busOption = group.settings.optionMenus[0].options[1];

        const member = await TestMembers.defaultMemberFromId({ id: 1, organization, group: organizationContext.groups.bevers });
        const memberName = `${member.details.firstName} ${member.details.lastName}`;

        await pages.groupOverview({ organization, group }).gotoRegistrations();
        await page.locator('button.button.icon.add:visible').first().click();
        await page.getByRole('button', { name: 'Zoek bestaande leden' }).click();

        const searchView = lastView(page);
        await memberRow(searchView, memberName).locator('label.checkbox').click();
        await searchView.getByTestId('save-button').click();

        const row = lastView(page).getByTestId('register-item-row').filter({ hasText: memberName });
        await expect(row.getByTestId('register-item-price')).toHaveText('€ 50');

        await row.getByTestId('register-item-option-choice').selectOption({ label: 'Met de bus (€ 10)' });
        await expect(row.getByTestId('register-item-option-choice')).toHaveValue(busOption.id);
        await expect(row.getByTestId('register-item-price')).toHaveText('€ 60');
    });

    /**
     * With more than one thing to choose, clicking the row of a member shows the choices.
     */
    test('shows the choices when clicking the row of a member and there are several', async ({ page, pages }) => {
        const group = organizationContext.groups.welpen;
        group.settings.prices = [
            GroupPrice.create({ name: TranslatedString.create('Eerste kind'), price: ReduceablePrice.create({ price: 50_0000 }) }),
            GroupPrice.create({ name: TranslatedString.create('Tweede kind'), price: ReduceablePrice.create({ price: 40_0000 }) }),
        ];
        group.settings.optionMenus = [GroupOptionMenu.create({
            name: 'Bus',
            options: [GroupOption.create({ name: 'Met de bus' }), GroupOption.create({ name: 'Zelf brengen' })],
        })];
        group.settings.registrationEndDate = daysFromNow(20);
        await group.save();

        const member = await TestMembers.defaultMemberFromId({ id: 1, organization, group: organizationContext.groups.bevers });
        const memberName = `${member.details.firstName} ${member.details.lastName}`;

        await pages.groupOverview({ organization, group }).gotoRegistrations();
        await page.locator('button.button.icon.add:visible').first().click();
        await page.getByRole('button', { name: 'Zoek bestaande leden' }).click();

        const searchView = lastView(page);
        await memberRow(searchView, memberName).locator('h3').click();

        const registerItemView = page.locator('.register-item-view');
        await expect(registerItemView.getByText('Zelf brengen')).toBeVisible();
        await registerItemView.getByText('Zelf brengen').click();
        await registerItemView.getByTestId('save-button').click();
        await expect(registerItemView).toHaveCount(0);

        const row = memberRow(searchView, memberName);
        await expect(row.locator('input[type="checkbox"]')).toBeChecked();
        await expect(row.getByTestId('register-item-price-choice')).toHaveCount(0);
        await expect(row).toContainText('Bus: Zelf brengen');
    });

    /**
     * The questionnaire of a group is filled in before the registrations are confirmed, also when an admin
     * registers several members of its own organization at once.
     */
    test('blocks the cart until the questionnaire of the group is filled in', async ({ page, pages }) => {
        const sourceGroup = organizationContext.groups.bevers;
        const group = organizationContext.groups.welpen;
        group.settings.recordCategories = [
            RecordCategory.create({
                name: TranslatedString.create('Kampvragen'),
                records: [
                    RecordSettings.create({
                        name: TranslatedString.create('Allergieën'),
                        type: RecordType.Text,
                        required: true,
                    }),
                ],
            }),
        ];
        await group.save();

        const members = await Promise.all([1, 2].map(id => TestMembers.defaultMemberFromId({ id, organization, group: sourceGroup })));
        const memberName = `${members[0].details.firstName} ${members[0].details.lastName}`;

        await pages.groupOverview({ organization, group: sourceGroup }).gotoRegistrations();
        const table = new TableHelper(page);
        await table.waitForFirstRow();
        await table.toggleSelectAllRows();
        await table.clickActions(['Inschrijven voor', 'Takken', group.settings.name.toString()]);

        const cartView = lastView(page);
        const row = cartView.getByTestId('register-item-row').filter({ hasText: memberName });

        await test.step('should show the missing questionnaire on every member', async () => {
            await expect(cartView.getByTestId('register-item-row').locator('.error-box').filter({ hasText: 'Niet alle verplichte vragen' })).toHaveCount(2);
        });

        await test.step('should not confirm the registrations', async () => {
            await cartView.getByTestId('save-button').click();
            await expect(cartView.locator('.error-box').filter({ hasText: 'Niet alle verplichte vragen' }).first()).toBeVisible();
            await expect(page.getByTestId('registration-checkout-succeeded')).toHaveCount(0);
        });

        await test.step('should ask the questionnaire when clicking the member', async () => {
            await row.locator('h3').click();
            const registerItemView = page.locator('.register-item-view');
            await expect(registerItemView.getByText('Allergieën')).toBeVisible();
            await registerItemView.getByPlaceholder('Allergieën').fill('Noten');
            await registerItemView.getByTestId('save-button').click();
            await expect(registerItemView).toHaveCount(0);
            await expect(row.locator('.error-box')).toHaveCount(0);
        });

        await test.step('should confirm once every questionnaire is filled in', async () => {
            const otherRow = cartView.getByTestId('register-item-row').filter({ hasNotText: memberName });
            await otherRow.locator('button.trash').click();
            await cartView.getByTestId('save-button').click();
            await expect(page.getByTestId('registration-checkout-succeeded')).toBeVisible();
        });
    });

    /**
     * Ticking the checkbox picks the default choices, but the questionnaire of the group is still asked.
     */
    test('asks the questionnaire of the group when ticking a member', async ({ page, pages }) => {
        const group = organizationContext.groups.welpen;
        group.settings.recordCategories = [
            RecordCategory.create({
                name: TranslatedString.create('Kampvragen'),
                records: [
                    RecordSettings.create({
                        name: TranslatedString.create('Allergieën'),
                        type: RecordType.Text,
                        required: true,
                    }),
                ],
            }),
        ];
        await group.save();

        const member = await TestMembers.defaultMemberFromId({ id: 1, organization, group: organizationContext.groups.bevers });
        const memberName = `${member.details.firstName} ${member.details.lastName}`;

        await pages.groupOverview({ organization, group }).gotoRegistrations();
        await page.locator('button.button.icon.add:visible').first().click();
        await page.getByRole('button', { name: 'Zoek bestaande leden' }).click();

        const searchView = lastView(page);
        await memberRow(searchView, memberName).locator('label.checkbox').click();

        const registerItemView = page.locator('.register-item-view');
        await expect(registerItemView.getByText('Allergieën')).toBeVisible();
        await registerItemView.getByPlaceholder('Allergieën').fill('Noten');
        await registerItemView.getByTestId('save-button').click();
        await expect(memberRow(searchView, memberName).locator('input[type="checkbox"]')).toBeChecked();
    });
});
