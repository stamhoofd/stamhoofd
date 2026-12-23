// test should always be imported first
import { test, setup } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import {
    Organization,
    OrganizationFactory,
    RegisterCodeFactory,
} from '@stamhoofd/models';
import { AcquisitionType } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { OnboardingScenario } from '../flows/OnboardingScenario.js';
import { WorkerData } from '../helpers/index.js';
import { selectCountry } from '../helpers/selectCountry.js';

/**
 * Onboarding a new organization
 */
test.describe('Onboarding', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test.afterAll(async () => {
        await WorkerData.resetDatabase();
    });

    test('happy path', async ({ page, pages }) => {
        await pages.dashboard.goto();

        // click signup
        await pages.dashboard.startSignup();

        const name = 'Vereniging ' + Math.floor(Math.random() * 1000000);

        // step 1
        await (new SignupGeneralPage(page)).completeHappyFlow({
            name,
            type: 'Jeugd',
            city: 'Wetteren',
            country: 'BE',
        });

        // step 2
        await (new SignupAccountPage(page)).completeHappyFlow({
            firstName: 'voornaam',
            lastName: 'achternaam',
            email: 'test@test.be',
            password: 'testAbc123456',
        });

        // fill in code
        await (new ConfirmEmailPage(page)).fillCode('111111');

        // wait for data-testid element to appear (h1 with name of organization)
        await page.locator('.account-switcher').waitFor();

        // check if page contains name of organization
        await expect(page.getByTestId('app-name')).toContainText(
            name,
        );

        const onboarding = new OnboardingScenario({ page });
        await onboarding.assertStartOnboardingPage();
    });

    test('happy path via direct /aansluiten URL', async ({ page, pages }) => {
        await pages.dashboard.goto();

        // click signup
        await pages.dashboard.startSignup();

        const name = 'Vereniging ' + Math.floor(Math.random() * 1000000);

        const signupPage = new SignupGeneralPage(page);
        await signupPage.goto({});

        // step 1
        await (signupPage).completeHappyFlow({
            name,
            type: 'Jeugd',
            city: 'Wetteren',
            country: 'BE',
        });

        // step 2
        await (new SignupAccountPage(page)).completeHappyFlow({
            firstName: 'voornaam',
            lastName: 'achternaam',
            email: 'test@test.be',
            password: 'testAbc123456',
        });

        // fill in code
        await (new ConfirmEmailPage(page)).fillCode('111111');

        // wait for data-testid element to appear (h1 with name of organization)
        await page.locator('.account-switcher').waitFor();

        // check if page contains name of organization
        await expect(page.getByTestId('app-name')).toContainText(
            name,
        );

        const onboarding = new OnboardingScenario({ page });
        await onboarding.assertStartOnboardingPage();
    });

    test.describe('organization name', () => {
        test('should show error if empty', async ({ page, pages }) => {
            await pages.dashboard.goto();

            // click signup
            await pages.dashboard.startSignup();

            // step 1
            const step1 = new SignupGeneralPage(page);
            await step1.selectType('Jeugd');
            await step1.fillCity('Wetteren');
            await step1.selectCountry('BE');
            await step1.checkRecommended();
            await step1.goNext();

            // check if error is shown
            await expect(page.getByTestId('name-box')).toContainText('Vul de naam van jouw vereniging in');
        });

        test('should show error if too short', async ({ page, pages }) => {
            await pages.dashboard.goto();

            // click signup
            await pages.dashboard.startSignup();

            // step 1
            const step1 = new SignupGeneralPage(page);
            await step1.fillName('abc');
            await step1.selectType('Jeugd');
            await step1.fillCity('Wetteren');
            await step1.selectCountry('BE');
            await step1.checkRecommended();

            // A name the validation rejects does not offer the shortcut in the navigation bar
            await expect(page.getByTestId('signup-next-navigation-button')).toHaveCount(0);
            await step1.goNext();

            // check if error is shown
            await expect(page.getByTestId('name-box')).toContainText('Kijk de naam van je organisatie na, deze is te kort. Vul eventueel aan met de gemeente.');

            await step1.fillName('abcd');
            await expect(page.getByTestId('signup-next-navigation-button')).toHaveCount(1);
        });

        test('should show error if too long', async ({ page, pages }) => {
            await pages.dashboard.goto();

            // click signup
            await pages.dashboard.startSignup();

            // step 1
            const step1 = new SignupGeneralPage(page);
            await step1.fillName('a'.repeat(101));
            await step1.selectType('Jeugd');
            await step1.fillCity('Wetteren');
            await step1.selectCountry('BE');
            await step1.checkRecommended();
            await step1.goNext();

            // check if error is shown
            await expect(page.getByTestId('name-box')).toContainText('De naam van jouw vereniging is te lang');
        });

        test('should show error if exists', async ({ page, pages }) => {
            // create existing organization
            await new OrganizationFactory({
                name: 'existingName',
            }).create();

            await pages.dashboard.goto();

            // click signup
            await pages.dashboard.startSignup();

            // step 1
            const step1 = new SignupGeneralPage(page);
            await step1.fillName('existingName');
            await step1.selectType('Jeugd');
            await step1.fillCity('Wetteren');
            await step1.selectCountry('BE');
            await step1.checkRecommended();
            await step1.goNext();

            // check if error is shown
            await expect(page.getByTestId('name-box')).toContainText('Er bestaat al een vereniging met deze naam');
        });
    });

    test.describe('password', () => {
        test('should show error if too short', async ({ page, pages }) => {
            await pages.dashboard.goto();

            // click signup
            await pages.dashboard.startSignup();

            const name = 'Vereniging ' + Math.floor(Math.random() * 1000000);

            // step 1
            await (new SignupGeneralPage(page)).completeHappyFlow({
                name,
                type: 'Jeugd',
                city: 'Wetteren',
                country: 'BE',
            });

            // step 2
            const step2 = new SignupAccountPage(page);
            await step2.fillFirstName('voornaam');
            await step2.fillLastName('achternaam');
            await step2.fillEmail('test@test.be');
            await step2.fillPassword('short');
            await step2.checkDataAgreement();
            await step2.checkAll();
            await step2.goNext();

            // check if error is shown
            await expect(page.getByTestId('password-box')).toContainText('Jouw wachtwoord moet uit minstens 8 karakters bestaan.');
        });

        test('should show error if empty', async ({ page, pages }) => {
            await pages.dashboard.goto();

            // click signup
            await pages.dashboard.startSignup();

            const name = 'Vereniging ' + Math.floor(Math.random() * 1000000);

            // step 1
            await (new SignupGeneralPage(page)).completeHappyFlow({
                name,
                type: 'Jeugd',
                city: 'Wetteren',
                country: 'BE',
            });

            // step 2
            const step2 = new SignupAccountPage(page);
            await step2.fillFirstName('voornaam');
            await step2.fillLastName('achternaam');
            await step2.fillEmail('test@test.be');
            await step2.checkDataAgreement();
            await step2.checkAll();
            await step2.goNext();

            // check if error is shown
            await expect(page.getByTestId('password-box')).toContainText('Jouw wachtwoord moet uit minstens 8 karakters bestaan.');
        });
    });

    test.describe('registration period', () => {
        // The clock is pinned in the past, so the session never looks expired to the browser.
        const cases = [
            { name: 'second semester in March', now: new Date('2026-03-15T12:00:00Z'), semester: '2' },
            { name: 'first semester in October', now: new Date('2026-10-15T12:00:00Z'), semester: '1' },
        ];

        for (const { name, now, semester } of cases) {
            test(`should preselect the ${name}`, async ({ page, pages }) => {
                await page.clock.install({ time: now });
                await page.clock.resume();

                await pages.dashboard.goto();
                await pages.dashboard.startSignup();

                await (new SignupGeneralPage(page)).completeHappyFlow({
                    name: 'Vereniging ' + Math.floor(Math.random() * 1000000),
                    type: 'Jeugd',
                    city: 'Wetteren',
                    country: 'BE',
                });

                await (new SignupAccountPage(page)).completeHappyFlow({
                    firstName: 'voornaam',
                    lastName: 'achternaam',
                    email: 'test@test.be',
                    password: 'testAbc123456',
                });

                await (new ConfirmEmailPage(page)).fillCode('111111');

                // Start the member administration onboarding and skip the organization type step
                await page.getByTestId('onboarding-start-view').locator('.onboarding-option').first().click();
                await page.getByTestId('save-button').filter({ visible: true }).first().click();

                await page.getByText('Per semester', { exact: true }).click();
                await expect(page.locator('.st-input-box', { hasText: 'Welk semester?' }).locator('select')).toHaveValue(semester);
            });
        }
    });

    test.describe('registerCode', () => {
        test('happy flow', async ({ page }) => {
            const name = 'Vereniging ' + Math.floor(Math.random() * 1000000);
            const referrer = await (new OrganizationFactory({ name: 'referrer' })).create();
            const registerCode = await (new RegisterCodeFactory({ organization: referrer })).create();

            // step 1
            const step1 = new SignupGeneralPage(page);
            await step1.goto({ query: { code: registerCode.code, org: referrer.name } });
            await step1.fillName(name);
            await step1.selectType('Jeugd');
            await step1.fillCity('Wetteren');
            await step1.selectCountry('BE');
            // do not check recommended (should happen automatically)

            // acquisition type selection should not be visible
            await expect(page.getByTestId('acquisition-title')).not.toBeVisible();
            await expect(page.getByTestId('referrer-success-message')).toBeVisible();

            await step1.goNext();

            // step 2
            await (new SignupAccountPage(page)).completeHappyFlow({
                firstName: 'voornaam',
                lastName: 'achternaam',
                email: 'test@test.be',
                password: 'testAbc123456',
            });

            // fill in code
            await (new ConfirmEmailPage(page)).fillCode('111111');

            // wait for data-testid element to appear (h1 with name of organization)
            await page.locator('.account-switcher').waitFor();

            // check if page contains name of organization
            await expect(page.getByTestId('app-name')).toContainText(
                name,
            );

            const onboarding = new OnboardingScenario({ page });
            await onboarding.assertStartOnboardingPage();

            // check if organization has acquisitionType Recommended
            const newOrganization = await Organization.select().where('name', name).first(true);
            expect(newOrganization.privateMeta.acquisitionTypes).toHaveLength(1);
            expect(newOrganization.privateMeta.acquisitionTypes).toContain(AcquisitionType.Recommended);

            // todo: check if code was applied
        });

        test('retries the original referral after a temporary lookup failure', async ({ page }) => {
            const referrer = await (new OrganizationFactory({ name: 'referrer-retry' })).create();
            const { code } = await (new RegisterCodeFactory({ organization: referrer })).create();
            const lookup = `**/register-code/${code.toUpperCase()}`;
            await page.route(lookup, route => route.fulfill({
                status: 503,
                json: { errors: [{ id: 'lookup', code: 'unavailable', message: 'Referral service unavailable', human: 'Probeer opnieuw.' }] },
            }), { times: 1 });
            const form = new SignupGeneralPage(page);
            await form.goto({ query: { code, org: referrer.name } });
            await expect(page.getByTestId('signup-form')).toContainText('Probeer opnieuw.');
            await form.fillName('Vereniging ' + Math.floor(Math.random() * 1000000));
            await form.selectType('Jeugd');
            await form.fillCity('Wetteren');
            await form.selectCountry('BE');
            const retried = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/register-code/' + code.toUpperCase()) && response.ok());
            await form.goNext();
            await retried;
            await expect(page.getByTestId('first-name-input')).toBeVisible();
        });

        test('should show error if invalid', async ({ page }) => {
            // step 1
            const step1 = new SignupGeneralPage(page);
            await step1.goto({ query: { code: 'invalidCode', org: 'invalidOrg' } });
            await step1.fillName('Vereniging');
            await step1.selectType('Jeugd');
            await step1.fillCity('Wetteren');
            await step1.selectCountry('BE');

            // wait for name input to appear
            await expect(page.getByTestId('signup-form')).toContainText('De gebruikte doorverwijzingslink is niet meer geldig');

            // checkboxes for acquisition types should be visible
            await expect(page.getByTestId('acquisition-title')).toBeVisible();

            // referrer success message should not be visible
            await expect(page.getByTestId('referrer-success-message')).not.toBeVisible();
        });
    });
});

