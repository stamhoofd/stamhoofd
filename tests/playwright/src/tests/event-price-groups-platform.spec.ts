// test should always be imported first
import { setup, test } from '../test-fixtures/platform.js';
setup();

// other imports
import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import type { Group, Organization } from '@stamhoofd/models';
import { EventFactory, GroupFactory, MemberFactory, OrganizationFactory, RegistrationFactory } from '@stamhoofd/models';
import { EventMeta, GroupPrice, GroupType, NamedObject, ReduceablePrice, TranslatedString } from '@stamhoofd/structures';
import type { Pages } from '../helpers/index.js';
import { WorkerData } from '../helpers/index.js';

const DAY = 24 * 60 * 60 * 1000;

test.describe('Prices of an activity that are restricted to groups @event-price-groups', () => {
    let organization: Organization;
    let requiredGroup: Group;
    let eventGroup: Group;

    test.beforeEach(async () => {
        organization = await new OrganizationFactory({}).create();
        requiredGroup = await new GroupFactory({ organization, name: new TranslatedString('Kapoenen') }).create();
        eventGroup = await new GroupFactory({ organization, type: GroupType.EventRegistration, name: new TranslatedString('Kamp') }).create();
        eventGroup.settings.registrationEndDate = new Date(Date.now() + DAY);
        eventGroup.settings.prices = [
            createPrice('Leden', 10_0000, true),
            createPrice('Niet-leden', 25_0000, false),
        ];
        await eventGroup.save();
        await new EventFactory({
            organization,
            group: eventGroup,
            name: 'Kamp',
            startDate: new Date(Date.now() + DAY),
            endDate: new Date(Date.now() + 2 * DAY),
            meta: EventMeta.create({ visible: true, minAge: 0, maxAge: 99 }),
        }).create();
    });

    test.afterEach(async () => {
        await WorkerData.databaseHelper.clearRegistrations();
        await WorkerData.databaseHelper.clearMembers();
        await WorkerData.databaseHelper.clearEvents();
        await WorkerData.databaseHelper.clearGroups();
    });

    function createPrice(name: string, price: number, restricted: boolean) {
        return GroupPrice.create({
            name: new TranslatedString(name),
            price: ReduceablePrice.create({ price }),
            groups: restricted ? [NamedObject.create({ id: requiredGroup.id, name: 'Kapoenen' })] : null,
        });
    }

    async function openActivity(page: Page, pages: Pages, memberName: string) {
        await pages.memberPortal.goto();
        await page.getByTestId('register-member-button').click();
        await page.getByTestId('member-button').filter({ hasText: memberName }).click();
        await page.getByTestId('event-button').filter({ hasText: 'Kamp' }).click();
        return page.locator('.register-item-view');
    }

    function price(view: Locator, name: string) {
        return view.getByRole('heading', { name, exact: true });
    }

    function total(view: Locator) {
        return view.locator('.pricing-box .right').last();
    }

    test('a member of the group can choose the price', async ({ page, pages }) => {
        const member = await new MemberFactory({ firstName: 'Lou', lastName: 'Lid', user: WorkerData.user }).create();
        await new RegistrationFactory({ member, group: requiredGroup }).create();

        const view = await openActivity(page, pages, 'Lou Lid');
        await expect(price(view, 'Leden')).toBeVisible();
        await expect(total(view)).toHaveText('€ 10');

        await price(view, 'Niet-leden').click();
        await expect(total(view)).toHaveText('€ 25');
    });

    test('someone else only gets the other price', async ({ page, pages }) => {
        const member = await new MemberFactory({ firstName: 'Noa', lastName: 'Nieuw', user: WorkerData.user }).create();
        const otherGroup = await new GroupFactory({ organization, name: new TranslatedString('Welpen') }).create();
        await new RegistrationFactory({ member, group: otherGroup }).create();

        const view = await openActivity(page, pages, 'Noa Nieuw');
        await expect(total(view)).toHaveText('€ 25');
        await expect(price(view, 'Leden')).toHaveCount(0);

        await view.getByTestId('save-button').click();
        await expect(page.getByTestId('member-step')).toBeVisible();
    });
});
