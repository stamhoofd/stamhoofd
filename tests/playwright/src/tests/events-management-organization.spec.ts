// test should always be imported first
import { test, setup } from '../test-fixtures/base.js';
setup();

// other imports
import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import type { Organization, User } from '@stamhoofd/models';
import {
    EmailTemplate,
    EmailTemplateFactory,
    Event,
    EventFactory,
    Group,
    GroupFactory,
    OrganizationFactory,
    OrganizationRegistrationPeriodFactory,
    RegistrationPeriodFactory,
    Token,
    UserFactory,
} from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    EmailTemplateType,
    EventMeta,
    File,
    GroupType,
    Image,
    NamedObject,
    PermissionRole,
    PermissionRoleDetailed,
    Permissions,
    Resolution,
    ResourcePermissions,
    RichText,
    TranslatedString,
    WaitingListType,
} from '@stamhoofd/structures';
import { TranslatedRichText } from '@stamhoofd/structures/TranslatedRichText.js';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { Language } from '@stamhoofd/types/Language';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { TestUtils } from '@stamhoofd/test-utils';
import { chooseViewAction } from '../helpers/page/chooseViewAction.js';
import { DashboardTab, WorkerData } from '../helpers/index.js';
import type { Pages } from '../helpers/index.js';

type Scenario = {
    organization: Organization;
    organizationUri: string;
    email: string;
    password: string;
    names: {
        visibleNationalA: string;
        visibleNationalB: string;
        invisibleNationalNoGroup: string;
        invisibleNationalMatchingGroup: string;
        invisibleNationalNonMatchingGroup: string;
        invisibleOrganization: string;
    };
};

function eventRow(page: Page, eventName: string) {
    return page.locator('#settings-view .st-list-item:visible h3 span').filter({
        hasText: new RegExp(`^${escapeRegExp(eventName)}$`),
    });
}

function escapeRegExp(value: string) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

