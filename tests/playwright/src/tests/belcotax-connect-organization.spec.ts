// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { belcotaxRepresentatives, ssoUserPassword } from '@stamhoofd/cli';
import type { Organization, User } from '@stamhoofd/models';
import { BelcotaxConnection, DocumentTemplate, DocumentTemplateFactory, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { Address, appToUri, Company, DocumentStatus, Permissions, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { BelcotaxFeatureFlag } from '@stamhoofd/structures/belcotax/BelcotaxConnection.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { Country } from '@stamhoofd/types/Country';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { Formatter } from '@stamhoofd/utility';
import nock from 'nock';
import { fodLoginEmail } from '../helpers/belcotax.js';
import { WorkerData } from '../helpers/index.js';

async function loginAs({ page, user }: { page: Page; user: User }) {
    const token = await SessionService.createSession(user);
    const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));
    const organizationId = user.organizationId;
    await page.addInitScript(({ organizationId, tokenString }) => {
        window.localStorage.setItem('token-' + organizationId, tokenString);
    }, { organizationId, tokenString });
}

async function selectTab(page: Page, tabId: string) {
    await expect(page.locator('[data-testid="tab-button"]:visible').first()).toBeVisible();
    const directTab = page.locator(`[data-testid="tab-button"][data-tab-id="${tabId}"]:visible`).first();
    if (await directTab.count() > 0) {
        await directTab.click();
        return;
    }
    await page.locator('[data-testid="tab-button"][data-tab-id="more"]:visible').first().click();
    await page.locator(`[data-testid="tab-dropdown-item"][data-tab-id="${tabId}"]:visible`).first().click();
}

function activePopup(page: Page) {
    return page.locator('div.popup.focused').last();
}

/**
 * The login of a legal representative at FOD Financiën, played by the Belcotax realm of the e2e
 * SSO server. Keycloak remembers a consent that was given, so the consent screen is optional.
 */
async function loginAtFod(page: Page, email: string, consent: 'accept' | 'refuse') {
    await page.locator('#username').fill(fodLoginEmail(email));
    await page.locator('#password').fill(ssoUserPassword);
    await page.locator('#kc-login').click();

    const consentScreen = page.getByText('Fiscale fiches indienen bij Belcotax-on-web');
    const dashboard = page.getByTestId('tab-button').first();
    await expect(consentScreen.or(dashboard).first()).toBeVisible({ timeout: 15_000 });
    if (await consentScreen.isVisible()) {
        await page.locator(consent === 'accept' ? '#kc-login' : '#kc-cancel').click();
    }
}

const [representative, otherRepresentative, refusingRepresentative] = belcotaxRepresentatives;

/**
 * Connecting a company through the local stand-in for FOD Financiën. "Not a legal representative"
 * can't be produced by Keycloak and is covered by the API tests.
 */
