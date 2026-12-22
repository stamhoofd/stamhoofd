// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

import { expect } from '@playwright/test';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { GroupService } from '@stamhoofd/backend/services/GroupService';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { GroupFactory, MemberFactory, Organization as OrganizationModel, OrganizationFactory, OrganizationRegistrationPeriodFactory, RegistrationFactory, RegistrationPeriod, UserFactory } from '@stamhoofd/models';
import { Address, appToUri, GroupCategory, GroupCategorySettings, MemberDetails, OrganizationEmail, Permissions, STPackageBundle, Token as TokenStruct, TranslatedString, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { Country } from '@stamhoofd/types/Country';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { TableHelper, WorkerData } from '../helpers/index.js';

test.describe('Who an email draft goes to, as filter pills @email-recipient-pills', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    async function seed() {
        const runId = `${WorkerData.id}-${Date.now()}`;
        let organization = await new OrganizationFactory({
            name: `Ontvangers ${runId}`,
            uri: `ontvangers-${runId}`,
            packages: [STPackageBundle.Members],
        }).create();
        await STPackageService.updateOrganizationPackages(organization.id);
        organization = (await OrganizationModel.getByID(organization.id))!;

        // A sender the admin is allowed to send from
        organization.privateMeta.emails.push(OrganizationEmail.create({ email: `leden-${runId}@example.com`, name: 'Ledenadministratie' }));
        await organization.save();

        const members = [
            { firstName: 'Jan', lastName: 'Peeters', city: 'Gent', group: 'Kapoenen' },
            { firstName: 'An', lastName: 'Peeters', city: 'Gent', group: 'Welpen' },
            { firstName: 'Piet', lastName: 'Janssens', city: 'Gent', group: 'Kapoenen' },
            { firstName: 'Els', lastName: 'Peeters', city: 'Antwerpen', group: 'Kapoenen' },
        ];
        const period = (await RegistrationPeriod.getByID(organization.periodId))!;
        const organizationPeriod = await new OrganizationRegistrationPeriodFactory({ organization, period }).create();
        const category = GroupCategory.create({ settings: GroupCategorySettings.create({ name: 'Takken' }) });

        for (const name of ['Kapoenen', 'Welpen']) {
            const group = await new GroupFactory({ organization, period, name: new TranslatedString(name) }).create();
            category.groupIds.push(group.id);
            for (const { firstName, lastName, city } of members.filter(member => member.group === name)) {
                const member = await new MemberFactory({
                    organization,
                    details: MemberDetails.create({
                        firstName,
                        lastName,
                        email: `${firstName}-${runId}@example.com`.toLowerCase(),
                        address: Address.create({ street: 'Kerkstraat', number: '1', postalCode: '9000', city, country: Country.Belgium }),
                    }),
                    generateData: false,
                }).create();
                await new RegistrationFactory({ member, group }).create();
            }
            await GroupService.refreshOccupancy(group);
            await group.save();
        }

        // A group is only listed in its period when it is part of a category
        organizationPeriod.settings.categories.push(category);
        organizationPeriod.settings.rootCategory?.categoryIds.push(category.id);
        await organizationPeriod.save();

        const user = await new UserFactory({
            email: `ontvangers-admin-${runId}@example.com`,
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        return { organization, user };
    }

    test('a draft started from a filtered members table of a group shows the group, the search query and the filter', async ({ page }) => {
        test.setTimeout(120_000);
        await page.setViewportSize({ width: 1280, height: 900 });
        const { organization, user } = await seed();

        const token = await SessionService.createSession(user);
        const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));
        await page.addInitScript(({ organizationId, tokenString }) => {
            window.localStorage.setItem('token-' + organizationId, tokenString);
        }, { organizationId: organization.id, tokenString });
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}`);

        // The members table of a group requires a registration in that group
        await page.getByTestId('members-menu').getByText('Kapoenen', { exact: true }).click();
        await page.locator('.st-list-item', { hasText: 'Ingeschreven leden' }).click();
        const table = new TableHelper(page);
        await table.waitForFirstRow();
        await expect(table.getResultCount()).toHaveText('3');

        await page.locator('.input-with-buttons').getByRole('button', { name: 'Filter' }).click();
        const sheet = page.locator('.positionable-sheet');
        // The table lists registrations: the address is a filter on the member of the registration
        await sheet.getByRole('option', { name: /Bijhorend lid/ }).click();
        await sheet.getByRole('option', { name: 'Gemeente', exact: true }).click();
        await sheet.getByTestId('menu-field').fill('Gent');
        await sheet.getByRole('button', { name: 'Toepassen' }).click();
        // The sheet goes back to the filters on the member: Escape closes it
        await expect(async () => {
            await page.keyboard.press('Escape');
            await expect(sheet).toHaveCount(0, { timeout: 500 });
        }).toPass();
        await table.search('Peeters');
        await expect(table.getResultCount()).toHaveText('1 van 3');

        await table.clickAction('Bericht sturen');
        const subject = page.locator('#mail-subject');
        await expect(subject).toBeVisible();
        await subject.fill('Kampinfo');

        // Closing the composer keeps the email as a draft
        await page.keyboard.press('Escape');
        const confirm = page.getByTestId('centered-message');
        await confirm.getByRole('button', { name: 'Ja, behouden' }).click();
        await expect(subject).toHaveCount(0);

        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}/berichten`);
        await page.locator('.st-list-item', { hasText: 'Kampinfo' }).click();

        const selection = page.getByTestId('email-recipient-selection');
        await expect(selection).toBeVisible();
        const recipients = selection.getByTestId('email-recipient-section');
        // Members, and the parents of minors: the default options of the composer
        await expect(recipients.first()).toContainText('Leden van inschrijvingen');
        const pills = recipients.first().locator('.st-filter-pill');
        await expect(pills.filter({ hasText: 'Zoeken' })).toHaveText(/Zoeken\s*Peeters/);
        await expect(pills.filter({ hasText: 'Inschrijvingsgroep' })).toHaveText(/Inschrijvingsgroep\s*is\s*Kapoenen/);
        await expect(pills.filter({ hasText: 'Gemeente' })).toHaveText(/Heeft\s*Bijhorend lid\s*Gemeente\s*bevat\s*Gent/);
        // Nothing of the filter is left unread
        await expect(pills).toHaveCount(3);
        // Read-only: the recipients of a draft are changed in the table, not here
        await expect(selection.getByRole('button')).toHaveCount(0);
    });
});
