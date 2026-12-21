// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { AuditLog, EventFactory, GroupFactory, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { AuditLogReplacement, AuditLogType, EventMeta, Permissions, STPackageBundle, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { DashboardTab, WorkerData } from '../helpers/index.js';

/**
 * On a phone, lists with a filter button (events, audit log) show no filter pills, only a dot on the filter button,
 * which opens the filters in a bottom sheet, like a table.
 */

/** Closes the bottom sheet with a tap next to it. */
async function closeBottomSheet(page: Page) {
    await page.getByTestId('bottom-sheet-backdrop').click({ position: { x: 20, y: 20 } });
    await expect(page.getByRole('dialog')).toHaveCount(0);
}

test.describe('Filters of the events in a bottom sheet on a phone @filter-pills @extra-chromium', () => {
    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    test('opens the filter list without active filters, and shows a dot instead of pills after a tick', async ({ page, pages }) => {
        test.setTimeout(90_000);
        TestUtils.setPermanentEnvironment('userMode', 'platform');
        const runId = `${WorkerData.id}-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
        const organization = await new OrganizationFactory({ name: `Events Organization ${runId}`, uri: `events-phone-${runId}` }).create();
        const password = 'testAbc123456';
        const email = `events-phone-${runId}@test.be`;
        await new UserFactory({
            email,
            password,
            organization,
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        const startDate = new Date();
        startDate.setDate(startDate.getDate() + 1);
        startDate.setHours(10, 0, 0, 0);
        const endDate = new Date(startDate);
        endDate.setHours(12, 0, 0, 0);
        const ownEvent = `Own event ${runId}`;
        const nationalEvent = `National event ${runId}`;
        await new EventFactory({ organization, name: ownEvent, startDate, endDate, meta: EventMeta.create({ visible: true }) }).create();
        await new EventFactory({ group: await new GroupFactory({ organization }).create(), name: nationalEvent, startDate, endDate, meta: EventMeta.create({ visible: true }) }).create();

        await pages.dashboard.login({ organizationUri: organization.uri, email, password });
        await pages.dashboard.openTab(DashboardTab.Events);

        const main = page.locator('#settings-view');
        await expect(main.getByText(ownEvent, { exact: true })).toBeVisible();
        await expect(main.getByText(nationalEvent, { exact: true })).toBeVisible();
        const filterButton = main.getByRole('button', { name: 'Filter', exact: true });
        const dot = main.getByTestId('filter-active');
        await expect(dot).toHaveCount(0);

        // Without active filters, the filter button opens the list of filters right away
        const sheet = page.getByRole('dialog');
        await filterButton.click();
        await expect(sheet.getByRole('combobox', { name: 'Filter op…' })).toBeVisible();
        await sheet.getByRole('option', { name: 'Lokale groep', exact: true }).click();
        // A tick applies right away. Back shows the active filters with the new pill.
        await sheet.getByRole('option', { name: /Events Organization/ }).click();
        await expect(sheet.getByRole('button', { name: 'Toepassen' })).toHaveCount(0);
        await sheet.getByRole('button', { name: 'Terug' }).click();

        await expect(sheet.getByRole('group', { name: 'Filters', exact: true }).getByTestId('filter-pill')).toHaveText([/Lokale groep\s*is\s*Events Organization/]);
        await closeBottomSheet(page);

        await expect(dot).toHaveCount(1);
        await expect(main.getByTestId('filter-pill')).toHaveCount(0);
        await expect(main.getByText(ownEvent, { exact: true })).toBeVisible();
        await expect(main.getByText(nationalEvent, { exact: true })).toHaveCount(0);

        // Without results, the empty state says a filter is active and clears the filter
        await main.getByTestId('search-input').fill('no event has this name');
        await expect(main.getByText(/Geen resultaten met deze filter(?!s)/)).toBeVisible();
        await main.getByRole('button', { name: 'Filter wissen' }).click();
        await expect(dot).toHaveCount(0);
        await expect(main.getByText('Geen activiteiten gevonden')).toBeVisible();
    });
});

test.describe('Filters of the audit log in a bottom sheet on a phone @filter-pills @audit @extra-chromium', () => {
    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    test('adds a category filter in the bottom sheet and shows a dot instead of pills', async ({ page }) => {
        test.setTimeout(90_000);
        TestUtils.setPermanentEnvironment('userMode', 'organization');
        TestUtils.setPermanentEnvironment('singleOrganization', undefined);
        const organization = await new OrganizationFactory({ packages: [STPackageBundle.Members, STPackageBundle.Webshops] }).create();
        await STPackageService.updateOrganizationPackages(organization.id);
        const user = await new UserFactory({ organization, permissions: Permissions.create({ level: PermissionLevel.Full }) }).create();

        const memberAdded = 'Emma Peeters werd aangemaakt';
        const webshopEdited = 'De webshop Spaghettiavond werd gewijzigd';
        const value = (v: string) => AuditLogReplacement.create({ value: v });
        for (const [type, replacements] of [
            [AuditLogType.MemberAdded, { m: value('Emma Peeters') }],
            [AuditLogType.WebshopEdited, { w: value('Spaghettiavond') }],
        ] as const) {
            const log = new AuditLog();
            log.organizationId = organization.id;
            log.type = type;
            log.replacements = new Map(Object.entries(replacements));
            await log.save();
        }

        const token = await SessionService.createSession(user);
        const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));
        await page.addInitScript(({ organizationId, tokenString }) => {
            window.localStorage.setItem('token-' + organizationId, tokenString);
        }, { organizationId: organization.id, tokenString });
        await page.goto(WorkerData.urls.dashboard + '/beheerders/' + organization.uri + '/audit-logs');

        const main = page.locator('#settings-view:visible').filter({ has: page.getByRole('heading', { name: 'Logboek', exact: true }) }).last();
        await expect(main.getByText(memberAdded, { exact: true })).toBeVisible();
        await expect(main.getByText(webshopEdited, { exact: true })).toBeVisible();
        const dot = main.getByTestId('filter-active');
        await expect(dot).toHaveCount(0);

        const sheet = page.getByRole('dialog');
        await main.getByRole('button', { name: 'Filter', exact: true }).click();
        await expect(sheet.getByRole('combobox', { name: 'Filter op…' })).toBeVisible();
        await sheet.getByRole('option', { name: 'Leden', exact: true }).click();
        await sheet.getByRole('option', { name: 'Selecteer alles' }).click();
        await expect(sheet.getByRole('button', { name: 'Toepassen' })).toHaveCount(0);
        await sheet.getByRole('button', { name: 'Terug' }).click();

        await expect(sheet.getByRole('group', { name: 'Filters', exact: true }).getByTestId('filter-pill')).toHaveCount(1);
        await closeBottomSheet(page);

        await expect(dot).toHaveCount(1);
        await expect(main.getByTestId('filter-pill')).toHaveCount(0);
        await expect(main.getByText(memberAdded, { exact: true })).toBeVisible();
        await expect(main.getByText(webshopEdited, { exact: true })).toHaveCount(0);
    });
});