// pages
class SignupGeneralPage {
    constructor(public readonly page: Page) {
    }

    async goto({ query }: { query?: { code: string; org: string } }) {
        let url = WorkerData.urls.dashboard + '/aansluiten';
        if (query) {
            url += '?code=' + encodeURIComponent(query.code) + '&org=' + encodeURIComponent(query.org);
        }
        await this.page.goto(url);
    }

    async selectType(type: string) {
        await this.page
            .getByTestId('organization-type-option')
            .filter({ hasText: type })
            .click();
    }

    async fillName(name: string) {
        await this.page
            .getByTestId('organization-name-input')
            .fill(name);
    }

    async fillCity(city: string) {
        await this.page.getByTestId('city-only-input').fill(city);
    }

    async selectCountry(country: string) {
        await selectCountry(this.page, this.page, country);
    }

    async checkRecommended() {
        await this.checkAquisitionTypes([AcquisitionType.Recommended]);
    }

    async checkAquisitionTypes(acquisitionTypes: AcquisitionType[]) {
        for (const acquisitionType of acquisitionTypes) {
            await this.page.getByTestId('acquisition-' + acquisitionType).check();
        }
    }

    async goNext() {
        await this.page.getByTestId('signup-next-button').click();
    }

    async completeHappyFlow({ name, type, city, country }: { name: string; type: string; city: string; country: string }) {
        await this.selectType(type);
        await this.fillName(name);
        await this.fillCity(city);
        await this.selectCountry(country);
        await this.checkRecommended();
        await this.goNext();
    }
}