test.describe('Events management', () => {
    const password = 'testAbc123456';

    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    async function seedScenario(options: {
        seedId: string;
    }): Promise<Scenario> {
        TestUtils.setPermanentEnvironment('userMode', 'platform');

        const uniqueId = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
        const runId = `${WorkerData.id}-${options.seedId}-${uniqueId}`;
        const eventNameId = `${WorkerData.id}-${options.seedId}-${Math.floor(Math.random() * 10_000)}`;
        const organizationName = `Events Organization ${runId}`;
        const organizationUri = `events-organization-${runId}`;
        const email = `events-${runId}@test.be`;

        const names = {
            visibleNationalA: `Visible national event A ${eventNameId}`,
            visibleNationalB: `Visible national event B ${eventNameId}`,
            invisibleNationalNoGroup: `Invisible national no group ${eventNameId}`,
            invisibleNationalMatchingGroup: `Invisible national matching group ${eventNameId}`,
            invisibleNationalNonMatchingGroup: `Invisible national non matching group ${eventNameId}`,
            invisibleOrganization: `Invisible own event ${eventNameId}`,
        };

        const organization: Organization = await new OrganizationFactory({
            name: organizationName,
            uri: organizationUri,
        }).create();

        const user: User = await new UserFactory({
            firstName: 'John',
            lastName: 'Doe',
            email,
            password,
            organization,
            globalPermissions: Permissions.create({
                level: PermissionLevel.Full,
            }),
            permissions: Permissions.create({
                level: PermissionLevel.Full,
            }),
        }).create();

        await SessionService.createSession(user);

        const nonMatchingOrganization = await new OrganizationFactory({
            name: `Non matching organization ${runId}`,
            uri: `non-matching-organization-${runId}`,
        }).create();

        const startDate = new Date();
        startDate.setDate(startDate.getDate() + 1);
        startDate.setHours(10, 0, 0, 0);

        const endDate = new Date(startDate);
        endDate.setHours(12, 0, 0, 0);

        const visibleNationalAGroup = await new GroupFactory({
            organization,
        }).create();
        const visibleNationalBGroup = await new GroupFactory({
            organization,
        }).create();
        const invisibleNationalMatchingGroup = await new GroupFactory({
            organization,
        }).create();
        const invisibleNationalNonMatchingGroup = await new GroupFactory({
            organization: nonMatchingOrganization,
        }).create();

        await new EventFactory({
            group: visibleNationalAGroup,
            name: names.visibleNationalA,
            startDate,
            endDate,
            meta: EventMeta.create({ visible: true }),
        }).create();

        await new EventFactory({
            group: visibleNationalBGroup,
            name: names.visibleNationalB,
            startDate,
            endDate,
            meta: EventMeta.create({ visible: true }),
        }).create();

        await new EventFactory({
            name: names.invisibleNationalNoGroup,
            startDate,
            endDate,
            meta: EventMeta.create({ visible: false }),
        }).create();

        await new EventFactory({
            group: invisibleNationalMatchingGroup,
            name: names.invisibleNationalMatchingGroup,
            startDate,
            endDate,
            meta: EventMeta.create({ visible: false }),
        }).create();

        await new EventFactory({
            group: invisibleNationalNonMatchingGroup,
            name: names.invisibleNationalNonMatchingGroup,
            startDate,
            endDate,
            meta: EventMeta.create({ visible: false }),
        }).create();

        await new EventFactory({
            organization,
            name: names.invisibleOrganization,
            startDate,
            endDate,
            meta: EventMeta.create({ visible: false }),
        }).create();

        return {
            organization,
            organizationUri,
            email,
            password,
            names,
        };
    }

    async function loginAndOpenEventsTab(options: {
        page: Page;
        pages: Pages;
        scenario: Scenario;
    }) {
        await options.pages.dashboard.login({
            organizationUri: options.scenario.organizationUri,
            email: options.scenario.email,
            password: options.scenario.password,
        });

        await options.pages.dashboard.openTab(DashboardTab.Events);
        await expect(options.page.locator('#settings-view')).toBeVisible();
    }

    async function assertScenarioVisibility(options: {
        page: Page;
        scenario: Scenario;
    }) {
        await expect(eventRow(options.page, options.scenario.names.invisibleNationalNoGroup)).toHaveCount(0);
        await expect(eventRow(options.page, options.scenario.names.invisibleNationalMatchingGroup)).toHaveCount(1);
        await expect(eventRow(options.page, options.scenario.names.invisibleNationalNonMatchingGroup)).toHaveCount(0);
        await expect(eventRow(options.page, options.scenario.names.invisibleOrganization)).toHaveCount(1);

        await expect(eventRow(options.page, options.scenario.names.visibleNationalA)).toHaveCount(1);
        await expect(eventRow(options.page, options.scenario.names.visibleNationalB)).toHaveCount(1);
    }

    test('shows invisible national events only when group organization matches dashboard organization', async ({
        page,
        pages,
    }) => {
        const scenario = await seedScenario({
            seedId: 'invisible',
        });

        await loginAndOpenEventsTab({ page, pages, scenario });
        await assertScenarioVisibility({
            page,
            scenario,
        });
    });

    test('the filter button opens the compact filter sheet, and the active filters show as pills below the search bar', async ({
        page,
        pages,
    }) => {
        const scenario = await seedScenario({
            seedId: 'filter',
        });

        await loginAndOpenEventsTab({ page, pages, scenario });
        await expect(eventRow(page, scenario.names.visibleNationalA)).toHaveCount(1);

        const main = page.locator('#settings-view');
        const pills = main.getByTestId('filter-pill');
        await expect(pills).toHaveCount(0);

        await main.getByRole('button', { name: 'Filter', exact: true }).click();
        const sheet = page.locator('.positionable-sheet');
        await sheet.getByRole('option', { name: 'Lokale groep', exact: true }).click();
        await sheet.getByRole('option', { name: /Events Organization/ }).click();
        await expect(async () => {
            await page.keyboard.press('Escape');
            await expect(sheet).toHaveCount(0, { timeout: 500 });
        }).toPass();

        await expect(pills).toHaveText([/Lokale groep\s*is\s*Events Organization/]);
        await expect(main.getByTestId('filter-active')).toHaveCount(0);
        await expect(eventRow(page, scenario.names.visibleNationalA)).toHaveCount(0);
        await expect(eventRow(page, scenario.names.invisibleOrganization)).toHaveCount(1);

        // + next to the pills opens the compact filter sheet too
        await main.getByRole('button', { name: 'Filter toevoegen' }).click();
        await expect(sheet.getByRole('combobox', { name: 'Filter op…' })).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(0);

        // Without results, the empty state says a filter is active and clears the filter
        await main.getByTestId('search-input').fill('no event has this name');
        await expect(main.getByText(/Geen resultaten met deze filter(?!s)/)).toBeVisible();
        await main.getByRole('button', { name: 'Filter wissen' }).click();
        await expect(pills).toHaveCount(0);
        await expect(main.getByText('Geen activiteiten gevonden')).toBeVisible();

        await main.getByTestId('search-input').fill('');
        await expect(eventRow(page, scenario.names.visibleNationalA)).toHaveCount(1);
    });

    test('the registration group filter shows no member counts, and its pill names the group once', async ({
        page,
        pages,
    }) => {
        const scenario = await seedScenario({
            seedId: 'group-filter',
        });
        await new GroupFactory({ organization: scenario.organization, type: GroupType.Membership, name: new TranslatedString('Kapoenen') }).create();

        await loginAndOpenEventsTab({ page, pages, scenario });
        await expect(eventRow(page, scenario.names.visibleNationalA)).toHaveCount(1);

        const main = page.locator('#settings-view');
        await main.getByRole('button', { name: 'Filter', exact: true }).click();
        const sheet = page.locator('.positionable-sheet');
        await sheet.getByRole('option', { name: 'Inschrijvingsgroep', exact: true }).click();
        const kapoenen = sheet.getByRole('option').filter({ hasText: 'Kapoenen' });
        await expect(kapoenen).toBeVisible();
        // The number of members of a group says nothing about the events of that group
        await expect(kapoenen.locator('.count')).toHaveCount(0);
        await kapoenen.click();
        await expect(async () => {
            await page.keyboard.press('Escape');
            await expect(sheet).toHaveCount(0, { timeout: 500 });
        }).toPass();

        const pills = main.getByTestId('filter-pill');
        await expect(pills).toHaveText([/^\s*Inschrijvingsgroep\s*is\s*Kapoenen \([^)]+\)\s*$/]);
        await expect(main.getByText(/Geen resultaten met deze filter(?!s)/)).toBeVisible();
    });
});

