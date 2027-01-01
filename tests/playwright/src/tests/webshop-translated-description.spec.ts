// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { OpenAIMocker } from '@stamhoofd/backend/tests/helpers/OpenAIMocker';
import type { Organization } from '@stamhoofd/models';
import { OrganizationFactory, UserFactory, Webshop } from '@stamhoofd/models';
import { Permissions, RichText, STPackageBundle, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { TranslatedRichText } from '@stamhoofd/structures/TranslatedRichText.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { Language } from '@stamhoofd/types/Language';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { DashboardPage, DashboardTab, WorkerData } from '../helpers/index.js';
import { TestWebshops } from '../helpers/test-data/TestWebshops.js';

function richText(text: string) {
    return RichText.create({ html: `<p>${text}</p>`, text });
}

test.describe('Translated webshop description', () => {
    let organization: Organization;
    let webshop: Webshop;

    test.beforeAll(async () => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
        TestUtils.setPermanentEnvironment('locales', { BE: [Language.Dutch, Language.French] });
        organization = await new OrganizationFactory({ packages: [STPackageBundle.Webshops] }).create();
        await STPackageService.updateOrganizationPackages(organization.id);
        webshop = (await TestWebshops.create({ organization })).webshop;
    });

    test.afterAll(async () => {
        await WorkerData.resetDatabase();
    });

    async function storeDescription(description: TranslatedRichText) {
        webshop = (await Webshop.getByID(webshop.id))!;
        webshop.meta.description = description;
        await webshop.save();
    }

    /** The stored text per language, or the text itself when it has no language */
    async function getStoredTexts() {
        const { description } = (await Webshop.getByID(webshop.id))!.meta;
        return description.isDefault
            ? description.text
            : Object.fromEntries(description.languages.map(language => [language, description.getIfExists(language)!.text]));
    }

    async function save(page: Page) {
        await page.getByTestId('save-view').getByTestId('save-button').click();
        await expect(page.getByTestId('save-view')).toHaveCount(0);
    }

    function getEditors(page: Page) {
        return page.locator('.t-wysiwyg-text-input .ProseMirror');
    }

    async function openLanguageMenu(page: Page) {
        await page.locator('.st-input-box').filter({ has: getEditors(page) }).locator('button.translate').click();
    }

    async function openDescriptionOf(page: Page) {
        await page.getByRole('heading', { name: 'Omslagfoto, beschrijving, kleur, en externe links', exact: true }).click();
    }

    async function openWebshop(page: Page, options: { platformAdmin?: boolean } = {}) {
        const permissions = Permissions.create({ level: PermissionLevel.Full });
        const user = await new UserFactory(options.platformAdmin ? { globalPermissions: permissions } : { organization, permissions }).create();
        const token = JSON.stringify(new TokenStruct(await SessionService.createSession(user)).encode({ version: Version }));
        await page.addInitScript(({ id, token }) => window.localStorage.setItem('token-' + id, token), { id: options.platformAdmin ? 'platform' : organization.id, token });

        const dashboard = new DashboardPage(page);
        await dashboard.openOrganizationDashboard({ organizationUri: organization.uri });
        await dashboard.openTab(DashboardTab.Webshops);
        await page.getByTestId('webshop-menu-item').filter({ hasText: webshop.meta.name.toString() }).click();
    }

    test('keeps every language when the description is edited again after a save', async ({ page }) => {
        await storeDescription(TranslatedRichText.create(richText('Welkom')));
        await openWebshop(page);

        const editors = getEditors(page);
        const openDescription = () => openDescriptionOf(page);
        async function chooseLanguages(...names: string[]) {
            // The menu closes after every choice
            for (const name of names) {
                await openLanguageMenu(page);
                await page.getByTestId('context-menu-item').filter({ hasText: name }).click();
                await expect(page.getByTestId('context-menu-item')).toHaveCount(0);
            }
        }

        // From a text without a language to two languages
        await openDescription();
        await expect(editors).toHaveText(['Welkom']);
        await chooseLanguages('Nederlands', 'Frans');
        await expect(editors).toHaveCount(2);
        await editors.nth(1).fill('Bienvenue');
        await save(page);
        expect(await getStoredTexts()).toEqual({ nl: 'Welkom', fr: 'Bienvenue' });

        // Again without a reload: this uses the answer of the first save
        await openDescription();
        await expect(editors).toHaveText(['Welkom', 'Bienvenue']);
        await editors.nth(0).fill('Dag iedereen');
        await save(page);
        expect(await getStoredTexts()).toEqual({ nl: 'Dag iedereen', fr: 'Bienvenue' });

        // And back to a text without a language
        await openDescription();
        await chooseLanguages('Geen vertaling');
        await page.getByTestId('centered-message-button').filter({ hasText: 'Verwijderen' }).click();
        await expect(editors).toHaveText(['Dag iedereen']);
        await save(page);
        await openDescription();
        await editors.nth(0).fill('Tot straks');
        await save(page);
        expect(await getStoredTexts()).toBe('Tot straks');
    });

    test('a platform admin translates the description automatically', async ({ page }) => {
        const mocker = new OpenAIMocker();
        mocker.start();
        try {
            await storeDescription(TranslatedRichText.create({ [Language.Dutch]: richText('Welkom') }));
            await openWebshop(page, { platformAdmin: true });
            await openDescriptionOf(page);

            let release = () => {};
            const released = new Promise<void>(resolve => release = resolve);
            await page.route('**/translate', async (route) => {
                await released;
                await route.continue();
            });
            const editors = getEditors(page);
            await editors.nth(0).fill('Dag iedereen');
            await openLanguageMenu(page);
            await page.getByTestId('context-menu-item').filter({ hasText: 'Automatisch vertalen naar alle talen' }).click();

            // Not saved while the translation is running
            await page.getByTestId('save-view').getByTestId('save-button').click();
            await expect(page.getByText('Wacht tot de automatische vertaling klaar is')).toBeVisible();
            await expect(page.getByTestId('save-view')).toBeVisible();
            release();

            // The translation can be changed before it is saved
            await expect(editors).toHaveText(['Dag iedereen', '[French] Dag iedereen']);
            await editors.nth(1).fill('Bienvenue');
            await save(page);
            expect(await getStoredTexts()).toEqual({ nl: 'Dag iedereen', fr: 'Bienvenue' });
        } finally {
            mocker.stop();
        }
    });

    test('an admin of the organization can not translate automatically', async ({ page }) => {
        await storeDescription(TranslatedRichText.create({ [Language.Dutch]: richText('Welkom') }));
        await openWebshop(page);
        await openDescriptionOf(page);
        await openLanguageMenu(page);
        await expect(page.getByTestId('context-menu-item').filter({ hasText: 'Frans' })).toBeVisible();
        await expect(page.getByTestId('context-menu-item').filter({ hasText: 'Automatisch vertalen' })).toHaveCount(0);
    });

    test('shows visitors the description in their language', async ({ page }) => {
        await storeDescription(TranslatedRichText.create({
            [Language.Dutch]: richText('Welkom'),
            [Language.French]: richText('Bienvenue'),
        }));
        for (const [language, text, other] of [['nl', 'Welkom', 'Bienvenue'], ['fr', 'Bienvenue', 'Welkom']]) {
            await page.goto(`${WorkerData.urls.webshop}/${language}/${webshop.uri}`);
            await expect(page.getByText(text, { exact: true })).toBeVisible();
            await expect(page.getByText(other, { exact: true })).toHaveCount(0);
        }
    });
});