test.describe('Belcotax connection @belcotax-connect', () => {
    let organization: Organization;

    test.beforeAll(() => {
        // The API of this worker calls Keycloak itself (discovery, tokens, keys). nock, loaded by
        // the mockers of the backend helpers, can't pass those requests through.
        nock.restore();
        TestUtils.setPermanentEnvironment('userMode', 'organization');
        TestUtils.setPermanentEnvironment('singleOrganization', undefined);
    });

    async function createFiscalTemplate(year: number) {
        return await new DocumentTemplateFactory({
            organizationId: organization.id,
            groups: [],
            type: 'fiscal',
            year,
            status: DocumentStatus.Draft,
        }).create();
    }

    /**
     * Waits until the dashboard knows whether the organization has a fiscal template that goes to Belcotax
     */
    async function openSettings(page: Page) {
        const templatesCounted = page.waitForResponse(r => new URL(r.url()).pathname.endsWith('/organization/document-templates/count'));
        await selectTab(page, 'settings');
        const response = await templatesCounted;
        expect(response.status()).toBe(200);
        return (await response.json() as { count: number }).count;
    }

    test.beforeEach(async ({ page }) => {
        const address = Address.create({ street: 'Kerkstraat', number: '1', postalCode: '9000', city: 'Gent', country: Country.Belgium });
        organization = await new OrganizationFactory({}).create();
        organization.meta.companies = [
            Company.create({ name: 'Jeugdhuis De Kelder vzw', companyNumber: '0662.348.959', address }),
            Company.create({ name: 'Chiro Sint-Jan', address }),
        ];
        organization.privateMeta.featureFlags = [BelcotaxFeatureFlag];
        await organization.save();
        // A draft is enough: the company can be connected before publishing
        await createFiscalTemplate(2026);

        const admin = await new UserFactory({
            organization,
            email: `belcotax-${Math.random().toString(36).slice(2)}@example.com`,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        await loginAs({ page, user: admin });
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}`);
        await openSettings(page);
        await page.getByTestId('open-belcotax-settings').click();
    });

    test.afterAll(async () => {
        nock.activate();
        await WorkerData.resetDatabase();
    });

    function company(page: Page) {
        return activePopup(page).getByTestId('belcotax-company');
    }

    async function expectRefusal(page: Page, reason: string) {
        const dialog = page.getByTestId('centered-message').last();
        await expect(dialog).toContainText('Koppelen met Belcotax is niet gelukt', { timeout: 15_000 });
        await expect(dialog).toContainText(reason);
        await dialog.getByRole('button').first().click();

        await expect(company(page).getByTestId('belcotax-status')).toHaveText('Niet gekoppeld');
        expect(await BelcotaxConnection.getFor(organization.id, representative.companyNumber)).toBeNull();
    }

    test('the settings hide Belcotax without a fiscal template from 2026', async ({ page }) => {
        await expect(page.getByTestId('belcotax-settings-view')).toBeVisible();
        const [template] = await DocumentTemplate.where({ organizationId: organization.id });
        template.deletedAt = new Date();
        await template.save();
        await createFiscalTemplate(2025);

        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}`);
        expect(await openSettings(page)).toBe(0);
        await expect(page.getByTestId('OpenEmailTemplatesSettingsButton')).toBeVisible();
        await expect(page.getByTestId('open-belcotax-settings')).toHaveCount(0);

        // The settings stay open below the other tabs
        await createFiscalTemplate(2026);
        await selectTab(page, 'onboarding');
        expect(await openSettings(page)).toBe(1);
        await expect(page.getByTestId('open-belcotax-settings')).toBeVisible();
    });

    test('a legal representative connects a company', async ({ page }) => {
        // A company without a KBO number can't be connected
        await expect(company(page)).toHaveCount(1);
        await expect(company(page)).toContainText('Jeugdhuis De Kelder vzw');
        await expect(company(page)).toContainText('0662.348.959');
        await expect(company(page).getByTestId('belcotax-status')).toHaveText('Niet gekoppeld');

        await company(page).getByTestId('belcotax-connect').click();
        await loginAtFod(page, representative.email, 'accept');

        await expect(page.getByText('De koppeling met Belcotax is gelukt')).toBeVisible({ timeout: 15_000 });
        await expect(company(page).getByTestId('belcotax-status')).toHaveText('Gekoppeld');
        await expect(company(page)).toContainText('An Claes');
        await expect(company(page).getByTestId('belcotax-connect')).toHaveText('Opnieuw koppelen');
        expect(new URL(page.url()).searchParams.get('belcotax_result')).toBeNull();
        expect(new URL(page.url()).searchParams.get('belcotax_key')).toBeNull();

        const connection = await BelcotaxConnection.getFor(organization.id, representative.companyNumber);
        expect(connection?.representativeName).toBe('An Claes');
        expect(connection?.hasAuthProblem).toBe(false);
        await expect(company(page).getByTestId('belcotax-connected-at')).toHaveText(Formatter.date(connection!.connectedAt));

        // The result is not handled again when the page is opened again
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('belcotax-settings-view')).toHaveCount(0);
        await page.getByTestId('open-belcotax-settings').click();
        await expect(company(page).getByTestId('belcotax-status')).toHaveText('Gekoppeld');
        await expect(page.getByTestId('centered-message')).toHaveCount(0);
    });

    test('closing the page while it completes the login does not stop the connection', async ({ page }) => {
        await company(page).getByTestId('belcotax-connect').click();
        await expect(page.locator('#username')).toBeVisible({ timeout: 15_000 });

        let release = () => {};
        const closed = new Promise<void>((resolve) => {
            release = resolve;
        });
        await page.route('**/belcotax/connect/complete', async (route) => {
            await closed;
            await route.continue();
        });
        const completing = page.waitForRequest('**/belcotax/connect/complete');
        await loginAtFod(page, representative.email, 'accept');
        await completing;
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('belcotax-settings-view')).toHaveCount(0);
        release();

        await expect(page.getByText('De koppeling met Belcotax is gelukt')).toBeVisible({ timeout: 15_000 });
        expect(await BelcotaxConnection.getFor(organization.id, representative.companyNumber)).not.toBeNull();
    });

    test('two logins in the same browser do not get in each other\'s way', async ({ page }) => {
        await company(page).getByTestId('belcotax-connect').click();
        await expect(page.locator('#username')).toBeVisible({ timeout: 15_000 });
        const firstLogin = page.url();

        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}`);
        await openSettings(page);
        await page.getByTestId('open-belcotax-settings').click();
        await company(page).getByTestId('belcotax-connect').click();
        await expect(page.locator('#username')).toBeVisible({ timeout: 15_000 });

        await page.goto(firstLogin);
        await loginAtFod(page, representative.email, 'accept');
        await expect(page.getByText('De koppeling met Belcotax is gelukt')).toBeVisible({ timeout: 15_000 });
    });

    test('a login that was started in another browser gives no connection', async ({ page }) => {
        await company(page).getByTestId('belcotax-connect').click();
        await expect(page.locator('#username')).toBeVisible({ timeout: 15_000 });
        const loginUrl = page.url();

        // Someone else is sent the link: this browser no longer knows that it started the login
        await page.goto(WorkerData.urls.dashboard);
        await page.evaluate(() => {
            for (const key of Object.keys(localStorage).filter(k => k.startsWith('belcotax-connect-state'))) {
                localStorage.removeItem(key);
            }
        });
        await page.goto(loginUrl);
        await loginAtFod(page, representative.email, 'accept');

        await expectRefusal(page, 'niet in deze browser gestart');
    });

    test('a login that comes back without the cookie of the browser that started it gives no connection', async ({ page }) => {
        await company(page).getByTestId('belcotax-connect').click();
        await expect(page.locator('#username')).toBeVisible({ timeout: 15_000 });
        const cookies = await page.context().cookies(WorkerData.urls.api);
        expect(cookies.filter(c => c.name.startsWith('__Host-belcotax-login-'))).toMatchObject([{ httpOnly: true, secure: true, sameSite: 'Lax' }]);
        await page.context().clearCookies({ name: /^__Host-belcotax-login-/ });

        await loginAtFod(page, representative.email, 'accept');
        await expectRefusal(page, 'andere browser');
    });

    test('a connection FOD refused asks to connect again', async ({ page }) => {
        await expect(company(page).getByTestId('belcotax-status')).toHaveText('Niet gekoppeld');

        const connection = new BelcotaxConnection();
        connection.organizationId = organization.id;
        connection.companyNumber = representative.companyNumber;
        connection.representativeName = 'An Claes';
        connection.refreshToken = null;
        connection.validUntil = new Date(Date.now() + 24 * 60 * 60 * 1000);
        await connection.save();

        // Opening the page again loads the connections again
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('belcotax-settings-view')).toHaveCount(0);
        await page.getByTestId('open-belcotax-settings').click();

        await expect(company(page).getByTestId('belcotax-status')).toHaveText('Opnieuw koppelen nodig');
        await expect(company(page).getByTestId('belcotax-auth-problem')).toBeVisible();
        await expect(company(page).getByTestId('belcotax-connect')).toHaveText('Opnieuw koppelen');
    });

    test('a representative who refuses consent changes nothing', async ({ page }) => {
        await company(page).getByTestId('belcotax-connect').click();
        await loginAtFod(page, refusingRepresentative.email, 'refuse');
        await expectRefusal(page, 'geen toestemming');
    });

    test('a login for another company is refused', async ({ page }) => {
        await company(page).getByTestId('belcotax-connect').click();
        await loginAtFod(page, otherRepresentative.email, 'accept');
        await expectRefusal(page, '0663.895.516');
    });
});