test.describe('Duplicate event', () => {
    const password = 'testAbc123456';

    // The event is looked up by its date: periods left behind by earlier tests must not overlap with the locked period
    test.beforeEach(async () => {
        await WorkerData.resetDatabase();
    });

    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    type DuplicateScenario = {
        organizationUri: string;
        email: string;
        password: string;
        eventName: string;
        previousYear: number;
    };

    async function seedLockedPeriodScenario(options: {
        seedId: string;
    }): Promise<DuplicateScenario> {
        TestUtils.setPermanentEnvironment('userMode', 'platform');

        const uniqueId = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
        const runId = `${WorkerData.id}-${options.seedId}-${uniqueId}`;
        const organizationUri = `duplicate-event-organization-${runId}`;
        const email = `duplicate-event-${runId}@test.be`;
        const previousYear = new Date().getFullYear() - 1;

        const organization: Organization = await new OrganizationFactory({
            name: `Duplicate Event Organization ${runId}`,
            uri: organizationUri,
        }).create();

        const user: User = await new UserFactory({
            firstName: 'John',
            lastName: 'Doe',
            email,
            password,
            organization,
            globalPermissions: Permissions.create({
                level: PermissionLevel.Full,
            }),
            permissions: Permissions.create({
                level: PermissionLevel.Full,
            }),
        }).create();

        await SessionService.createSession(user);

        // A locked registration period in the past. The event and its registration group live
        // in this period, so the registration group cannot be copied when the event is
        // duplicated (creating a group in a locked period is refused by the backend).
        const lockedPeriod = await new RegistrationPeriodFactory({
            startDate: new Date(previousYear, 0, 1),
            endDate: new Date(previousYear, 11, 31),
            locked: true,
        }).create();

        const group = await new GroupFactory({
            organization,
            period: lockedPeriod,
            type: GroupType.EventRegistration,
        }).create();

        const eventName = `Locked period event ${runId}`;

        await new EventFactory({
            organization,
            name: eventName,
            startDate: new Date(previousYear, 5, 10, 10, 0, 0),
            endDate: new Date(previousYear, 5, 10, 12, 0, 0),
            meta: EventMeta.create({ visible: true }),
            group,
        }).create();

        return { organizationUri, email, password, eventName, previousYear };
    }

    function yearButton(page: Page, year: number) {
        return page.locator('#settings-view .scrollable-segmented-control button.item').filter({
            hasText: new RegExp(`^${year}$`),
        });
    }

    async function duplicateEventUntilWarning(options: {
        page: Page;
        pages: Pages;
        scenario: DuplicateScenario;
        duplicateName: string;
    }) {
        const { page, pages, scenario } = options;

        await pages.dashboard.login({
            organizationUri: scenario.organizationUri,
            email: scenario.email,
            password: scenario.password,
        });

        await pages.dashboard.openTab(DashboardTab.Events);
        await expect(page.locator('#settings-view')).toBeVisible();

        // Events in the past are only visible when their year is selected
        await yearButton(page, scenario.previousYear).click();
        await eventRow(page, scenario.eventName).click();

        // Open the duplicate popup from the event overview
        await chooseViewAction(page, 'Activiteit dupliceren');

        const popup = page.locator('div.popup.focused').last();
        await expect(popup.getByTestId('save-view')).toBeVisible();

        // Give the copy a different name so the assertions can tell both events apart
        await popup.locator('input[placeholder="Naam"]').first().fill(options.duplicateName);
        await popup.getByTestId('save-button').click();

        // The registration group cannot be created in the locked period: a warning should
        // appear where the user can choose to continue without the group or cancel
        const dialog = page.getByTestId('centered-message');
        await expect(dialog).toBeVisible();
        await expect(dialog).toContainText('Inschrijvingsinstellingen kunnen niet mee gekopieerd worden');
        return dialog;
    }

    test('duplicating an event from a locked period warns and can continue without the registration group', async ({
        page,
        pages,
    }) => {
        const scenario = await seedLockedPeriodScenario({
            seedId: 'duplicate-continue',
        });
        const duplicateName = `${scenario.eventName} copy`;

        const dialog = await duplicateEventUntilWarning({ page, pages, scenario, duplicateName });

        await page.getByTestId('centered-message-button').filter({ hasText: 'Dupliceren zonder inschrijvingen' }).click();
        await expect(dialog).toHaveCount(0);

        // The duplicated event is kept and opened, but without registration settings
        await expect(page.locator('.st-view:visible h1').filter({ hasText: duplicateName }).first()).toBeVisible();
        await expect(page.locator('.st-list-item:visible h2').filter({ hasText: 'Ingeschreven leden' })).toHaveCount(0);
    });

    test('duplicating an event from a locked period deletes the event again on cancel', async ({
        page,
        pages,
    }) => {
        const scenario = await seedLockedPeriodScenario({
            seedId: 'duplicate-cancel',
        });
        const duplicateName = `${scenario.eventName} copy`;

        const dialog = await duplicateEventUntilWarning({ page, pages, scenario, duplicateName });

        await page.getByTestId('centered-message-button').filter({ hasText: 'Annuleren' }).click();
        await expect(dialog).toHaveCount(0);

        // The duplicated event was deleted again: only the original event remains.
        // Navigate back from the event overview to the events list.
        await page.locator('[data-testid="close-button"]:visible').click();
        await expect(page.locator('#settings-view')).toBeVisible();
        await yearButton(page, scenario.previousYear).click();

        await expect(eventRow(page, scenario.eventName)).toHaveCount(1);
        await expect(eventRow(page, duplicateName)).toHaveCount(0);
    });

    type WaitingListScenario = {
        organization: Organization;
        organizationUri: string;
        email: string;
        waitingList: Group;
        group: Group;
        event: Event;
    };

    /**
     * An event with a registration group that sends everyone to its waiting list. With `admin: 'leader'`,
     * the user can only manage one group and its events, so it cannot add waiting lists.
     */
    async function seedWaitingListScenario(options: { seedId: string; admin: 'full' | 'leader'; waitingListType?: WaitingListType }): Promise<WaitingListScenario> {
        TestUtils.setPermanentEnvironment('userMode', 'platform');

        const runId = `${WorkerData.id}-${options.seedId}-${Date.now()}`;
        const organizationUri = `duplicate-event-organization-${runId}`;
        const email = `duplicate-event-${runId}@test.be`;
        const DAY = 24 * 60 * 60 * 1000;

        const period = await new RegistrationPeriodFactory({
            startDate: new Date(Date.now() - 30 * DAY),
            endDate: new Date(Date.now() + 90 * DAY),
        }).create();

        const organization: Organization = await new OrganizationFactory({
            name: `Duplicate Event Organization ${runId}`,
            uri: organizationUri,
            period,
        }).create();

        const organizationPeriod = await new OrganizationRegistrationPeriodFactory({
            period,
            organization,
        }).create();

        let permissions = Permissions.create({ level: PermissionLevel.Full });
        let eventGroups: NamedObject[] | null = null;

        if (options.admin === 'leader') {
            const kapoenen = await new GroupFactory({ organization, period }).create();
            organizationPeriod.settings.rootCategory?.groupIds.push(kapoenen.id);
            await organizationPeriod.save();

            const leaderRole = PermissionRoleDetailed.create({
                name: 'Leiding',
                resources: new Map([[PermissionsResourceType.Groups, new Map([[
                    kapoenen.id,
                    ResourcePermissions.create({ level: PermissionLevel.Full, accessRights: [AccessRight.EventWrite] }),
                ]])]]),
            });
            organization.privateMeta.roles = [leaderRole];
            await organization.save();

            permissions = Permissions.create({
                roles: [PermissionRole.create({ id: leaderRole.id, name: leaderRole.name })],
            });

            // Admins without full access can only manage events that are limited to groups they manage
            eventGroups = [NamedObject.create({ id: kapoenen.id, name: kapoenen.settings.name.toString() })];
        }

        const user: User = await new UserFactory({
            firstName: 'John',
            lastName: 'Doe',
            email,
            password,
            organization,
            globalPermissions: options.admin === 'full' ? Permissions.create({ level: PermissionLevel.Full }) : undefined,
            permissions,
        }).create();
        await SessionService.createSession(user);

        const waitingList = await new GroupFactory({
            organization,
            period,
            type: GroupType.WaitingList,
        }).create();

        const group = await new GroupFactory({
            organization,
            period,
            type: GroupType.EventRegistration,
            waitingListId: waitingList.id,
        }).create();
        group.settings.waitingListType = options.waitingListType ?? WaitingListType.All;
        await group.save();

        const startDate = new Date(Date.now() + 7 * DAY);
        startDate.setHours(10, 0, 0, 0);
        const endDate = new Date(startDate);
        endDate.setHours(12, 0, 0, 0);

        const event = await new EventFactory({
            organization,
            name: `Waiting list event ${runId}`,
            startDate,
            endDate,
            meta: EventMeta.create({ visible: true, minAge: 7, maxAge: 10, groups: eventGroups }),
            group,
        }).create();

        return { organization, organizationUri, email, waitingList, group, event };
    }

    async function openEvent(page: Page, pages: Pages, scenario: WaitingListScenario) {
        await pages.dashboard.login({ organizationUri: scenario.organizationUri, email: scenario.email, password });
        await pages.dashboard.openTab(DashboardTab.Events);
        await expect(page.locator('#settings-view')).toBeVisible();
        await eventRow(page, scenario.event.name.toString()).click();
    }

    /**
     * Saves the open duplicate form and returns the duplicated event with its registration group.
     */
    async function saveDuplicate(page: Page, scenario: WaitingListScenario) {
        const popup = page.locator('div.popup.focused').last();
        await expect(popup.getByTestId('save-view')).toBeVisible();

        const duplicateName = `${scenario.event.name.toString()} copy`;
        await popup.locator('input[placeholder="Naam"]').first().fill(duplicateName);
        await popup.getByTestId('save-button').click();
        await expect(page.locator('.st-view:visible h1').filter({ hasText: duplicateName }).first()).toBeVisible();

        const duplicateEvent = await Event.select().where('searchIndex', duplicateName).first(true);
        const duplicateGroup = (await Group.getByID(duplicateEvent.groupId!))!;
        return { duplicateEvent, duplicateGroup };
    }

    test('duplicating an event with a waiting list gives the duplicate its own waiting list', async ({
        page,
        pages,
    }) => {
        const scenario = await seedWaitingListScenario({ seedId: 'duplicate-waiting-list', admin: 'full' });
        const { organization, waitingList, group } = scenario;

        // Restrictions that do not match the event, so the test can tell whether the copy got the restrictions of its own event
        const originalWaitingList = (await Group.getByID(waitingList.id))!;
        originalWaitingList.settings.minAge = 15;
        originalWaitingList.settings.maxAge = 18;
        await originalWaitingList.save();

        await new EmailTemplateFactory({
            organization,
            groupId: waitingList.id,
            type: EmailTemplateType.RegistrationConfirmation,
            subject: 'Waiting list confirmation',
        }).create();

        await openEvent(page, pages, scenario);
        await chooseViewAction(page, 'Activiteit dupliceren');
        const { duplicateEvent, duplicateGroup } = await saveDuplicate(page, scenario);

        expect(duplicateGroup.waitingListId).not.toBeNull();
        expect(duplicateGroup.waitingListId).not.toBe(waitingList.id);
        expect(duplicateGroup.settings.waitingListType).toBe(WaitingListType.All);

        // The new waiting list follows the duplicated event, the original one stays with the original event
        const duplicateWaitingList = (await Group.getByID(duplicateGroup.waitingListId!))!;
        expect(duplicateWaitingList.type).toBe(GroupType.WaitingList);
        expect(duplicateWaitingList.eventId).toBe(duplicateEvent.id);
        expect(duplicateWaitingList.settings.minAge).toBe(7);
        expect(duplicateWaitingList.settings.maxAge).toBe(10);

        expect((await Group.getByID(group.id))!.waitingListId).toBe(waitingList.id);
        const originalAfter = (await Group.getByID(waitingList.id))!;
        expect(originalAfter.eventId).toBe(scenario.event.id);
        expect(originalAfter.settings.minAge).toBe(15);
        expect(originalAfter.settings.maxAge).toBe(18);

        const copiedTemplates = await EmailTemplate.select().where('groupId', duplicateWaitingList.id).fetch();
        expect(copiedTemplates.map(t => t.subject)).toEqual(['Waiting list confirmation']);
    });

    test('duplicating an event removes the copied waiting list again when linking it fails', async ({
        page,
        pages,
    }) => {
        const scenario = await seedWaitingListScenario({ seedId: 'duplicate-waiting-list-fails', admin: 'full' });
        const { organization, waitingList } = scenario;

        // Let the backend create the waiting list copy, but link it to a group that does not exist, so linking fails
        let failedLinking = false;
        await page.route('**/organization/registration-periods**', async (route) => {
            const body = route.request().postData();
            if (route.request().method() !== 'PATCH' || failedLinking || !body) {
                await route.continue();
                return;
            }
            failedLinking = true;

            const replaceLinkedGroupId = (value: unknown) => {
                if (!value || typeof value !== 'object') {
                    return;
                }
                const object = value as Record<string, unknown>;
                if (object.waitingList && typeof object.id === 'string') {
                    object.id = crypto.randomUUID();
                }
                Object.values(object).forEach(replaceLinkedGroupId);
            };
            const patched: unknown = JSON.parse(body);
            replaceLinkedGroupId(patched);
            await route.continue({ postData: JSON.stringify(patched) });
        });

        await openEvent(page, pages, scenario);
        await chooseViewAction(page, 'Activiteit dupliceren');
        const { duplicateGroup } = await saveDuplicate(page, scenario);

        await expect(page.getByText('De wachtlijst kon niet gekopieerd worden.').first()).toBeVisible();
        expect(failedLinking).toBe(true);

        // The toast appears after the waiting list type is reset, so read the group again
        const duplicateGroupAfter = (await Group.getByID(duplicateGroup.id))!;
        expect(duplicateGroupAfter.waitingListId).toBeNull();
        expect(duplicateGroupAfter.settings.waitingListType).toBe(WaitingListType.None);

        // The copy was created and removed again: only the original waiting list is left
        const waitingLists = await Group.select()
            .where('organizationId', organization.id)
            .where('type', GroupType.WaitingList)
            .fetch();
        expect(waitingLists.filter(w => w.deletedAt === null).map(w => w.id)).toEqual([waitingList.id]);
        expect(waitingLists.filter(w => w.deletedAt !== null)).toHaveLength(1);
    });

    // 'All' would send everyone to a waiting list that does not exist; without a waiting list
    // 'ExistingMembersFirst' still means that only existing members can register
    for (const { waitingListType, expectedType } of [
        { waitingListType: WaitingListType.All, expectedType: WaitingListType.None },
        { waitingListType: WaitingListType.ExistingMembersFirst, expectedType: WaitingListType.ExistingMembersFirst },
    ]) {
        test(`duplicating an event with a waiting list without rights to add waiting lists asks to continue without one (${waitingListType})`, async ({
            page,
            pages,
        }) => {
            const scenario = await seedWaitingListScenario({
                seedId: `duplicate-no-waiting-list-rights-${waitingListType.toLowerCase()}`,
                admin: 'leader',
                waitingListType,
            });

            await openEvent(page, pages, scenario);

            const dialog = page.getByTestId('centered-message');

            // Cancelling stops the duplication
            await chooseViewAction(page, 'Activiteit dupliceren');
            await expect(dialog).toContainText('Wachtlijst wordt niet gekopieerd');
            await page.getByTestId('centered-message-button').filter({ hasText: 'Annuleren' }).click();
            await expect(dialog).toHaveCount(0);
            await expect(page.locator('div.popup.focused')).toHaveCount(0);

            // Continuing duplicates the event without a waiting list
            await chooseViewAction(page, 'Activiteit dupliceren');
            await expect(dialog).toContainText('Wachtlijst wordt niet gekopieerd');
            await page.getByTestId('centered-message-button').filter({ hasText: 'Verdergaan zonder wachtlijst' }).click();

            const { duplicateGroup } = await saveDuplicate(page, scenario);
            expect(duplicateGroup.waitingListId).toBeNull();
            expect(duplicateGroup.settings.waitingListType).toBe(expectedType);
            expect((await Group.getByID(scenario.group.id))!.waitingListId).toBe(scenario.waitingList.id);
        });
    }
});

