// test should always be imported first
import { setup, test } from '../test-fixtures/platform.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { EmailTemplateFactory, EventFactory, EventNotification, EventNotificationFactory, EventNotificationTypeFactory, OrganizationFactory, Platform } from '@stamhoofd/models';
import { appToUri, EmailTemplateType, EventNotificationStatus, Permissions, PermissionsResourceKey, ResourcePermissions, UserPermissions } from '@stamhoofd/structures';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { WorkerData } from '../helpers/index.js';

test.describe('Reviewing event notifications', () => {
    test.beforeAll(async () => {
        const user = WorkerData.user;
        user.permissions = UserPermissions.create({
            globalPermissions: Permissions.create({
                level: PermissionLevel.Full,
                resources: new Map([[
                    PermissionsResourceType.OrganizationTags,
                    new Map([[PermissionsResourceKey.All, ResourcePermissions.create({ accessRights: [AccessRight.OrganizationEventNotificationReviewer] })]]),
                ]]),
            }),
        });
        await user.save();

        const platform = await Platform.getForEditing();
        platform.config.featureFlags = ['event-notifications'];
        await platform.save();

        await new EmailTemplateFactory({ type: EmailTemplateType.EventNotificationAccepted }).create();
    });

    test.afterAll(async () => {
        await WorkerData.resetDatabase();
    });

    async function openNotification(page: Page, status: EventNotificationStatus) {
        const organization = await new OrganizationFactory({ name: `Kampgroep ${status}` }).create();
        const type = await new EventNotificationTypeFactory({ title: 'Kampmelding' }).create();
        const event = await new EventFactory({ organization, startDate: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000), endDate: new Date(Date.now() + 12 * 24 * 60 * 60 * 1000) }).create();
        const notification = await new EventNotificationFactory({ organization, typeId: type.id, events: [event], status }).create();

        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('admin')}/kampmeldingen/${notification.id}`);
        const view = page.locator('.st-view:visible').filter({ has: page.locator('main h1').filter({ hasText: 'Kampmelding' }) });
        await expect(view).toBeVisible({ timeout: 20_000 });
        return { view, notification };
    }

    test('a submitted notification is approved from the review menu', async ({ page }) => {
        const { view, notification } = await openNotification(page, EventNotificationStatus.Pending);
        await expect(view.getByTestId('change-status')).toHaveCount(0);

        await view.getByTestId('review-notification').click();
        await expect(page.getByTestId('context-menu-item-title')).toHaveText(['Goedkeuren', 'Voorlopig goedkeuren', 'Afkeuren', 'Terug naar klad']);
        await page.getByTestId('context-menu-item-title').filter({ hasText: /^\s*Goedkeuren\s*$/ }).click();
        await page.getByRole('button', { name: 'Ja, goedkeuren' }).click();

        await expect(view.getByText('Goedgekeurd')).toBeVisible();
        await expect(view.getByTestId('review-notification')).toHaveCount(0);
        expect((await EventNotification.getByID(notification.id))!.status).toBe(EventNotificationStatus.Accepted);
    });

    test('a rejected notification changes its status next to the status', async ({ page }) => {
        const { view, notification } = await openNotification(page, EventNotificationStatus.Rejected);
        await expect(view.getByTestId('review-notification')).toHaveCount(0);
        // Submitting again is up to the organization
        await expect(view.getByRole('button', { name: 'Opnieuw indienen' })).toHaveCount(0);

        await view.getByTestId('change-status').click();
        await page.getByTestId('context-menu-item-title').filter({ hasText: /^\s*Goedgekeurd\s*$/ }).click();
        await page.getByRole('button', { name: 'Ja, goedkeuren' }).click();

        await expect(view.getByText('Goedgekeurd')).toBeVisible();
        expect((await EventNotification.getByID(notification.id))!.status).toBe(EventNotificationStatus.Accepted);
    });

    test('a draft shows the menu at the top and the button to submit it at the bottom', async ({ page }) => {
        const { view } = await openNotification(page, EventNotificationStatus.Draft);
        await expect(view.locator('.st-toolbar').getByRole('button', { name: 'Indienen' })).toBeVisible();
        await expect(view.locator('.st-navigation-bar').getByTestId('view-actions-more')).toBeVisible();
        await expect(view.getByTestId('view-actions-more')).toHaveCount(1);
    });
});
