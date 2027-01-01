// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Browser, Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import type { Organization } from '@stamhoofd/models';
import { OrganizationFactory, UserFactory, Webshop } from '@stamhoofd/models';
import { Option, OptionMenu, Permissions, ProductType, RichText, SeatingMasterplan, SeatingMasterplanElement, SeatingMasterplanZone, SeatingPlan, SeatingPlanCategory, SeatingPlanRow, SeatingPlanSeat, SeatingPlanSection, SeatMarkings, STPackageBundle, Token as TokenStruct, TranslatedString, Version } from '@stamhoofd/structures';
import { TranslatedRichText } from '@stamhoofd/structures/TranslatedRichText.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { Language } from '@stamhoofd/types/Language';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { DashboardPage, DashboardTab, WorkerData } from '../helpers/index.js';
import { TestWebshops } from '../helpers/test-data/TestWebshops.js';
import { Multilingual } from '@stamhoofd/structures/webshops/Multilingual.js';

function richText(text: string) {
    return RichText.create({ html: `<p>${text}</p>`, text });
}

test.describe('Multilingual webshop', () => {
    let organization: Organization;
    let webshop: Webshop;

    test.beforeEach(async () => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
        TestUtils.setPermanentEnvironment('locales', { BE: [Language.Dutch, Language.French] });
        organization = await new OrganizationFactory({ packages: [STPackageBundle.Webshops] }).create();
        organization.language = Language.Dutch;
        await organization.save();
        await STPackageService.updateOrganizationPackages(organization.id);
        webshop = (await TestWebshops.create({ organization })).webshop;
        webshop.meta.description = TranslatedRichText.create({
            [Language.Dutch]: richText('Welkom'),
            [Language.French]: richText('Bienvenue'),
        });
        await webshop.save();
    });

    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    async function openWebshop(page: Page) {
        const user = await new UserFactory({ organization, permissions: Permissions.create({ level: PermissionLevel.Full }) }).create();
        const token = JSON.stringify(new TokenStruct(await SessionService.createSession(user)).encode({ version: Version }));
        await page.addInitScript(({ id, token }) => window.localStorage.setItem('token-' + id, token), { id: organization.id, token });

        const dashboard = new DashboardPage(page);
        await dashboard.openOrganizationDashboard({ organizationUri: organization.uri });
        await dashboard.openTab(DashboardTab.Webshops);
        await page.getByTestId('webshop-menu-item').filter({ hasText: webshop.meta.name.toString() }).click();
    }

    /** Adds a French text to a field that has a text without a language, or to the Dutch one */
    async function translate(field: Locator, name: string, french: string) {
        const page = field.page();
        for (const language of ['Nederlands', 'Frans']) {
            await field.getByRole('button', { name: 'Taal wijzigen' }).click();
            await page.getByTestId('context-menu-item').filter({ hasText: language }).click();
            await expect(page.getByTestId('context-menu-item')).toHaveCount(0);
        }
        const inputs = field.locator('input, textarea');
        await expect(inputs).toHaveCount(2);
        await expect(inputs.first()).toHaveValue(name);
        await inputs.nth(1).fill(french);
    }

    function getView(page: Page, heading: string) {
        return page.locator('.st-view').filter({ has: page.getByRole('heading', { name: heading, exact: true }) }).last();
    }

    function getNameField(view: Locator) {
        return view.locator('.st-input-box').filter({ hasText: 'Naam' }).first();
    }

    async function visit(browser: Browser, locale: string) {
        const context = await browser.newContext({ locale });
        const page = await context.newPage();
        await page.goto(`${WorkerData.urls.webshop}/${webshop.uri}`);
        return page;
    }

    test('visitors only choose their language when the webshop is multilingual', async ({ page, browser }) => {
        const before = await visit(browser, 'fr-BE');
        await expect(before.getByText('Welkom', { exact: true })).toBeVisible();
        await expect(before.getByRole('button', { name: 'Nederlands' })).toHaveCount(0);

        await openWebshop(page);
        await page.getByRole('heading', { name: 'Omslagfoto, beschrijving, kleur, en externe links', exact: true }).click();
        await page.locator('select').filter({ hasText: 'Meertalig' }).selectOption({ label: 'Meertalig' });
        await page.getByTestId('save-view').getByTestId('save-button').click();
        await expect(page.getByTestId('save-view')).toHaveCount(0);
        expect((await Webshop.getByID(webshop.id))!.meta.defaultLanguage).toBe(Multilingual);

        // Starts in the language of the browser, and not in the one of the organization
        const visitor = await visit(browser, 'fr-BE');
        await expect(visitor.getByText('Bienvenue', { exact: true })).toBeVisible();

        // A link with a language keeps it, also after a reload
        const linked = await (await browser.newContext({ locale: 'fr-BE' })).newPage();
        await linked.goto(`${WorkerData.urls.webshop}/nl/${webshop.uri}`);
        await expect(linked.getByText('Welkom', { exact: true })).toBeVisible();
        await linked.reload();
        await expect(linked.getByText('Welkom', { exact: true })).toBeVisible();

        // Also when the webshop moved to its own domain
        const { webshop: moved } = await TestWebshops.create({ organization, name: 'Verhuisd', customDomainPrefix: 'multilingual' });
        moved.meta.defaultLanguage = Multilingual;
        moved.meta.description = webshop.meta.description;
        await moved.save();
        await linked.goto(`${WorkerData.urls.webshop}/nl/${moved.uri}`);
        await linked.waitForURL(url => url.hostname === moved.domain);
        await expect(linked.getByText('Welkom', { exact: true })).toBeVisible();

        await visitor.getByRole('button', { name: 'Français' }).click();
        await visitor.getByTestId('context-menu-item').filter({ hasText: 'Nederlands' }).click();
        await expect(visitor.getByText('Welkom', { exact: true })).toBeVisible();
        await expect(visitor.getByText('Bienvenue', { exact: true })).toHaveCount(0);
    });

    test('the names of an article and its choices are translated from the article', async ({ page, browser }) => {
        const product = webshop.products[0];
        product.name = TranslatedString.create('Spaghetti');
        product.optionMenus = [OptionMenu.create({
            name: TranslatedString.create('Saus'),
            options: [Option.create({ name: TranslatedString.create('Tomaat') }), Option.create({ name: TranslatedString.create('Kaas') })],
        })];
        webshop.meta.defaultLanguage = Multilingual;
        await webshop.save();

        await openWebshop(page);
        await page.getByRole('heading', { name: 'Productaanbod' }).click();
        await page.locator('.st-list-item').filter({ hasText: 'Spaghetti' }).click();
        const productView = page.locator('.st-view').filter({ has: page.locator('.edit-product-box') }).last();
        await translate(getNameField(productView), 'Spaghetti', 'Spaghetti bolognaise');

        // A view that is opened from the article
        await productView.getByRole('heading', { name: 'Kaas', exact: true }).click();
        const optionView = getView(page, 'Keuze bewerken');
        await translate(getNameField(optionView), 'Kaas', 'Fromage');
        await optionView.getByTestId('save-button').click();
        await expect(optionView).toHaveCount(0);
        await productView.getByTestId('save-button').click();
        await expect(productView).toHaveCount(0);
        await page.locator('.st-view').last().getByTestId('save-button').click();
        await expect.poll(async () => (await Webshop.getByID(webshop.id))!.products[0].name.translations).toEqual({ nl: 'Spaghetti', fr: 'Spaghetti bolognaise' });

        const visitor = await visit(browser, 'fr-BE');
        await visitor.getByTestId('product-box').filter({ hasText: 'Spaghetti bolognaise' }).click();
        const item = visitor.getByTestId('cart-item-view');
        await expect(item.getByText('Fromage', { exact: true })).toBeVisible();
        // Not translated yet
        await expect(item.getByText('Tomaat', { exact: true })).toBeVisible();
    });

    test('the zones, seat categories and texts of a seating plan are translated', async ({ page, browser }) => {
        organization.privateMeta.featureFlags = ['seating-masterplan'];
        await organization.save();
        await page.setViewportSize({ width: 1440, height: 900 });
        const createZone = (name: string, category: string, rows = ['A', 'B', 'C']) => SeatingPlanSection.create({
            name: TranslatedString.create(name),
            rows: rows.map(label => SeatingPlanRow.create({ label, seats: Array.from({ length: 12 }, (_, i) => SeatingPlanSeat.create({ label: `${i + 1}`, category, markings: label === 'A' && i === 0 ? [SeatMarkings.DisabledPerson] : [] })) })),
        });
        const sections = [createZone('Parterre', 'front'), createZone('Balkon', 'back'), createZone('Balkon', 'back', ['D', 'E'])];
        const plan = SeatingPlan.create({
            name: 'Grote zaal',
            wheelchairPolicy: TranslatedString.create('Max. 1 begeleider'),
            sections,
            categories: [
                SeatingPlanCategory.create({ id: 'front', name: TranslatedString.create('Voorste rijen'), price: 5_00_00 }),
                SeatingPlanCategory.create({ id: 'back', name: TranslatedString.create('Gewone plaatsen') }),
            ],
            masterplan: SeatingMasterplan.create({
                zones: sections.map((section, index) => SeatingMasterplanZone.create({ sectionId: section.id, width: 480, height: 140, y: 220 + index * 260 })),
                elements: [SeatingMasterplanElement.create({ width: 320, height: 100, label: TranslatedString.create('Podium'), landmark: true })],
            }),
        });
        webshop.meta.defaultLanguage = Multilingual;
        webshop.meta.seatingPlans = [plan];
        webshop.products[0].type = ProductType.Ticket;
        webshop.products[0].seatingPlanId = plan.id;
        await webshop.save();

        await openWebshop(page);
        await page.getByTestId('edit-seating-plans-button').click();
        await page.locator('.st-list-item').filter({ hasText: 'Grote zaal' }).click();
        const planView = page.locator('.edit-seating-plan-view');

        // Two blocks of one zone: the editor tells when they are not one zone in every language
        await planView.getByTestId('open-zone-button').filter({ hasText: 'Balkon' }).first().click();
        const hint = page.getByTestId('same-name-hint');
        await expect(hint).toContainText('Zones met dezelfde naam');
        await translate(page.getByTestId('zone-name-input'), 'Balkon', 'Balcon');
        await page.getByTestId('zone-name-input').locator('input').first().focus();
        await expect(hint).toContainText('maar in sommige talen dezelfde naam');
        await page.getByTestId('masterplan-zone-row').filter({ hasText: 'Balkon' }).last().click();
        await translate(page.getByTestId('zone-name-input'), 'Balkon', 'Balcon');
        await page.getByTestId('zone-name-input').locator('input').first().focus();
        await expect(hint).toContainText('Zones met dezelfde naam');
        await page.locator('.seating-masterplan-editor .menu').getByText('Podium', { exact: true }).last().click();
        await translate(page.getByTestId('element-label-input'), 'Podium', 'Scène');
        await page.getByTestId('masterplan-done-button').click();
        await expect(page.getByTestId('masterplan-stage')).toHaveCount(0);

        await planView.getByRole('heading', { name: 'Voorste rijen', exact: true }).click();
        const categoryView = getView(page, 'Categorie bewerken');
        await translate(getNameField(categoryView), 'Voorste rijen', 'Premiers rangs');
        await categoryView.getByTestId('save-button').click();
        await expect(categoryView).toHaveCount(0);
        await translate(planView.getByTestId('accessibility-policy-dp'), 'Max. 1 begeleider', 'Max. 1 accompagnateur');
        await planView.getByTestId('save-button').click();
        await expect(planView).toHaveCount(0);

        const saved = (await Webshop.getByID(webshop.id))!.meta.seatingPlans[0];
        expect(saved.sections.map(s => s.name.translations)).toEqual(['Parterre', { nl: 'Balkon', fr: 'Balcon' }, { nl: 'Balkon', fr: 'Balcon' }]);
        expect(saved.masterplan!.elements[0].label.translations).toEqual({ nl: 'Podium', fr: 'Scène' });
        expect(saved.wheelchairPolicy.translations).toEqual({ nl: 'Max. 1 begeleider', fr: 'Max. 1 accompagnateur' });

        const visitor = await visit(browser, 'fr-BE');
        await visitor.getByTestId('product-box').click();
        await visitor.getByTestId('cart-item-view').getByTestId('save-button').click();
        await expect(visitor.getByTestId('seat-category-legend')).toContainText('Premiers rangs');
        await expect(visitor.getByRole('tab', { name: 'Balcon' })).toBeVisible();
    });

    test('an article can not be translated when the webshop has one language', async ({ page }) => {
        await openWebshop(page);
        await page.getByRole('heading', { name: 'Productaanbod' }).click();
        await page.locator('.st-list-item').filter({ hasText: webshop.products[0].name.toString() }).click();
        await expect(page.locator('.edit-product-box input').first()).toHaveValue(webshop.products[0].name.toString());
        await expect(page.getByRole('button', { name: 'Taal wijzigen' })).toHaveCount(0);
    });
});