test.describe('Event cover photo', () => {
    const password = 'testAbc123456';

    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    test('the title stays large when the event has a cover photo', async ({ page, pages }) => {
        TestUtils.setPermanentEnvironment('userMode', 'platform');

        const runId = `${WorkerData.id}-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
        const organizationUri = `cover-photo-organization-${runId}`;
        const email = `cover-photo-${runId}@test.be`;

        const organization = await new OrganizationFactory({
            name: `Cover Photo Organization ${runId}`,
            uri: organizationUri,
        }).create();

        const user = await new UserFactory({
            email,
            password,
            organization,
            permissions: Permissions.create({
                level: PermissionLevel.Full,
            }),
        }).create();
        await SessionService.createSession(user);

        const eventName = `Cover photo event ${runId}`;
        const startDate = new Date();
        startDate.setDate(startDate.getDate() + 1);
        const photo = new File({ id: 'cover-photo', server: 'https://files.example.com', path: 'cover-photo.jpg', size: 1000 });

        await new EventFactory({
            organization,
            name: eventName,
            startDate,
            endDate: new Date(startDate.getTime() + 2 * 60 * 60 * 1000),
            meta: EventMeta.create({
                visible: true,
                coverPhoto: Image.create({
                    source: photo,
                    resolutions: [new Resolution({ file: photo, width: 1200, height: 600 })],
                }),
            }),
        }).create();

        await pages.dashboard.login({ organizationUri, email, password });
        await pages.dashboard.openTab(DashboardTab.Events);
        await eventRow(page, eventName).click();

        const view = page.locator('.event-overview:visible');
        await expect(view.locator('.style-cover-photo')).toBeVisible();
        await expect(view.locator('h1.larger')).toHaveCSS('font-size', '28px');
    });
});

test.describe('Event languages', () => {
    // The browser is English, and English is available in this test
    test.use({ locale: 'nl-BE' });

    const password = 'testAbc123456';

    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    async function openNewEvent(page: Page, pages: Pages, options: { name: string; meta?: EventMeta }) {
        TestUtils.setPermanentEnvironment('userMode', 'platform');
        TestUtils.setPermanentEnvironment('locales', { BE: [Language.Dutch, Language.French, Language.English] });

        const runId = `${WorkerData.id}-${Date.now()}`;
        const organizationUri = `event-languages-${runId}`;
        const email = `event-languages-${runId}@test.be`;
        const organization = await new OrganizationFactory({ uri: organizationUri }).create();
        await new UserFactory({
            email,
            password,
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        const startDate = new Date();
        startDate.setDate(startDate.getDate() + 1);
        const event = await new EventFactory({
            organization,
            ...options,
            startDate,
            endDate: new Date(startDate.getTime() + 2 * 60 * 60 * 1000),
        }).create();

        await pages.dashboard.login({ organizationUri, email, password });
        await pages.dashboard.openTab(DashboardTab.Events);
        await eventRow(page, options.name).click();
        return event;
    }

    async function openGeneralSettings(page: Page) {
        await page.locator('.event-overview:visible .st-list-item').filter({ has: page.getByRole('heading', { name: 'Algemeen', exact: true }) }).click();
    }

    async function chooseLanguages(page: Page, box: Locator, ...languages: string[]) {
        // The menu closes after every choice
        for (const language of languages) {
            await box.locator('button.translate').click();
            await page.getByTestId('context-menu-item').filter({ hasText: language }).click();
            await expect(page.getByTestId('context-menu-item')).toHaveCount(0);
        }
    }

    async function save(page: Page) {
        await page.getByTestId('save-view').getByTestId('save-button').click();
        await expect(page.getByTestId('save-view')).toHaveCount(0);
    }

    test('a language can be added to and removed from the name', async ({ page, pages }) => {
        const event = await openNewEvent(page, pages, { name: 'Zomerkamp' });
        const box = page.getByTestId('save-view').locator('.st-input-box').filter({ hasText: 'Naam' }).first();
        const names = box.locator('.style-input-list input');
        const storedName = async () => (await Event.getByID(event.id))!.name.translations;

        await openGeneralSettings(page);
        await expect(names).toHaveCount(1);
        await chooseLanguages(page, box, 'Nederlands', 'Frans', 'Engels');
        await expect(names).toHaveCount(3);
        await names.nth(1).pressSequentially("Camp d'été");
        await names.nth(2).pressSequentially('Summer camp');
        await save(page);
        expect(await storedName()).toEqual({ nl: 'Zomerkamp', fr: "Camp d'été", en: 'Summer camp' });

        // Two languages are left, so the name stays translated
        await openGeneralSettings(page);
        await expect(names).toHaveCount(3);
        await chooseLanguages(page, box, 'Frans');
        await expect(names).toHaveCount(2);
        await save(page);
        expect(await storedName()).toEqual({ nl: 'Zomerkamp', en: 'Summer camp' });
    });

    test('a language can be added to and removed from the description', async ({ page, pages }) => {
        const event = await openNewEvent(page, pages, {
            name: 'Zomerkamp',
            meta: EventMeta.create({
                description: TranslatedRichText.create(RichText.create({ html: '<p>Welkom</p>', text: 'Welkom' })),
            }),
        });
        const editors = page.getByTestId('save-view').locator('.t-wysiwyg-text-input .ProseMirror');
        const box = page.getByTestId('save-view').locator('.st-input-box').filter({ has: page.locator('.t-wysiwyg-text-input') });
        const storedTexts = async () => {
            const { description } = (await Event.getByID(event.id))!.meta;
            return Object.fromEntries(description.languages.map(language => [language, description.getIfExists(language)!.text]));
        };

        await openGeneralSettings(page);
        await expect(editors).toHaveText(['Welkom']);
        await chooseLanguages(page, box, 'Nederlands', 'Frans', 'Engels');
        await expect(editors).toHaveCount(3);
        await editors.nth(1).fill('Bienvenue');
        await editors.nth(2).fill('Welcome');
        await save(page);
        expect(await storedTexts()).toEqual({ nl: 'Welkom', fr: 'Bienvenue', en: 'Welcome' });

        // Again without a reload: this uses the answer of the first save
        await openGeneralSettings(page);
        await expect(editors).toHaveText(['Welkom', 'Bienvenue', 'Welcome']);
        await chooseLanguages(page, box, 'Frans');
        await page.getByTestId('centered-message-button').filter({ hasText: 'Verwijderen' }).click();
        await expect(editors).toHaveText(['Welkom', 'Welcome']);
        await save(page);
        expect(await storedTexts()).toEqual({ nl: 'Welkom', en: 'Welcome' });
    });
});
