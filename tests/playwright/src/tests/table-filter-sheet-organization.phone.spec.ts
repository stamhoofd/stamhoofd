// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { GroupService } from '@stamhoofd/backend/services/GroupService';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import type { Organization, User } from '@stamhoofd/models';
import { GroupFactory, MemberFactory, OrganizationFactory, Platform, RegistrationFactory, UserFactory } from '@stamhoofd/models';
import { Address, appToUri, GroupType, MemberDetails, Permissions, STPackageBundle, Token as TokenStruct, TranslatedString, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { Country } from '@stamhoofd/types/Country';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { WorkerData } from '../helpers/index.js';

/**
 * On a phone a table shows no filter pills, only a dot on its filter button. The filter button opens the active filters
 * in a bottom sheet, where filters are added, edited and removed.
 */
test.describe('Filters of a table in a bottom sheet on a phone @filter-pills', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    async function seed(): Promise<{ organization: Organization; user: User }> {
        const runId = `${WorkerData.id}-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
        const organization = await new OrganizationFactory({
            name: `Filter Sheet ${runId}`,
            uri: `filter-sheet-${runId}`,
            packages: [STPackageBundle.Members],
        }).create();
        await STPackageService.updateOrganizationPackages(organization.id);

        const members = [
            { firstName: 'Jan', lastName: 'Peeters', street: 'Kerkstraat', group: 'Kapoenen' },
            { firstName: 'Piet', lastName: 'Peeters', street: 'Dorpstraat', group: 'Kapoenen' },
            { firstName: 'An', lastName: 'Peeters', street: 'Kerkstraat', group: 'Welpen' },
            { firstName: 'Jan', lastName: 'Janssens', street: 'Kerkstraat', group: null },
        ];
        const groups = new Map<string, Awaited<ReturnType<GroupFactory['create']>>>();
        for (const name of ['Kapoenen', 'Welpen']) {
            groups.set(name, await new GroupFactory({ organization, name: new TranslatedString(name) }).create());
        }
        await new GroupFactory({ organization, type: GroupType.WaitingList, name: new TranslatedString('Wachtlijst Kapoenen') }).create();
        for (const { firstName, lastName, street, group } of members) {
            const member = await new MemberFactory({
                organization,
                details: MemberDetails.create({
                    firstName,
                    lastName,
                    address: Address.create({ street, number: '1', postalCode: '9000', city: 'Gent', country: Country.Belgium }),
                }),
                generateData: false,
            }).create();
            if (group) {
                await new RegistrationFactory({ member, group: groups.get(group)! }).create();
            }
        }
        for (const group of groups.values()) {
            await GroupService.refreshOccupancy(group);
            await group.save();
        }

        const user = await new UserFactory({
            firstName: 'Filter',
            lastName: 'Admin',
            email: `filter-sheet-${runId}@test.be`,
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        return { organization, user };
    }

    async function openAllMembers(page: Page, { organization, user }: { organization: Organization; user: User }) {
        const token = await SessionService.createSession(user);
        const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));
        await page.addInitScript(({ organizationId, tokenString }) => {
            window.localStorage.setItem('token-' + organizationId, tokenString);
        }, { organizationId: organization.id, tokenString });

        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}`);
        const membersMenu = page.getByTestId('members-menu');
        await membersMenu.locator('button.menu-button', { hasText: 'Meer' }).click();
        await page.getByTestId('context-menu-item-title').filter({ hasText: 'Alle leden (alle werkjaren)' }).click();
    }

    test('drags the display menu by touch without moving it when scrolling the fields @extra-webkit', async ({ page, browserName }) => {
        test.setTimeout(90_000);
        const platform = await Platform.getForEditing();
        const flags = platform.config.featureFlags;
        platform.config.featureFlags = [...flags, 'table-list-view'];
        await platform.save();
        try {
            await page.setViewportSize({ width: 390, height: 480 });
            await openAllMembers(page, await seed());
            const trigger = page.getByRole('button', { name: 'Weergave', exact: true });
            await trigger.tap();
            const sheet = page.getByRole('dialog', { name: 'Weergave' });
            const handle = sheet.getByTestId('sheet-handle');
            await expect(handle).toBeVisible();
            const top = () => handle.evaluate(element => element.getBoundingClientRect().top);
            const initial = await top();
            const touch = (type: string, distance: number, pointerId = 1) => (pointerId === 1 ? handle : sheet).dispatchEvent(type, {
                pointerType: 'touch', pointerId, isPrimary: pointerId === 1,
                clientX: 195, clientY: initial + 2 + distance, button: 0,
            });

            await touch('pointerdown', 0);
            await touch('pointermove', 40);
            // The first 8 px determine the direction of the gesture.
            await expect.poll(top).toBeCloseTo(initial + 32);
            await touch('pointermove', 10);
            await touch('pointerup', 10);
            await expect.poll(top).toBeCloseTo(initial);

            for (const cancel of ['pointercancel', 'lostpointercapture', 'second finger']) {
                await touch('pointerdown', 0);
                await touch('pointermove', 200);
                await expect.poll(top).toBeGreaterThan(initial + 100);
                if (cancel !== 'second finger') {
                    await touch(cancel, 200);
                } else {
                    await touch('pointerdown', 0, 2);
                    await touch('pointerup', 0, 2);
                    await touch('pointerup', 200);
                }
                await expect.poll(top).toBeCloseTo(initial);
            }

            // The spring can pass through its starting position before it has settled.
            await page.keyboard.press('Escape');
            await expect(sheet).toHaveCount(0);
            await trigger.tap();
            await expect(handle).toBeVisible();
            const fields = sheet.getByRole('listbox');
            const scrollTop = () => fields.evaluate(element => element.parentElement!.scrollTop);
            if (browserName === 'chromium') {
                // Use native touch input so preventing the browser's scroll would fail the test.
                const client = await page.context().newCDPSession(page);
                const { x, y } = await fields.evaluate((element) => {
                    const bounds = element.parentElement!.getBoundingClientRect();
                    return { x: bounds.left + bounds.width / 2, y: bounds.bottom - 35 };
                });
                const before = await scrollTop();
                try {
                    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
                    for (const distance of [25, 50, 75, 100, 125]) {
                        await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - distance }] });
                    }
                    await expect.poll(scrollTop).toBeGreaterThan(before);
                    expect(await top()).toBeCloseTo(initial);
                } finally {
                    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
                    await client.detach();
                }
            } else {
                await fields.getByRole('option').last().scrollIntoViewIfNeeded();
                await expect.poll(scrollTop).toBeGreaterThan(0);
            }
            expect(await top()).toBeCloseTo(initial);
            const birthday = fields.getByRole('option', { name: 'Geboortedatum', exact: true });
            await birthday.tap();
            await expect(birthday).toHaveAttribute('aria-checked', 'true');
            if (browserName === 'chromium') {
                const client = await page.context().newCDPSession(page);
                const bounds = (await handle.boundingBox())!;
                const x = bounds.x + bounds.width / 2;
                const y = bounds.y + bounds.height / 2;
                try {
                    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
                    // Move beyond the handle to exercise the browser's implicit touch capture.
                    for (const distance of [30, 75, 140, 220]) {
                        await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + distance }] });
                    }
                    // Finish the drag with the finger still on the handle. A fast fling can consume
                    // the next tap in Chromium, even when the dialog is already gone.
                    await expect.poll(top).toBeCloseTo(initial + 212);
                    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + 219 }] });
                    await expect.poll(top).toBeCloseTo(initial + 211);
                } finally {
                    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
                    await client.detach();
                }
            } else {
                await touch('pointerdown', 0);
                await touch('pointermove', 220);
                await touch('pointerup', 220);
            }
            await expect(sheet).toHaveCount(0);
            await expect(trigger).toBeFocused();
            // The dialog has left the DOM. Wait for the browser to paint the table again before tapping it.
            expect(await trigger.evaluate(element => new Promise<boolean>((resolve) => {
                requestAnimationFrame(() => requestAnimationFrame(() => {
                    const rect = element.getBoundingClientRect();
                    resolve(element.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)));
                }));
            }))).toBe(true);
            await trigger.tap();
            await expect(trigger).toHaveAttribute('aria-expanded', 'true');
            await expect(birthday).toHaveAttribute('aria-checked', 'true');
            await page.emulateMedia({ reducedMotion: 'reduce' });
            await touch('pointerdown', 0);
            await touch('pointermove', 200);
            await expect.poll(top).toBeGreaterThan(initial + 100);
            await touch('pointercancel', 200);
            expect(await sheet.evaluate(element => element.style.transform)).toBe('');
            expect(await top()).toBeCloseTo(initial);
            await touch('pointerdown', 0);
            await touch('pointermove', 220);
            const stillOpen = await handle.evaluate(async (element, start) => {
                const dialog = element.closest('dialog')!;
                element.dispatchEvent(new PointerEvent('pointerup', {
                    bubbles: true, pointerType: 'touch', pointerId: 1, isPrimary: true,
                    clientX: 195, clientY: start + 222, button: 0,
                }));
                // Flush the Vue update without allowing a frame for the release animation.
                await Promise.resolve();
                return dialog.isConnected && dialog.open;
            }, initial);
            expect(stillOpen).toBe(false);
            await expect(trigger).toBeFocused();
        } finally {
            platform.config.featureFlags = flags;
            await platform.save();
        }
    });

    test('opens the filter list without active filters, and adds, edits and removes filters in the bottom sheet @extra-chromium', async ({ page }) => {
        test.setTimeout(90_000);
        await openAllMembers(page, await seed());

        const count = page.locator('.title-suffix');
        await expect(count).toHaveText('4');

        const filterButton = page.locator('.input-with-buttons button:has(.icon.filter)');
        const dot = filterButton.locator('.icon.dot');
        await expect(dot).toHaveCount(0);

        // Without active filters, the filter button opens the list of filters right away. Closing it adds nothing.
        const sheet = page.getByRole('dialog');
        const filterList = sheet.getByRole('combobox', { name: 'Filter op…' });
        const activeFilters = sheet.getByRole('group', { name: 'Filters' });
        await filterButton.click();
        await expect(filterList).toBeVisible();
        await expect(activeFilters).toHaveCount(0);
        await page.goBack();
        await expect(sheet).toHaveCount(0);
        await expect(dot).toHaveCount(0);

        // A tick changes the table right away, without Toepassen. Back shows the active filters with the new pill.
        const pills = sheet.getByTestId('filter-pill');
        await filterButton.click();
        await sheet.getByRole('option', { name: 'Leeftijdsgroep', exact: true }).click();
        await sheet.getByRole('option', { name: /Kapoenen/ }).click();
        await expect(sheet.getByRole('option', { name: /Kapoenen/ })).toHaveAttribute('aria-checked', 'true');
        await expect(count).toHaveText('2 van 4');
        await expect(sheet.getByRole('button', { name: 'Toepassen' })).toHaveCount(0);
        await sheet.getByRole('button', { name: 'Terug' }).click();

        await expect(activeFilters).toBeVisible();
        await expect(pills).toHaveText([/Leeftijdsgroep\s*is\s*Kapoenen/]);
        await expect(count).toHaveText('2 van 4');

        // The active filters replaced the list and the editor: back in the browser closes the sheet
        await page.goBack();
        await expect(sheet).toHaveCount(0);
        await expect(count).toHaveText('2 van 4');
        await filterButton.click();
        await expect(activeFilters).toBeVisible();
        await expect(pills).toHaveText([/Leeftijdsgroep\s*is\s*Kapoenen/]);

        await sheet.getByRole('button', { name: 'Filter', exact: true }).click();
        await sheet.getByRole('option', { name: 'Straatnaam', exact: true }).click();
        await sheet.getByTestId('menu-field').fill('Kerkstraat');
        await sheet.getByRole('button', { name: 'Toepassen' }).click();

        await expect(pills).toHaveText([/Leeftijdsgroep\s*is\s*Kapoenen/, /Straatnaam\s*bevat\s*Kerkstraat/]);
        await expect(count).toHaveText('1 van 4');

        // The value of a pill opens the editor of its filter. The name is only text.
        await expect(pills.nth(0).getByRole('button', { name: 'Leeftijdsgroep', exact: true })).toHaveCount(0);
        await pills.nth(0).getByRole('button', { name: 'Kapoenen', exact: true }).click();
        await sheet.getByRole('option', { name: /Welpen/ }).click();
        await expect(count).toHaveText('2 van 4');
        await sheet.getByRole('button', { name: 'Terug' }).click();
        await expect(pills.nth(0)).toHaveText(/Leeftijdsgroep\s*is\s*Kapoenen, Welpen/);
        // The icon and the initials of the groups stay visible; the text is cut off within the pill and the screen
        const valueButton = pills.nth(0).getByRole('button', { name: 'Kapoenen, Welpen', exact: true });
        await expect(pills.nth(0).locator('.name-segment .pill-icon')).toBeVisible();
        await expect(valueButton.locator('.value-prefix .st-thumbnail')).toHaveCount(2);
        await expect(valueButton.locator('.value-prefix')).toBeVisible();
        // Measured in one frame, after the sheet has slid back
        await expect.poll(() => pills.nth(0).evaluate((pill) => {
            const right = pill.getBoundingClientRect().right;
            return right <= window.innerWidth && [...pill.querySelectorAll('.text')].every(text => text.getBoundingClientRect().right <= right);
        })).toBe(true);

        // Ticking in a pill and tapping next to the sheet keeps the tick
        await pills.nth(0).getByRole('button', { name: 'Kapoenen, Welpen', exact: true }).click();
        await sheet.getByRole('option', { name: /Kapoenen/ }).click();
        await expect(count).toHaveText('1 van 4');
        await page.getByTestId('bottom-sheet-backdrop').click({ position: { x: 20, y: 20 } });
        await expect(sheet).toHaveCount(0);
        await filterButton.click();
        await expect(pills.nth(0)).toHaveText(/Leeftijdsgroep\s*is\s*Welpen/);
        await expect(count).toHaveText('1 van 4');
        await sheet.getByRole('button', { name: 'Leeftijdsgroep verwijderen' }).click();
        await sheet.getByRole('button', { name: 'Filter', exact: true }).click();
        await sheet.getByRole('option', { name: 'Leeftijdsgroep', exact: true }).click();
        await sheet.getByRole('option', { name: /Kapoenen/ }).click();
        await sheet.getByRole('option', { name: /Welpen/ }).click();
        await sheet.getByRole('button', { name: 'Terug' }).click();
        await expect(pills).toHaveText([/Straatnaam\s*bevat\s*Kerkstraat/, /Leeftijdsgroep\s*is\s*Kapoenen, Welpen/]);
        await expect(count).toHaveText('2 van 4');

        await sheet.getByRole('button', { name: 'Straatnaam verwijderen' }).click();
        await expect(pills).toHaveCount(1);
        await expect(count).toHaveText('3 van 4');

        // Done: a tap next to the sheet closes it. The table shows the dot instead of pills.
        await page.getByTestId('bottom-sheet-backdrop').click({ position: { x: 20, y: 20 } });
        await expect(sheet).toHaveCount(0);
        await expect(dot).toHaveCount(1);
        await expect(page.getByTestId('filter-pill')).toHaveCount(0);
        // The dot sits on the top right corner of the filter icon
        const icon = (await filterButton.locator('.icon.filter').boundingBox())!;
        const dotBox = (await dot.boundingBox())!;
        expect(dotBox.x + dotBox.width / 2).toBeGreaterThan(icon.x + icon.width / 2);
        expect(dotBox.x + dotBox.width / 2).toBeLessThanOrEqual(icon.x + icon.width);
        expect(dotBox.y + dotBox.height / 2).toBeLessThan(icon.y + icon.height / 2);

        // With active filters, the filter button opens them. Wissen keeps the empty list of active filters.
        await filterButton.click();
        await expect(pills).toHaveCount(1);
        await sheet.getByRole('button', { name: 'Wissen' }).click();
        await expect(pills).toHaveCount(0);
        await expect(count).toHaveText('4');
        await expect(activeFilters).toBeVisible();
        await expect(sheet.getByRole('button', { name: 'Filter', exact: true })).toBeVisible();
    });

    test('shows the choices of a filter as large touch targets, without a highlighted row @extra', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await openAllMembers(page, await seed());

        const sheet = page.getByRole('dialog');
        await page.locator('.input-with-buttons button:has(.icon.filter)').tap();
        await sheet.getByRole('option', { name: 'Leeftijdsgroep', exact: true }).tap();

        const options = sheet.getByRole('listbox', { name: 'Leeftijdsgroep' }).getByRole('option');
        await expect(options.filter({ hasText: 'Kapoenen' })).toBeVisible();
        // The keyboard highlight only shows after a key, like :focus-visible
        await expect(sheet.locator('.st-menu-item[data-active]')).toHaveCount(0);
        const heights = await options.evaluateAll(rows => rows.map(row => row.getBoundingClientRect().height));
        expect(heights.length).toBeGreaterThan(1);
        for (const height of heights) {
            expect(height).toBeGreaterThanOrEqual(44);
        }

        // A tap ticks the row without highlighting it
        const kapoenen = options.filter({ hasText: 'Kapoenen' });
        await kapoenen.tap();
        await expect(kapoenen).toHaveAttribute('aria-checked', 'true');
        await expect(sheet.locator('.st-menu-item[data-active]')).toHaveCount(0);
    });

    test('names the waiting lists after their group, with the initials of the group @extra', async ({ page }) => {
        await openAllMembers(page, await seed());

        const sheet = page.getByRole('dialog');
        await page.locator('.input-with-buttons button:has(.icon.filter)').click();
        await sheet.getByRole('option', { name: 'Wachtlijst', exact: true }).click();

        const option = sheet.getByRole('option', { name: /Kapoenen/ });
        await expect(option).toHaveText(/^\s*Kapoenen\s*\d*$/);
        await expect(option.locator('.initials')).toHaveAttribute('data-initials', 'K');
    });

    test('builds a filter group (en/of) in the bottom sheet: back from a condition comes back to the group, back from the group to the filters @extra', async ({ page }) => {
        test.setTimeout(90_000);
        await openAllMembers(page, await seed());

        const count = page.locator('.title-suffix');
        await expect(count).toHaveText('4');

        // Without active filters, the filter button opens the list of filters right away
        await page.locator('.input-with-buttons button:has(.icon.filter)').click();
        const sheet = page.getByRole('dialog');
        await sheet.getByRole('option', { name: 'Filtergroep (en/of)' }).click();

        // The group starts empty, with only + Filter
        const group = sheet.getByRole('group', { name: 'Filtergroep' });
        await expect(sheet.getByRole('heading', { name: 'Filtergroep' })).toBeVisible();
        const conditions = group.getByTestId('condition-pill');
        await expect(conditions).toHaveCount(0);
        const toepassen = sheet.getByRole('button', { name: 'Toepassen' });
        const back = sheet.getByRole('button', { name: 'Terug' });

        // A tick is in the table right away, and back comes back to the group
        await group.getByRole('button', { name: 'Filter', exact: true }).click();
        await sheet.getByRole('listbox', { name: 'Filtergroep' }).getByRole('option', { name: 'Leeftijdsgroep', exact: true }).click();
        await sheet.getByRole('option', { name: /Welpen/ }).click();
        await expect(count).toHaveText('1 van 4');
        await expect(toepassen).toHaveCount(0);
        await back.click();
        await expect(conditions).toHaveText([/Leeftijdsgroep\s*is\s*Welpen/]);

        // A text filter keeps Toepassen
        await group.getByRole('button', { name: 'Filter', exact: true }).click();
        await sheet.getByRole('listbox', { name: 'Filtergroep' }).getByRole('option', { name: 'Straatnaam', exact: true }).click();
        await sheet.getByTestId('menu-field').fill('Dorpstraat');
        await toepassen.click();
        await expect(conditions).toHaveText([/Leeftijdsgroep\s*is\s*Welpen/, /Straatnaam\s*bevat\s*Dorpstraat/]);
        await expect(group.getByRole('combobox', { name: 'Combineer de voorwaarden met' })).toHaveValue('or');

        // The group itself has no Toepassen: back shows the active filters
        await expect(toepassen).toHaveCount(0);
        await back.click();
        await expect(sheet.getByRole('group', { name: 'Filters' })).toBeVisible();
        await expect(sheet.getByTestId('filter-pill')).toHaveText([/Leeftijdsgroep is Welpen of Straatnaam bevat Dorpstraat/]);
        await expect(count).toHaveText('2 van 4');
    });
});
