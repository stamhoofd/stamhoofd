// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { EventFactory, Group, GroupFactory, MemberFactory, OrganizationFactory, RegistrationFactory, UserFactory } from '@stamhoofd/models';
import { appToUri, GroupPrice, GroupType, NamedObject, Permissions, ReduceablePrice, STPackageBundle, Token as TokenStruct, TranslatedString, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { WorkerData } from '../helpers/index.js';
import { chooseViewAction } from '../helpers/page/chooseViewAction.js';

test.describe('Restrict a price of an activity to groups @event-price-groups', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    /**
     * An activity with a cheaper price for members as first price, and a signed in administrator
     */
    async function initActivity(page: Page) {
        const organization = await new OrganizationFactory({ packages: [STPackageBundle.Members] }).create();
        await STPackageService.updateOrganizationPackages(organization.id);

        const kapoenen = await new GroupFactory({ organization, name: new TranslatedString('Kapoenen') }).create();
        const welpen = await new GroupFactory({ organization, name: new TranslatedString('Welpen') }).create();
        const organizationPeriod = await organization.getPeriod();
        organizationPeriod.settings.rootCategory!.groupIds.push(kapoenen.id, welpen.id);
        await organizationPeriod.save();

        const eventGroup = await new GroupFactory({ organization, type: GroupType.EventRegistration, name: new TranslatedString('Kamp') }).create();
        eventGroup.settings.prices = [
            GroupPrice.create({ name: new TranslatedString('Leden'), price: ReduceablePrice.create({ price: 10_0000 }) }),
            GroupPrice.create({ name: new TranslatedString('Niet-leden'), price: ReduceablePrice.create({ price: 25_0000 }) }),
        ];
        await eventGroup.save();
        const event = await new EventFactory({ organization, group: eventGroup, name: 'Kamp' }).create();

        const user = await new UserFactory({ organization, permissions: Permissions.create({ level: PermissionLevel.Full }) }).create();
        const token = JSON.stringify(new TokenStruct(await SessionService.createSession(user)).encode({ version: Version }));
        await page.addInitScript(({ scope, token }) => {
            window.localStorage.setItem('token-' + scope, token);
        }, { scope: organization.id, token });

        return {
            organization,
            kapoenen,
            welpen,
            eventGroup,
            url: `${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}/activiteiten/${event.id}`,
        };
    }

    test('an administrator does not register non-members with the price for members by default', async ({ page }) => {
        const { organization, kapoenen, welpen, eventGroup, url } = await initActivity(page);
        eventGroup.settings.prices[0].groups = [NamedObject.create({ id: kapoenen.id, name: 'Kapoenen' })];
        await eventGroup.save();

        const member = await new MemberFactory({ organization, firstName: 'Lou', lastName: 'Lid' }).create();
        await new RegistrationFactory({ member, group: kapoenen }).create();
        const otherMember = await new MemberFactory({ organization, firstName: 'Noa', lastName: 'Nieuw' }).create();
        await new RegistrationFactory({ member: otherMember, group: welpen }).create();

        await page.goto(url);
        await chooseViewAction(page, 'Handmatig leden inschrijven');
        await page.getByRole('button', { name: 'Zoek bestaande leden' }).click();
        const searchView = page.getByTestId('save-view').filter({ hasText: 'Zoek bestaande leden voor' });
        const memberRow = searchView.locator('.st-list-item:visible').filter({ hasText: 'Lou Lid' });
        const otherRow = searchView.locator('.st-list-item:visible').filter({ hasText: 'Noa Nieuw' });
        const [memberPrice, otherPrice] = eventGroup.settings.prices;

        await memberRow.click();
        await expect(memberRow.getByTestId('register-item-price-choice')).toHaveValue(memberPrice.id);

        await otherRow.click();
        const warning = otherRow.getByText('Noa moet ingeschreven zijn voor Kapoenen om het tarief Leden te kunnen kiezen');
        await expect(otherRow.getByTestId('register-item-price-choice')).toHaveValue(otherPrice.id);
        await expect(warning).toHaveCount(0);

        await otherRow.getByTestId('register-item-price-choice').selectOption({ label: 'Leden (€ 10)' });
        await expect(warning).toBeVisible();
    });

    test('an administrator chooses which groups can use a price', async ({ page }) => {
        const { kapoenen, eventGroup, url } = await initActivity(page);
        await page.goto(`${url}/inschrijvingsinstellingen`);

        const groupView = page.getByTestId('save-view').filter({ hasText: 'Tarieven' }).first();
        await groupView.getByText('Tarieven').first().click();
        await groupView.locator('.st-list-item').filter({ has: page.getByRole('heading', { name: 'Leden', exact: true }) }).click();

        const priceView = page.getByTestId('save-view').last();
        const restriction = priceView.locator('.st-list-item').filter({ hasText: 'Beperk tot bepaalde groepen' }).first();
        const restrictionCheckbox = restriction.locator('input[type=checkbox]').first();

        await test.step('at least one group is required', async () => {
            await restriction.getByText('Beperk tot bepaalde groepen').click();
            await expect(restriction.getByTestId('groups-add')).toBeVisible();
            await priceView.getByTestId('save-button').click();
            await expect(priceView.getByText('Kies minstens één leeftijdsgroep.')).toBeVisible();
        });

        await test.step('choosing groups in the menu keeps the restriction enabled', async () => {
            await restriction.getByTestId('groups-add').click();
            const search = page.getByTestId('menu-search');
            const option = (name: string) => page.getByRole('option', { name });
            await option('Welpen').click();
            await option('Kapoenen').click();
            await search.fill('Welp');
            await expect(option('Kapoenen')).toHaveCount(0);
            await option('Welpen').click();
            // The first Escape clears the search, the second closes the menu
            await page.keyboard.press('Escape');
            await expect(search).toHaveValue('');
            await page.keyboard.press('Escape');
            await expect(search).toHaveCount(0);

            const pill = restriction.getByTestId('groups-pill');
            await expect(pill).toContainText('Kapoenen');
            await expect(pill).not.toContainText('Welpen');
            await expect(restrictionCheckbox).toBeChecked();
            await expect(priceView.getByText('Kies minstens één leeftijdsgroep.')).toHaveCount(0);
            await priceView.getByTestId('save-button').click();
        });

        await test.step('the restriction is shown and saved', async () => {
            await expect(groupView.getByText(/^\s*Beperkt tot bepaalde groepen: Kapoenen \(.+\)\s*$/)).toBeVisible();
            await groupView.getByTestId('save-button').click();

            await expect.poll(async () => {
                const saved = await Group.getByID(eventGroup.id);
                return saved!.settings.prices.map(p => p.groups?.map(g => g.id) ?? null);
            }).toEqual([[kapoenen.id], null]);
        });
    });
});
