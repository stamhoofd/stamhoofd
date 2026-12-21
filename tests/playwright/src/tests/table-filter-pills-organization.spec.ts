// test should always be imported first
import { test, setup } from '../test-fixtures/base.js';
setup();

// other imports
import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { GroupService } from '@stamhoofd/backend/services/GroupService';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import type { Member, Organization, User } from '@stamhoofd/models';
import { EventFactory, GroupFactory, MemberFactory, OrganizationFactory, RegistrationFactory, RegistrationPeriodFactory, UserFactory } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { Address, appToUri, GroupType, MemberDetails, Permissions, PropertyFilter, STPackageBundle, Token as TokenStruct, TranslatedString, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { Formatter } from '@stamhoofd/utility';
import { Country } from '@stamhoofd/types/Country';
import { WorkerData } from '../helpers/index.js';

test.describe('Active filters as pills below the search bar of a table @filter-pills', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    async function seed(): Promise<{ organization: Organization; user: User; members: Member[] }> {
        const runId = `${WorkerData.id}-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
        const organization = await new OrganizationFactory({
            name: `Filter Pills ${runId}`,
            uri: `filter-pills-${runId}`,
            packages: [STPackageBundle.Members],
        }).create();
        // The age filter needs the birth date of members
        organization.meta.recordsConfiguration.birthDay = PropertyFilter.createDefault();
        await organization.save();
        await STPackageService.updateOrganizationPackages(organization.id);

        // Filters that every members table has, regardless of the settings of the organization
        // Ages are at least a year apart from 7, so a filter on the age gives the same result before and after a birthday
        const members: { firstName: string; lastName: string; street: string; city: string; age: number }[] = [
            { firstName: 'Jan', lastName: 'Peeters', street: 'Kerkstraat', city: 'Gent', age: 10 },
            { firstName: 'Piet', lastName: 'Peeters', street: 'Dorpstraat', city: 'Gent', age: 5 },
            { firstName: 'An', lastName: 'Peeters', street: 'Kerkstraat', city: 'Antwerpen', age: 12 },
            { firstName: 'Jan', lastName: 'Janssens', street: 'Kerkstraat', city: 'Gent', age: 3 },
        ];
        const created: Member[] = [];
        for (const { firstName, lastName, street, city, age } of members) {
            created.push(await new MemberFactory({
                organization,
                details: MemberDetails.create({
                    firstName,
                    lastName,
                    email: `${firstName}@${lastName}.test`.toLowerCase(),
                    address: Address.create({ street, number: '1', postalCode: '9000', city, country: Country.Belgium }),
                    birthDay: new Date(new Date().getFullYear() - age, 5, 15),
                }),
                generateData: false,
            }).create());
        }

        const user = await new UserFactory({
            firstName: 'Filter',
            lastName: 'Admin',
            email: `filter-pills-${runId}@test.be`,
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        return { organization, user, members: created };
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

    /**
     * Closes every sheet and popover. Escape goes back one view at a time and clears a search first.
     */
    async function closeSheets(page: Page) {
        const sheets = page.locator('.positionable-sheet');
        await expect(async () => {
            await page.keyboard.press('Escape');
            await expect(sheets).toHaveCount(0, { timeout: 500 });
        }).toPass();
    }

    /** Creates an age group per name, with a registration of each of its members. */
    async function seedAgeGroups(organization: Organization, groups: Record<string, Member[]>) {
        for (const [name, members] of Object.entries(groups)) {
            const group = await new GroupFactory({ organization, name: new TranslatedString(name) }).create();
            for (const member of members) {
                await new RegistrationFactory({ member, group }).create();
            }
            await GroupService.refreshOccupancy(group);
            await group.save();
        }
    }

    /**
     * Adds a text filter with the compact filter sheet, which the add button of the pills opens too. Applying closes the sheet.
     */
    async function addTextFilter(page: Page, opener: Locator, name: string, text: string) {
        await opener.click();
        const sheet = page.locator('.positionable-sheet');
        await sheet.getByRole('option', { name, exact: true }).click();
        await sheet.getByTestId('menu-field').fill(text);
        await sheet.getByRole('button', { name: 'Toepassen' }).click();
        await expect(sheet).toHaveCount(0);
    }

    test('shows a pill per filter, edits and removes one, and removes all of them with Wissen', async ({ page }) => {
        test.setTimeout(90_000);
        await page.setViewportSize({ width: 1280, height: 900 });
        await openAllMembers(page, await seed());

        const rows = page.getByTestId('table').locator('[data-testid="table-row"]:visible');
        const count = page.locator('.title-suffix');
        await expect(count).toHaveText('4');

        const pills = page.getByTestId('filter-pill');
        const filterButton = page.locator('.input-with-buttons').getByRole('button', { name: 'Filter' });
        const addButton = page.getByRole('button', { name: 'Filter toevoegen' });

        await addTextFilter(page, filterButton, 'Gemeente', 'Gent');
        await expect(pills).toHaveCount(1);
        await expect(count).toHaveText('3 van 4');

        await addTextFilter(page, addButton, 'E-mailadres lid', 'peeters');
        await addTextFilter(page, addButton, 'Straatnaam', 'Kerkstraat');

        await expect(pills).toHaveCount(3);
        await expect(pills.nth(0)).toHaveText(/Gemeente\s*bevat\s*Gent/);
        await expect(pills.nth(1)).toHaveText(/E-mailadres lid\s*bevat\s*peeters/);
        await expect(pills.nth(2)).toHaveText(/Straatnaam\s*bevat\s*Kerkstraat/);
        await expect(count).toHaveText('1 van 4');
        await expect(rows).toHaveCount(1);
        // The pills replace the dot on the filter button, except on small screens
        const dot = page.locator('.input-with-buttons .icon.dot');
        await expect(dot).toHaveCount(0);
        await page.setViewportSize({ width: 700, height: 900 });
        await expect(pills).toHaveCount(0);
        await expect(dot).toHaveCount(1);
        await page.setViewportSize({ width: 1280, height: 900 });
        await expect(pills).toHaveCount(3);

        await page.getByRole('button', { name: 'Straatnaam verwijderen' }).click();
        await expect(pills).toHaveCount(2);
        await expect(count).toHaveText('2 van 4');
        await expect(rows.filter({ hasText: 'Piet Peeters' })).toHaveCount(1);

        // The value of a pill opens its field with the current value, below the value. The name is only text.
        await expect(pills.nth(1).getByRole('button', { name: 'E-mailadres lid', exact: true })).toHaveCount(0);
        const emailValue = pills.nth(1).getByRole('button', { name: 'peeters', exact: true });
        await emailValue.click();
        const sheet = page.locator('.positionable-sheet');
        const field = sheet.getByTestId('menu-field');
        await expect(field).toHaveValue('peeters');
        await expect(emailValue).toHaveAttribute('aria-expanded', 'true');
        await field.fill('janssens');
        await sheet.getByRole('button', { name: 'Toepassen' }).click();
        await expect(sheet).toHaveCount(0);
        await expect(pills.nth(1)).toHaveText(/E-mailadres lid\s*bevat\s*janssens/);
        await expect(count).toHaveText('1 van 4');
        await expect(rows.filter({ hasText: 'Jan Janssens' })).toHaveCount(1);

        await page.getByRole('button', { name: 'Wissen' }).click();
        await expect(pills).toHaveCount(0);
        await expect(count).toHaveText('4');
        await expect(rows).toHaveCount(4);
    });

    test('ticks the values of a choice filter, which updates the table and its pill right away', async ({ page }) => {
        test.setTimeout(90_000);
        await page.setViewportSize({ width: 1280, height: 900 });
        const seeded = await seed();
        const [janPeeters, pietPeeters, anPeeters] = seeded.members;
        await seedAgeGroups(seeded.organization, { Kapoenen: [janPeeters, pietPeeters], Welpen: [anPeeters] });
        await openAllMembers(page, seeded);

        const count = page.locator('.title-suffix');
        await expect(count).toHaveText('4');
        const pills = page.getByTestId('filter-pill');

        await page.locator('.input-with-buttons').getByRole('button', { name: 'Filter' }).click();
        const sheet = page.locator('.positionable-sheet');
        await sheet.getByRole('option', { name: 'Leeftijdsgroep', exact: true }).click();
        await expect(sheet.getByRole('heading', { name: 'Leeftijdsgroep' })).toBeVisible();

        // Each value shows how many members its group has
        const kapoenen = sheet.getByRole('option', { name: /Kapoenen/ });
        const welpen = sheet.getByRole('option', { name: /Welpen/ });
        await expect(kapoenen).toHaveText(/Kapoenen\s*2/);
        await expect(welpen).toHaveText(/Welpen\s*1/);

        // A tick filters the table and adds the pill, without Toepassen
        await kapoenen.click();
        await expect(pills).toHaveText([/Leeftijdsgroep\s*is\s*Kapoenen/]);
        await expect(count).toHaveText('2 van 4');
        await expect(sheet.getByRole('button', { name: 'Toepassen' })).toHaveCount(0);

        const search = sheet.getByRole('combobox', { name: 'Zoeken' });
        await search.fill('wel');
        await expect(kapoenen).toHaveCount(0);
        await welpen.click();
        await expect(pills).toHaveText([/Leeftijdsgroep\s*is\s*Kapoenen, Welpen/]);
        await expect(count).toHaveText('3 van 4');

        // Unticking every value removes the pill
        await search.fill('');
        await kapoenen.click();
        await welpen.click();
        await expect(pills).toHaveCount(0);
        await expect(count).toHaveText('4');

        await welpen.click();
        await sheet.getByRole('button', { name: 'Terug' }).click();
        await expect(sheet.getByRole('combobox', { name: 'Filter op…' })).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(0);
        await expect(pills).toHaveText([/Leeftijdsgroep\s*is\s*Welpen/]);
        await expect(count).toHaveText('1 van 4');

        // The operator of a pill opens its operators, with the current one checked
        const operator = pills.nth(0).getByRole('button', { name: 'is', exact: true });
        await operator.click();
        await expect(operator).toHaveAttribute('aria-expanded', 'true');
        await expect(sheet.getByRole('option', { name: 'is', exact: true })).toHaveAttribute('aria-checked', 'true');
        await sheet.getByRole('option', { name: 'is niet', exact: true }).click();
        await expect(sheet).toHaveCount(0);
        await expect(pills).toHaveText([/Leeftijdsgroep\s*is niet\s*Welpen/]);
        await expect(count).toHaveText('3 van 4');

        // The value of a pill opens the values right away, without a back arrow, and every tick applies
        await pills.nth(0).getByRole('button', { name: 'Welpen', exact: true }).click();
        await expect(sheet.getByRole('heading', { name: 'Leeftijdsgroep' })).toBeVisible();
        await expect(sheet.getByRole('button', { name: 'Terug' })).toHaveCount(0);
        await kapoenen.click();
        await expect(pills).toHaveText([/Leeftijdsgroep\s*is niet\s*Welpen, Kapoenen/]);
        await expect(count).toHaveText('1 van 4');
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(0);
    });

    test('tells events with the same name apart by their date in the compact filter sheet', async ({ page }) => {
        test.setTimeout(90_000);
        await page.setViewportSize({ width: 1280, height: 900 });
        const seeded = await seed();
        const [janPeeters, pietPeeters, anPeeters] = seeded.members;
        const day = 24 * 60 * 60 * 1000;
        const weekends = [
            { startDate: new Date(Date.now() + 10 * day), endDate: new Date(Date.now() + 12 * day), members: [janPeeters] },
            { startDate: new Date(Date.now() + 40 * day), endDate: new Date(Date.now() + 42 * day), members: [pietPeeters, anPeeters] },
        ];
        for (const { startDate, endDate, members } of weekends) {
            const group = await new GroupFactory({ organization: seeded.organization, type: GroupType.EventRegistration, name: new TranslatedString('Weekend') }).create();
            await new EventFactory({ organization: seeded.organization, group, name: 'Weekend', startDate, endDate }).create();
            for (const member of members) {
                await new RegistrationFactory({ member, group }).create();
            }
            await GroupService.refreshOccupancy(group);
            await group.save();
        }
        await openAllMembers(page, seeded);

        const count = page.locator('.title-suffix');
        await expect(count).toHaveText('4');

        await page.locator('.input-with-buttons').getByRole('button', { name: 'Filter' }).click();
        const sheet = page.locator('.positionable-sheet');
        await sheet.getByRole('option', { name: 'Activiteit', exact: true }).click();
        await expect(sheet.getByRole('heading', { name: 'Activiteit' })).toBeVisible();

        // Each row shows the short date range of its event below the name, without Toepassen
        const [first, second] = weekends.map(({ startDate, endDate }) => sheet.getByRole('option', { name: `Weekend ${Formatter.dateRangeShort(startDate, endDate)}` }));
        await expect(first.locator('.description')).toHaveText(Formatter.dateRangeShort(weekends[0].startDate, weekends[0].endDate));
        await expect(second.locator('.description')).toHaveText(Formatter.dateRangeShort(weekends[1].startDate, weekends[1].endDate));
        // Activities never show their number of registrations
        await expect(second.locator('.count')).toHaveCount(0);
        await expect(sheet.getByRole('button', { name: 'Toepassen' })).toHaveCount(0);

        await second.click();
        await expect(page.getByTestId('filter-pill')).toHaveText([/Activiteit\s*is\s*Weekend/]);
        await expect(count).toHaveText('2 van 4');
        await expect(first).toHaveAttribute('aria-checked', 'false');
    });

    test('combines a relation with a filter: Leeftijdsgroep is Jins and has a registration in Givers in an earlier year', async ({ page }) => {
        test.setTimeout(120_000);
        await page.setViewportSize({ width: 1280, height: 900 });
        const seeded = await seed();
        const [janPeeters, pietPeeters, anPeeters] = seeded.members;
        const previousPeriod = await new RegistrationPeriodFactory({
            organization: seeded.organization,
            startDate: new Date(2022, 8, 1, 0, 0, 0, 0),
            endDate: new Date(2023, 7, 31, 23, 59, 59, 999),
        }).create();
        const groups = [
            { name: 'Jins', period: undefined, members: [janPeeters, anPeeters] },
            { name: 'Givers', period: previousPeriod, members: [anPeeters, pietPeeters] },
            { name: 'Verkenners', period: previousPeriod, members: [janPeeters] },
        ];
        for (const { name, period, members } of groups) {
            const group = await new GroupFactory({ organization: seeded.organization, period, name: new TranslatedString(name) }).create();
            for (const member of members) {
                await new RegistrationFactory({ member, group }).create();
            }
        }
        await openAllMembers(page, seeded);

        const rows = page.getByTestId('table').locator('[data-testid="table-row"]:visible');
        const count = page.locator('.title-suffix');
        await expect(count).toHaveText('4');
        const pills = page.getByTestId('filter-pill');
        const sheet = page.locator('.positionable-sheet');

        await page.locator('.input-with-buttons').getByRole('button', { name: 'Filter' }).click();
        await sheet.getByRole('option', { name: 'Leeftijdsgroep', exact: true }).click();
        await sheet.getByRole('option', { name: /Jins/ }).click();
        // Escape goes back to the filters, the next Escape closes the sheet
        await page.keyboard.press('Escape');
        await expect(sheet.getByRole('combobox', { name: 'Filter op…' })).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(0);
        await expect(pills).toHaveText([/Leeftijdsgroep\s*is\s*Jins/]);
        await expect(count).toHaveText('2 van 4');

        // Advanced → a relation slides to its own filters, with the filter group last
        await page.getByRole('button', { name: 'Filter toevoegen' }).click();
        await sheet.getByRole('option', { name: 'Historische inschrijving' }).click();
        await expect(sheet.getByRole('heading', { name: 'Historische inschrijving' })).toBeVisible();
        await expect(sheet.getByRole('option').last()).toHaveText('Filtergroep (en/of)');
        await sheet.getByRole('option', { name: 'Werkjaar', exact: true }).click();
        await sheet.getByRole('option', { name: /2022 - 2023/ }).click();

        // The relation gets its pill with the first condition
        const relation = pills.nth(1);
        await expect(relation).toHaveText(/Heeft\s*historische inschrijving\s*Werkjaar is 2022 - 2023/);
        await expect(count).toHaveText('2 van 4');

        // Escape shows the conditions of the new relation, the next one the filters of the table
        await page.keyboard.press('Escape');
        const newRelation = sheet.getByRole('group', { name: 'Historische inschrijving' });
        await expect(newRelation.getByTestId('condition-pill')).toHaveText([/Werkjaar\s*is\s*2022 - 2023/]);
        await expect(newRelation.getByRole('button', { name: 'Filter', exact: true })).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(sheet.getByRole('combobox', { name: 'Filter op…' })).toBeFocused();
        await closeSheets(page);

        // A click on the conditions opens them in a popover, where + Filter adds the next one
        await relation.getByRole('button', { name: /Werkjaar is/ }).click();
        const conditions = page.getByTestId('condition-pill');
        await expect(conditions).toHaveText([/Werkjaar\s*is\s*2022 - 2023/]);
        await sheet.getByRole('button', { name: 'Filter', exact: true }).click();
        const filterSheet = sheet.last();
        await filterSheet.getByRole('option', { name: 'Inschrijvingsgroep', exact: true }).click();
        // Groups of every period are listed, because the historical registration has no period
        await expect(filterSheet.getByRole('group', { name: 'Werkjaar' }).getByRole('option')).toHaveText('Geen filter');
        await filterSheet.getByRole('option', { name: /Givers/ }).click();

        await expect(conditions).toHaveText([/Werkjaar\s*is\s*2022 - 2023/, /Inschrijvingsgroep\s*is\s*Givers/]);
        await expect(page.getByRole('combobox', { name: 'Combineer de voorwaarden met' })).toHaveValue('and');
        await expect(count).toHaveText('1 van 4');
        await expect(rows).toHaveText([/An Peeters/]);

        await closeSheets(page);
        await expect(pills).toHaveText([/Leeftijdsgroep\s*is\s*Jins/, /Heeft\s*historische inschrijving\s*Werkjaar is 2022 - 2023 en Inschrijvingsgroep is Givers/]);

        // The operator of the relation chooses between “Heeft” and “Heeft geen”
        await relation.getByRole('button', { name: 'Heeft', exact: true }).click();
        await expect(sheet.getByRole('option', { name: 'Heeft', exact: true })).toHaveAttribute('aria-checked', 'true');
        await sheet.getByRole('option', { name: 'Heeft geen' }).click();
        await expect(sheet).toHaveCount(0);
        await expect(relation).toHaveText(/Heeft geen\s*historische inschrijving/);
        await expect(count).toHaveText('1 van 4');
        await expect(rows).toHaveText([/Jan Peeters/]);

        await relation.getByRole('button', { name: 'Heeft geen', exact: true }).click();
        await sheet.getByRole('option', { name: 'Heeft', exact: true }).click();
        await expect(rows).toHaveText([/An Peeters/]);
    });

    test('builds a filter group with three conditions with “of” in the compact filter sheet, without closing it @extra', async ({ page }) => {
        test.setTimeout(120_000);
        await page.setViewportSize({ width: 1280, height: 900 });
        await openAllMembers(page, await seed());

        const rows = page.getByTestId('table').locator('[data-testid="table-row"]:visible');
        const count = page.locator('.title-suffix');
        await expect(count).toHaveText('4');
        const sheet = page.locator('.positionable-sheet');

        // A filter group slides to its conditions, which start empty with only + Filter
        await page.locator('.input-with-buttons').getByRole('button', { name: 'Filter' }).click();
        await sheet.getByRole('option', { name: 'Filtergroep (en/of)' }).click();
        await expect(sheet.getByRole('heading', { name: 'Filtergroep' })).toBeVisible();
        const group = sheet.getByRole('group', { name: 'Filtergroep' });
        const conditions = group.getByTestId('condition-pill');
        const add = group.getByRole('button', { name: 'Filter', exact: true });
        // + Filter opens the filters in a second sheet on top of the group
        const filters = sheet.nth(1);
        await expect(conditions).toHaveCount(0);
        await expect(add).toBeFocused();

        // Toepassen closes the filters, the group below shows the new condition and + Filter has the focus again
        await page.keyboard.press('Enter');
        await expect(sheet).toHaveCount(2);
        await expect(group).toBeVisible();
        await filters.getByRole('option', { name: 'Gemeente', exact: true }).click();
        await filters.getByTestId('menu-field').fill('Antwerpen');
        await filters.getByRole('button', { name: 'Toepassen' }).click();
        await expect(sheet).toHaveCount(1);
        await expect(conditions).toHaveText([/Gemeente\s*bevat\s*Antwerpen/]);
        await expect(group.getByRole('combobox')).toHaveCount(0);
        await expect(add).toBeFocused();
        await expect(count).toHaveText('1 van 4');

        // The en/of choice shows from the second condition
        await add.click();
        await filters.getByRole('option', { name: 'Straatnaam', exact: true }).click();
        await filters.getByTestId('menu-field').fill('Dorpstraat');
        await filters.getByRole('button', { name: 'Toepassen' }).click();
        await expect(conditions).toHaveText([/Gemeente\s*bevat\s*Antwerpen/, /Straatnaam\s*bevat\s*Dorpstraat/]);
        await expect(group.getByRole('combobox', { name: 'Combineer de voorwaarden met' })).toHaveValue('or');
        await expect(count).toHaveText('2 van 4');

        // Escape closes the filters first, and keeps the group open
        await add.click();
        await expect(filters.getByRole('combobox', { name: 'Filter op…' })).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(1);
        await expect(add).toBeFocused();

        await add.click();
        await filters.getByRole('option', { name: 'Leeftijd', exact: true }).click();
        await filters.getByRole('textbox', { name: 'Leeftijd' }).fill('7');
        await filters.getByRole('textbox', { name: 'Leeftijd' }).press('Enter');
        await expect(sheet).toHaveCount(1);
        await expect(conditions).toHaveText([/Gemeente\s*bevat\s*Antwerpen/, /Straatnaam\s*bevat\s*Dorpstraat/, /Leeftijd\s*≥\s*7/]);
        await expect(count).toHaveText('3 van 4');
        await expect(rows.filter({ hasText: 'Jan Janssens' })).toHaveCount(0);

        // Escape goes back to the filters, the next Escape closes the sheet
        await page.keyboard.press('Escape');
        await expect(sheet.getByRole('combobox', { name: 'Filter op…' })).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(0);
        await expect(page.getByTestId('filter-pill')).toHaveText([/Gemeente bevat Antwerpen of Straatnaam bevat Dorpstraat of Leeftijd ≥ 7/]);
    });

    test('a choice inside a filter group applies on every tick, and Escape or back closes the filters with it @extra', async ({ page }) => {
        test.setTimeout(90_000);
        await page.setViewportSize({ width: 1280, height: 900 });
        const seeded = await seed();
        const [janPeeters, pietPeeters, anPeeters] = seeded.members;
        for (const [name, members] of Object.entries({ Kapoenen: [janPeeters, pietPeeters], Welpen: [anPeeters] })) {
            const group = await new GroupFactory({ organization: seeded.organization, name: new TranslatedString(name) }).create();
            for (const member of members) {
                await new RegistrationFactory({ member, group }).create();
            }
            await GroupService.refreshOccupancy(group);
            await group.save();
        }
        await openAllMembers(page, seeded);

        const count = page.locator('.title-suffix');
        await expect(count).toHaveText('4');
        const sheet = page.locator('.positionable-sheet');
        await page.locator('.input-with-buttons').getByRole('button', { name: 'Filter' }).click();
        await sheet.getByRole('option', { name: 'Filtergroep (en/of)' }).click();
        const group = sheet.getByRole('group', { name: 'Filtergroep' });
        const conditions = group.getByTestId('condition-pill');
        // + Filter opens the filters in a second sheet on top of the group
        const filters = sheet.nth(1);
        const add = group.getByRole('button', { name: 'Filter', exact: true });

        // The group below shows the choice right away. Escape closes the filters at once.
        await add.click();
        await filters.getByRole('option', { name: 'Leeftijdsgroep', exact: true }).click();
        await filters.getByRole('option', { name: /Kapoenen/ }).click();
        await expect(count).toHaveText('2 van 4');
        await expect(conditions).toHaveText([/Leeftijdsgroep\s*is\s*Kapoenen/]);
        await expect(filters.getByRole('button', { name: 'Toepassen' })).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(1);
        await expect(add).toBeFocused();
        await expect(conditions).toHaveText([/Leeftijdsgroep\s*is\s*Kapoenen/]);

        // Back also closes the filters and keeps the choice
        await add.click();
        await filters.getByRole('option', { name: 'Leeftijdsgroep', exact: true }).click();
        await filters.getByRole('option', { name: /Welpen/ }).click();
        await expect(count).toHaveText('3 van 4');
        await filters.getByRole('button', { name: 'Terug' }).click();
        await expect(sheet).toHaveCount(1);
        await expect(conditions).toHaveText([/Leeftijdsgroep\s*is\s*Kapoenen/, /Leeftijdsgroep\s*is\s*Welpen/]);

        await page.keyboard.press('Escape');
        await expect(sheet.getByRole('combobox', { name: 'Filter op…' })).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(0);
        await expect(page.getByTestId('filter-pill')).toHaveText([/Leeftijdsgroep is Kapoenen of Leeftijdsgroep is Welpen/]);
        await expect(count).toHaveText('3 van 4');
    });

    test('builds a filter group with a subgroup: Gemeente is Antwerpen of (Straatnaam is Kerkstraat en Leeftijd ≥ 7), and switches it between en and of', async ({ page }) => {
        test.setTimeout(120_000);
        await page.setViewportSize({ width: 1280, height: 900 });
        await openAllMembers(page, await seed());

        const rows = page.getByTestId('table').locator('[data-testid="table-row"]:visible');
        const count = page.locator('.title-suffix');
        await expect(count).toHaveText('4');
        const pills = page.getByTestId('filter-pill');
        const conditions = page.getByTestId('condition-pill');
        const sheet = page.locator('.positionable-sheet');
        const modes = page.getByRole('combobox', { name: 'Combineer de voorwaarden met' });

        // A filter group slides to its conditions, and gets its pill with the first condition
        await page.locator('.input-with-buttons').getByRole('button', { name: 'Filter' }).click();
        await sheet.getByRole('option', { name: 'Filtergroep (en/of)' }).click();
        await sheet.getByRole('group', { name: 'Filtergroep' }).getByRole('button', { name: 'Filter', exact: true }).click();
        // + Filter opens the filters on top of the group
        await sheet.nth(1).getByRole('option', { name: 'Gemeente', exact: true }).click();
        await sheet.nth(1).getByTestId('menu-field').fill('Antwerpen');
        await sheet.nth(1).getByRole('button', { name: 'Toepassen' }).click();
        await expect(sheet).toHaveCount(1);
        await expect(sheet.getByTestId('condition-pill')).toHaveText([/Gemeente\s*bevat\s*Antwerpen/]);
        await closeSheets(page);
        // One condition shows no en/of
        await expect(pills).toHaveText([/^Gemeente bevat Antwerpen$/]);
        await expect(count).toHaveText('1 van 4');

        // Its popover adds a subgroup with “en”, which slides to its own conditions in the filter sheet
        await pills.first().getByRole('button', { name: 'Gemeente bevat Antwerpen' }).click();
        await sheet.getByRole('button', { name: 'Filter', exact: true }).click();
        const filterSheet = sheet.nth(1);
        await filterSheet.getByRole('option', { name: 'Filtergroep (en/of)' }).click();
        const subgroup = filterSheet.getByRole('group', { name: 'Filtergroep' });
        // + Filter of the subgroup opens a third sheet with the filters, on top of the subgroup
        const filters = sheet.nth(2);
        await subgroup.getByRole('button', { name: 'Filter', exact: true }).click();
        await filters.getByRole('option', { name: 'Straatnaam', exact: true }).click();
        await filters.getByTestId('menu-field').fill('Kerkstraat');
        await filters.getByRole('button', { name: 'Toepassen' }).click();
        await expect(sheet).toHaveCount(2);
        await expect(count).toHaveText('3 van 4');

        await subgroup.getByRole('button', { name: 'Filter', exact: true }).click();
        await filters.getByRole('option', { name: 'Leeftijd', exact: true }).click();
        await filters.getByRole('textbox', { name: 'Leeftijd' }).fill('7');
        await filters.getByRole('textbox', { name: 'Leeftijd' }).press('Enter');
        await expect(sheet).toHaveCount(2);
        await expect(subgroup.getByTestId('condition-pill')).toHaveText([/Straatnaam\s*bevat\s*Kerkstraat/, /Leeftijd\s*≥\s*7/]);
        await expect(subgroup.getByRole('combobox', { name: 'Combineer de voorwaarden met' })).toHaveValue('and');
        await expect(count).toHaveText('2 van 4');
        await expect(rows).toHaveCount(2);
        await expect(rows.filter({ hasText: 'Jan Peeters' })).toHaveCount(1);

        // Escape in the changed subgroup closes the filter sheet, the popover of the group shows the subgroup
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(1);
        await expect(conditions).toHaveText([/Gemeente\s*bevat\s*Antwerpen/, /^en\s*Straatnaam bevat Kerkstraat en Leeftijd ≥ 7$/]);
        await expect(modes).toHaveValue('or');
        await closeSheets(page);
        await expect(pills).toHaveText([/^of\s*Gemeente bevat Antwerpen of \(…\)$/]);

        // The filter group stays a group when it is the only filter of the table, and its popover switches it between en and of
        await pills.first().getByRole('button', { name: /Gemeente bevat Antwerpen/ }).click();
        await modes.selectOption('and');
        await expect(pills).toHaveText([/^en\s*Gemeente bevat Antwerpen en \(…\)$/]);
        await expect(count).toHaveText('1 van 4');
        await expect(rows).toHaveText([/An Peeters/]);

        await modes.selectOption('or');
        await expect(pills).toHaveText([/^of\s*Gemeente bevat Antwerpen of \(…\)$/]);
        await expect(count).toHaveText('2 van 4');
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(0);

        // The operator of the pill switches it too, and the subgroup with “en” stays a group
        await pills.first().getByRole('button', { name: 'of', exact: true }).click();
        await sheet.getByRole('option', { name: 'en', exact: true }).click();
        await expect(sheet).toHaveCount(0);
        await expect(pills).toHaveText([/^en\s*Gemeente bevat Antwerpen en \(…\)$/]);
        await expect(count).toHaveText('1 van 4');
    });

    test('searches the compact filter sheet, also inside relations, and edits a filter that already has a pill', async ({ page }) => {
        test.setTimeout(90_000);
        await page.setViewportSize({ width: 1280, height: 900 });
        await openAllMembers(page, await seed());
        const count = page.locator('.title-suffix');
        await expect(count).toHaveText('4');

        await page.locator('.input-with-buttons').getByRole('button', { name: 'Filter' }).click();
        const sheet = page.locator('.positionable-sheet');
        const search = sheet.getByRole('combobox', { name: 'Filter op…' });
        await expect(search).toBeFocused();
        await expect(sheet.getByRole('group', { name: 'Geavanceerd' }).getByRole('option', { name: 'Filtergroep (en/of)' })).toBeVisible();

        // A filter inside a relation shows up below the name of the relation
        await search.fill('werkjaar');
        await expect(sheet.getByRole('group', { name: 'Historische inschrijving' }).getByRole('option', { name: 'Werkjaar' })).toBeVisible();

        // Enter opens the first result in the same sheet, with the focus in its field. Enter in the field applies and closes the sheet.
        await search.fill('gemeente');
        await expect(sheet.getByRole('option').first()).toHaveText('Gemeente');
        await search.press('Enter');
        await expect(sheet.getByTestId('menu-field')).toBeFocused();
        await page.keyboard.type('Gent');
        await page.keyboard.press('Enter');
        await expect(sheet).toHaveCount(0);

        const pills = page.getByTestId('filter-pill');
        await expect(pills).toHaveText([/Gemeente\s*bevat\s*Gent/]);
        await expect(count).toHaveText('3 van 4');

        // Choosing the same filter again edits its pill instead of adding a second one
        await page.getByRole('button', { name: 'Filter toevoegen' }).click();
        await sheet.getByRole('option', { name: 'Gemeente', exact: true }).click();
        await expect(sheet.getByTestId('menu-field')).toHaveValue('Gent');
        await sheet.getByTestId('menu-field').fill('Antwerpen');
        await sheet.getByRole('button', { name: 'Toepassen' }).click();
        await expect(sheet).toHaveCount(0);

        await expect(pills).toHaveText([/Gemeente\s*bevat\s*Antwerpen/]);
        await expect(count).toHaveText('1 van 4');
    });

    test('adds a filter with only the keyboard, going back after choosing the wrong filter @extra', async ({ page }) => {
        test.setTimeout(90_000);
        await page.setViewportSize({ width: 1280, height: 900 });
        await openAllMembers(page, await seed());
        const count = page.locator('.title-suffix');
        await expect(count).toHaveText('4');

        await page.locator('.input-with-buttons').getByRole('button', { name: 'Filter' }).focus();
        await page.keyboard.press('Enter');
        const sheet = page.locator('.positionable-sheet');
        const search = sheet.getByRole('combobox', { name: 'Filter op…' });
        await expect(search).toBeFocused();

        // The wrong filter: Escape goes back to the filters, with that filter selected and the search query kept
        await page.keyboard.type('straat');
        await expect(sheet.getByRole('option').first()).toHaveText('Straatnaam');
        await page.keyboard.press('Enter');
        await expect(sheet.getByRole('heading', { name: 'Straatnaam' })).toBeVisible();
        await expect(sheet.getByTestId('menu-field')).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(sheet.getByRole('heading', { name: 'Straatnaam' })).toHaveCount(0);
        await expect(search).toBeFocused();
        await expect(search).toHaveValue('straat');
        await expect(sheet.getByRole('option', { name: 'Straatnaam', exact: true })).toHaveAttribute('aria-selected', 'true');

        // Backspace in an empty field also goes back
        await page.keyboard.press('Enter');
        await expect(sheet.getByTestId('menu-field')).toBeFocused();
        await page.keyboard.press('Backspace');
        await expect(search).toBeFocused();

        for (let i = 0; i < 'straat'.length; i++) {
            await page.keyboard.press('Backspace');
        }
        await expect(search).toHaveValue('');
        await expect(sheet).toHaveCount(1);
        await page.keyboard.type('gemeente');
        await expect(sheet.getByRole('option').first()).toHaveText('Gemeente');
        await page.keyboard.press('Enter');
        await expect(sheet.getByTestId('menu-field')).toBeFocused();
        await page.keyboard.type('Gent');
        await page.keyboard.press('Enter');
        await expect(sheet).toHaveCount(0);

        await expect(page.getByTestId('filter-pill')).toHaveText([/Gemeente\s*bevat\s*Gent/]);
        await expect(count).toHaveText('3 van 4');
    });

    test('ticks a value with a space after its search query, and goes back out with one Escape per step @extra', async ({ page }) => {
        test.setTimeout(90_000);
        await page.setViewportSize({ width: 1280, height: 900 });
        const seeded = await seed();
        const [janPeeters, pietPeeters, anPeeters] = seeded.members;
        await seedAgeGroups(seeded.organization, { 'Kapoenen': [janPeeters, pietPeeters], 'Welpen': [anPeeters], 'Jong Givers': [] });
        await openAllMembers(page, seeded);
        const count = page.locator('.title-suffix');
        await expect(count).toHaveText('4');

        await page.locator('.input-with-buttons').getByRole('button', { name: 'Filter' }).focus();
        await page.keyboard.press('Enter');
        const sheet = page.locator('.positionable-sheet');
        const filters = sheet.getByRole('combobox', { name: 'Filter op…' });
        await expect(filters).toBeFocused();

        await page.keyboard.type('leef');
        await expect(sheet.getByRole('option').first()).toHaveText('Leeftijdsgroep');
        await page.keyboard.press('Enter');
        await expect(sheet.getByRole('heading', { name: 'Leeftijdsgroep' })).toBeVisible();
        const search = sheet.getByRole('combobox', { name: 'Zoeken' });
        await expect(search).toBeFocused();

        // A value that continues with a space after the query keeps the space as text
        await page.keyboard.type('jong');
        const jongGivers = sheet.getByRole('option', { name: /Jong Givers/ });
        await expect(jongGivers).toHaveAttribute('aria-selected', 'true');
        await page.keyboard.press(' ');
        await expect(search).toHaveValue('jong ');
        await expect(jongGivers).toHaveAttribute('aria-selected', 'true');
        await expect(jongGivers).toHaveAttribute('aria-checked', 'false');
        await expect(page.getByTestId('filter-pill')).toHaveCount(0);

        await page.keyboard.press('Escape');
        await expect(search).toHaveValue('');
        // Typed in one go, before the server found Kapoenen: the space waits for the results and ticks it
        await page.keyboard.type('kap ');
        const kapoenen = sheet.getByRole('option', { name: /Kapoenen/ });
        await expect(kapoenen).toHaveAttribute('aria-checked', 'true');
        await expect(sheet.getByRole('option')).toHaveCount(1);
        await expect(search).toHaveValue('kap');
        await expect(page.getByTestId('filter-pill')).toHaveText([/Leeftijdsgroep\s*is\s*Kapoenen/]);
        await expect(count).toHaveText('2 van 4');

        // The first Escape clears the query, the next goes back to the filters, the last closes the sheet
        await page.keyboard.press('Escape');
        await expect(search).toHaveValue('');
        await expect(sheet.getByRole('heading', { name: 'Leeftijdsgroep' })).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(sheet.getByRole('heading', { name: 'Leeftijdsgroep' })).toHaveCount(0);
        await expect(filters).toBeFocused();
        await expect(filters).toHaveValue('');
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(0);
        await expect(page.getByTestId('filter-pill')).toHaveText([/Leeftijdsgroep\s*is\s*Kapoenen/]);
    });

    test('adds a number filter with the field above its operators, and changes the operator with the keyboard @extra', async ({ page }) => {
        test.setTimeout(90_000);
        await page.setViewportSize({ width: 1280, height: 900 });
        await openAllMembers(page, await seed());
        const count = page.locator('.title-suffix');
        await expect(count).toHaveText('4');

        await page.locator('.input-with-buttons').getByRole('button', { name: 'Filter' }).click();
        const sheet = page.locator('.positionable-sheet');
        await sheet.getByRole('option', { name: 'Leeftijd', exact: true }).click();

        // The field has the focus, with the most used operator of the filter checked
        const field = sheet.getByRole('textbox', { name: 'Leeftijd' });
        await expect(field).toBeFocused();
        await expect(sheet.getByRole('option', { name: 'Groter dan of gelijk aan (≥)' })).toHaveAttribute('aria-checked', 'true');
        await page.keyboard.type('7');
        await page.keyboard.press('Enter');
        await expect(sheet).toHaveCount(0);

        const pills = page.getByTestId('filter-pill');
        await expect(pills).toHaveText([/Leeftijd\s*≥\s*7/]);
        await expect(count).toHaveText('2 van 4');

        // Arrow down moves from the field through the operators, Enter checks one and Enter on the checked operator applies
        await page.getByRole('button', { name: 'Filter toevoegen' }).click();
        await sheet.getByRole('option', { name: 'Leeftijd', exact: true }).click();
        await expect(field).toHaveValue('7');
        await expect(field).toBeFocused();
        for (let i = 0; i < 5; i++) {
            await page.keyboard.press('ArrowDown');
        }
        await expect(sheet.getByRole('option', { name: 'Kleiner dan (<)', exact: true })).toHaveAttribute('aria-selected', 'true');
        await page.keyboard.press('Enter');
        await expect(sheet.getByRole('option', { name: 'Kleiner dan (<)', exact: true })).toHaveAttribute('aria-checked', 'true');
        await page.keyboard.press('Enter');
        await expect(sheet).toHaveCount(0);

        await expect(pills).toHaveText([/Leeftijd\s*<\s*7/]);
        await expect(count).toHaveText('2 van 4');
        await expect(page.getByTestId('table').locator('[data-testid="table-row"]:visible').filter({ hasText: 'Jan Janssens' })).toHaveCount(1);

        // The value of the pill opens the field with the current value and operator
        await pills.nth(0).getByRole('button', { name: '7', exact: true }).click();
        await expect(field).toHaveValue('7');
        await expect(sheet.getByRole('option', { name: 'Kleiner dan (<)', exact: true })).toHaveAttribute('aria-checked', 'true');
        await field.fill('100');
        await page.keyboard.press('Enter');
        await expect(sheet).toHaveCount(0);
        await expect(pills).toHaveText([/Leeftijd\s*<\s*100/]);
        await expect(count).toHaveText('4');
    });

    test('adds an amount filter with the price field, and shows the amount as a price in its pill @extra', async ({ page }) => {
        test.setTimeout(90_000);
        await page.setViewportSize({ width: 1280, height: 900 });
        await openAllMembers(page, await seed());
        await expect(page.locator('.title-suffix')).toHaveText('4');

        await page.locator('.input-with-buttons').getByRole('button', { name: 'Filter' }).click();
        const sheet = page.locator('.positionable-sheet');
        await page.keyboard.type('Openstaand');
        await sheet.getByRole('option', { name: 'Openstaand bedrag', exact: true }).click();

        const field = sheet.getByRole('textbox', { name: 'Openstaand bedrag' });
        await expect(field).toBeFocused();
        await expect(sheet.getByRole('option', { name: 'Groter dan (>)', exact: true })).toHaveAttribute('aria-checked', 'true');
        await page.keyboard.type('15');
        await expect(sheet.locator('.float-input')).toHaveText(/15\s*euro/);
        await page.keyboard.press('Enter');
        await expect(sheet).toHaveCount(0);

        await expect(page.getByTestId('filter-pill')).toHaveText([/Openstaand bedrag\s*>\s*€\s*15/]);
        // No member has an open balance, so the backend accepts the filter and finds none
        await expect(page.locator('.title-suffix')).toHaveText('0 van 4');
    });

    test('adds a date filter by typing the date, and changes the operator with the keyboard @extra', async ({ page }) => {
        test.setTimeout(90_000);
        await page.setViewportSize({ width: 1280, height: 900 });
        const seeded = await seed();
        // Jan and Piet Peeters were added in 2020, the others today
        for (const member of seeded.members.slice(0, 2)) {
            member.createdAt = new Date(2020, 0, 10, 12);
            await member.save();
        }
        await openAllMembers(page, seeded);
        const count = page.locator('.title-suffix');
        await expect(count).toHaveText('4');

        await page.locator('.input-with-buttons').getByRole('button', { name: 'Filter' }).click();
        const sheet = page.locator('.positionable-sheet');
        await sheet.getByRole('option', { name: 'Aanmaakdatum', exact: true }).click();

        // The day has the focus and the calendar stays closed, so it does not cover the operators
        const day = sheet.getByRole('textbox', { name: 'Dag', exact: true });
        await expect(day).toBeFocused();
        await expect(page.locator('.date-selection-view')).toHaveCount(0);
        await expect(sheet.getByRole('option', { name: 'Na', exact: true })).toHaveAttribute('aria-checked', 'true');

        // The focus stays in the year after a complete date, so Enter applies
        await page.keyboard.type('01062020');
        await expect(sheet.getByRole('textbox', { name: 'Jaar', exact: true })).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(sheet).toHaveCount(0);

        const pills = page.getByTestId('filter-pill');
        await expect(pills).toHaveText([/Aanmaakdatum\s*na\s*1 juni 2020/]);
        await expect(count).toHaveText('2 van 4');

        // Arrow down moves from the field through the operators, Enter checks one and Enter on the checked operator applies
        await page.getByRole('button', { name: 'Filter toevoegen' }).click();
        await sheet.getByRole('option', { name: 'Aanmaakdatum', exact: true }).click();
        await expect(day).toBeFocused();
        await expect(day).toHaveValue('1');
        for (let i = 0; i < 4; i++) {
            await page.keyboard.press('ArrowDown');
        }
        await expect(sheet.getByRole('option', { name: 'Voor', exact: true })).toHaveAttribute('aria-selected', 'true');
        await page.keyboard.press('Enter');
        await expect(sheet.getByRole('option', { name: 'Voor', exact: true })).toHaveAttribute('aria-checked', 'true');
        await page.keyboard.press('Enter');
        await expect(sheet).toHaveCount(0);

        await expect(pills).toHaveText([/Aanmaakdatum\s*voor\s*1 juni 2020/]);
        await expect(count).toHaveText('2 van 4');
        await expect(page.getByTestId('table').locator('[data-testid="table-row"]:visible').filter({ hasText: 'Piet Peeters' })).toHaveCount(1);
    });
});
