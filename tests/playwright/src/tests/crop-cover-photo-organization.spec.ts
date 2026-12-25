// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { Event, EventFactory, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { Permissions } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { FakeFileStorage } from '../helpers/FakeFileStorage.js';
import { createPhoto, getImageEditor } from '../helpers/imageEditor.js';
import { DashboardTab, WorkerData } from '../helpers/index.js';

test.describe('Cropping a cover photo', () => {
    const storage = new FakeFileStorage();

    test.beforeAll(async () => {
        TestUtils.setPermanentEnvironment('userMode', 'platform');
        await storage.start();
    });

    test.afterAll(async () => {
        storage.stop();
        await WorkerData.resetDatabase();
    });

    test('the user chooses the format, and can still change it with the separate crop button', async ({ page, pages }) => {
        await storage.route(page);
        const password = 'testAbc123456';
        const email = `cover-${WorkerData.id}@example.com`;
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({ email, password, organization, permissions: Permissions.create({ level: PermissionLevel.Full }) }).create();
        await SessionService.createSession(user);
        const startDate = new Date(Date.now() + 24 * 60 * 60 * 1000);
        const event = await new EventFactory({ organization, name: 'Zomerkamp', startDate, endDate: new Date(startDate.getTime() + 60 * 60 * 1000) }).create();

        await pages.dashboard.login({ organizationUri: organization.uri, email, password });
        await pages.dashboard.openTab(DashboardTab.Events);
        await page.locator('.st-list-item:visible').filter({ hasText: 'Zomerkamp' }).click();
        await page.locator('.st-list-item:visible').filter({ hasText: 'Algemeen' }).click();
        const form = page.getByTestId('save-view').first();
        const editor = getImageEditor(page);
        const crop = form.getByRole('button', { name: 'Bijsnijden' });
        await expect(crop).toHaveCount(0);

        await form.locator('input[type=file]').setInputFiles(await createPhoto(page));
        await expect(editor.frame).toBeVisible();

        // Drag the top edge down to half of the photo
        const box = (await editor.frame.boundingBox())!;
        await page.mouse.move(box.x + box.width / 2, box.y);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
        await page.mouse.up();
        const ratio = async () => {
            const frame = (await editor.frame.boundingBox())!;
            return frame.width / frame.height;
        };
        await expect.poll(ratio).toBeCloseTo(1200 / 450, 1);
        await editor.save.click();
        await expect(editor.view).toHaveCount(0);

        // The photo was picked with another input than the crop button, which still knows the whole photo
        await crop.click();
        await expect(editor.frame).toBeVisible();
        expect(await editor.photoWidth()).toBe(1200);
        expect(await ratio()).toBeCloseTo(1200 / 450, 1);
        await editor.reset.click();
        await expect.poll(ratio).toBeCloseTo(1200 / 900, 1);
        await editor.save.click();
        await expect(editor.view).toHaveCount(0);

        await form.getByTestId('save-button').click();
        await expect.poll(async () => {
            const resolution = (await Event.getByID(event.id))!.meta.coverPhoto?.resolutions[0];
            return resolution ? resolution.width / resolution.height : null;
        }).toBeCloseTo(1200 / 900, 1);
    });
});