class SignupAccountPage {
    constructor(public readonly page: Page) {

    }

    async fillFirstName(firstName: string) {
        await this.page.getByTestId('first-name-input').fill(firstName);
    }

    async fillLastName(lastName: string) {
        await this.page.getByTestId('last-name-input').fill(lastName);
    }

    async fillEmail(email: string) {
        await this.page.getByTestId('email-input').fill(email);
    }

    async fillPassword(password: string) {
        await this.page.getByTestId('password-input').fill(password);
    }

    async checkAll() {
        await this.checkPrivacy();
        await this.checkTerms();
        await this.checkDataAgreement();
    }

    async checkPrivacy() {
        await this.page.getByTestId('accept-privacy-input').check();
    }

    async checkTerms() {
        await this.page.getByTestId('accept-terms-input').check();
    }

    async checkDataAgreement() {
        await this.page.getByTestId('accept-data-agreement-input').check();
    }

    async goNext() {
        await this.page.getByTestId('signup-account-button').click();
    }

    async completeHappyFlow({ firstName, lastName, email, password }: { firstName: string; lastName: string; email: string; password: string }) {
        await this.fillFirstName(firstName);
        await this.fillLastName(lastName);
        await this.fillEmail(email);
        await this.fillPassword(password);
        await this.checkAll();
        await this.goNext();
    }
}

class ConfirmEmailPage {
    constructor(public readonly page: Page) {}

    async fillCode(code: string) {
        const input = this.page.getByTestId('code-input');
        await input.locator('input').nth(0).fill(code);
    }
}
