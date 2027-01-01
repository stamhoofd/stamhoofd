// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { KboMocker, MollieMocker, PayconiqMocker, StripeMocker, ViesMocker } from '@stamhoofd/backend/tests/helpers';
import { Organization, OrganizationFactory, StripeAccount, UserFactory, Webshop, WebshopFactory } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { Company, MollieOnboarding, PaymentMethod, Permissions, ResourcePermissions, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { CompanyLegalForm } from '@stamhoofd/structures/CompanyLegalForm.js';
import { MollieRequiredScopes } from '@stamhoofd/structures/MollieScopes.js';
import { MollieStatus } from '@stamhoofd/structures/OrganizationPrivateMetaData.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { DashboardPage, DashboardTab } from '../helpers/page/DashboardPage.js';
import { waitForAnimationEnd } from '../helpers/page/TableHelper.js';
import { WorkerData } from '../helpers/worker/WorkerData.js';

test.describe('Payment accounts', () => {
    let stripeMocker: StripeMocker;
    let mollieMocker: MollieMocker;
    /** Only started in tests that look up a company. */
    let kbo: KboMocker;
    let vies: ViesMocker;
    let organization: Organization;

    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'platform');
    });

    test.beforeEach(async () => {
        stripeMocker = new StripeMocker();
        stripeMocker.start();
        mollieMocker = new MollieMocker();
        mollieMocker.start();
        PayconiqMocker.setup();
        kbo = new KboMocker();
        vies = new ViesMocker();
        vies.start();
        organization = await new OrganizationFactory({}).create();
    });

    test.afterEach(() => {
        stripeMocker.stop();
        mollieMocker.stop();
        PayconiqMocker.reset();
        kbo.stop();
        vies.stop();
    });

    async function login(page: Page, permissions: Permissions) {
        const user = await new UserFactory({ organization, permissions, firstName: 'Alex', lastName: 'Demo' }).create();
        const token = new TokenStruct(await SessionService.createSession(user));
        await page.addInitScript(
            (tokenString) => {
                window.localStorage.removeItem('user-platform');
                window.localStorage.setItem('token-platform', tokenString);
            },
            JSON.stringify(token.encode({ version: Version })),
        );
    }

    async function openPaymentAccounts(page: Page) {
        await login(page, Permissions.create({ level: PermissionLevel.Full }));
        await page.goto(
            WorkerData.urls.dashboard
                + '/beheerders/'
                + organization.uri
                + '/start/betaal-accounts',
        );
        await expect(page.getByRole('heading', { name: 'Betaalaccounts' }).first()).toBeVisible();
    }

    async function openWebshopPaymentMethods(page: Page, webshopName: string) {
        const dashboard = new DashboardPage(page);
        await page.goto(dashboard.getOrganizationDashboardUrl(organization.uri));
        await dashboard.openTab(DashboardTab.Webshops);
        await page.getByTestId('webshop-menu-item').filter({ hasText: webshopName }).click();
        await page.getByRole('heading', { name: 'Betaalmethodes', exact: true }).click();
    }

    test('Bancontact Pay can be connected, changed and disconnected', async ({ page }) => {
        await openPaymentAccounts(page);
        const account = page.getByTestId('payconiq-account');
        const dialog = page.getByTestId('centered-message');
        const input = dialog.getByRole('textbox', { name: 'API-key' });

        await test.step('a refused API key keeps the message open', async () => {
            await page.getByTestId('add-payment-account').click();
            await page.getByTestId('context-menu-item').filter({ hasText: 'Bancontact Pay' }).click();
            await input.fill(PayconiqMocker.invalidApiKey);
            await dialog.getByRole('button', { name: 'Koppelen' }).click();
            await expect(dialog.locator('.error-box')).toBeVisible();
            await expect(account).toHaveCount(0);
        });

        await test.step('a valid API key adds the account to the list', async () => {
            await input.fill('first-key');
            await dialog.getByRole('button', { name: 'Koppelen' }).click();
            await expect(dialog).toHaveCount(0);
            await expect(account).toContainText('Demovereniging');
            await expect(account).toContainText('BE56');
        });

        await test.step('the API key can be changed', async () => {
            await account.getByRole('button').click();
            await page.getByTestId('context-menu-item').filter({ hasText: 'API-key wijzigen' }).click();
            await expect(input).toHaveValue('');
            await input.fill('second-key');
            await dialog.getByRole('button', { name: 'Opslaan' }).click();
            await expect(dialog).toHaveCount(0);

            const saved = (await Organization.getByID(organization.id))!;
            expect(saved.privateMeta.payconiqAccounts.map(a => a.apiKey)).toEqual(['second-key']);
        });

        await test.step('disconnecting removes the account', async () => {
            await account.getByRole('button').click();
            await page.getByTestId('context-menu-item').filter({ hasText: 'Loskoppelen' }).click();
            await dialog.getByRole('button', { name: 'Loskoppelen' }).click();
            await expect(account).toHaveCount(0);
        });
    });

    test('A Stripe account shows its balance and why a payment method is not available', async ({ page }) => {
        const account = await stripeMocker.createStripeAccount(organization.id);
        stripeMocker.balances.set(account.accountId, { available: 12_50 });
        stripeMocker.accountChanges.set(account.accountId, {
            capabilities: { card_payments: 'active', bancontact_payments: 'active', ideal_payments: 'inactive' },
        });
        stripeMocker.capabilities.set(account.accountId, [
            {
                id: 'ideal_payments',
                status: 'inactive',
                requirements: { disabled_reason: 'rejected.unsupported_business', errors: [] },
            },
        ]);
        await openPaymentAccounts(page);

        await expect(page.getByText(/12,50 wordt uitbetaald rond/)).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Niet beschikbare betaalmethodes' })).toBeVisible();
        await expect(page.getByText('Stripe laat deze betaalmethode niet toe voor jouw soort vereniging')).toBeVisible();
        await expect(page.getByTestId('stripe-account').getByRole('link', { name: 'Meer info', exact: true })).toBeVisible();
        await expect(page.getByTestId('stripe-account').getByRole('link', { name: 'Contacteer Stripe' })).toBeVisible();
    });

    test('Paused payouts: shows what to fix now and later, and the payout that is still on its way', async ({ page }) => {
        const account = await stripeMocker.createStripeAccount(organization.id);
        stripeMocker.balances.set(account.accountId, { available: 12_50 });
        stripeMocker.createPayout({
            amount: 40_00,
            arrivalDate: new Date(Date.now() + 24 * 60 * 60 * 1000),
            status: 'in_transit',
            stripeAccount: account.accountId,
        });
        stripeMocker.accountChanges.set(account.accountId, {
            payouts_enabled: false,
            requirements: {
                past_due: ['external_account'],
                eventually_due: ['external_account', 'company.tax_id'],
                disabled_reason: 'requirements.past_due',
            },
        });
        await openPaymentAccounts(page);

        await expect(page.getByText(/40 wordt uitbetaald op/)).toBeVisible();
        await expect(page.getByText(/12,50 in wacht, wordt uitbetaald als de problemen opgelost zijn/)).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Niet in orde' })).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Bankrekening', exact: true })).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Later aan te vullen' })).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Ondernemingsnummer of KVK-nummer' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Problemen oplossen' })).toBeVisible();
    });

    async function openStripeSteps(page: Page) {
        await page.context().route('https://connect.stripe.com/**', route => route.fulfill({ body: 'Stripe' }));
        await openPaymentAccounts(page);
        await page.getByTestId('add-payment-account').click();
        await page.getByTestId('context-menu-item').filter({ hasText: 'Stripe' }).click();
    }

    async function chooseNewAccount(page: Page) {
        await page.getByTestId('stripe-new-account').getByRole('radio').click();
        await goNext(page, 'Gegevens van je vereniging');
    }

    async function addStripeAccount(page: Page) {
        await openStripeSteps(page);
        await chooseNewAccount(page);
    }

    async function expectStep(page: Page, title: string) {
        await expect(page.getByRole('heading', { name: title }).last()).toBeVisible();
        // The previous step stays on the page until it has slid away
        await expect(page.getByRole('button', { name: /^Doorgaan/ })).toHaveCount(1);
    }

    async function goNext(page: Page, title: string) {
        await page.getByRole('button', { name: /^Doorgaan(?! naar)/ }).click();
        await expectStep(page, title);
    }

    async function continueToStripe(page: Page) {
        const popupPromise = page.waitForEvent('popup');
        await page.getByRole('button', { name: 'Doorgaan naar Stripe' }).click();
        const popup = await popupPromise;
        await popup.waitForURL('https://connect.stripe.com/setup/test');

        const [account] = await StripeAccount.where({ organizationId: organization.id });
        await expect(page.getByText(account.accountId)).toBeVisible();
        await expect(page.getByTestId('add-payment-account')).toBeEnabled();
        return stripeMocker.createdAccounts[0];
    }

    test('A Stripe account can be added for a company with the member portal as website', async ({ page }) => {
        const company = Company.create({
            name: 'Ruimtereis',
            companyNumber: '0411.905.847',
            address: organization.address,
        });
        organization.meta.companies = [company];
        await organization.save();
        await new WebshopFactory({ organizationId: organization.id, name: 'Wafelverkoop' }).create();
        const ended = await new WebshopFactory({ organizationId: organization.id, name: 'Eetfestijn' }).create();
        ended.meta.availableUntil = new Date(Date.now() - 60_000);
        await ended.save();
        await addStripeAccount(page);

        await test.step('the legal form is asked once', async () => {
            await page.getByRole('button', { name: /^Doorgaan(?! naar)/ }).click();
            const legalForm = page.getByRole('button', { name: /^Rechtsvorm: / });
            await expect(page.getByTestId('stripe-company').getByText('Kies een rechtsvorm').last()).toBeVisible();
            await legalForm.click();
            await page.getByRole('option', { name: 'Vereniging zonder winstoogmerk' }).click();
            await page.getByRole('button', { name: /^Doorgaan(?! naar)/ }).click();
            await expectStep(page, 'Wat is je website?');
            await organization.refresh();
            expect(organization.meta.companies[0].legalForm).toBe(CompanyLegalForm.Association);
        });

        await expect(page.getByTestId('stripe-website')).toContainText(['Je eigen website', 'Ledenportaal', 'Webshop Wafelverkoop', 'Andere website']);
        await expect(page.getByTestId('stripe-website').first().getByRole('radio')).toBeChecked();
        await page.getByTestId('stripe-website').filter({ hasText: 'Ledenportaal' }).getByRole('radio').click();
        await goNext(page, 'Welke betaalmethodes wil je aanbieden?');
        await page.getByRole('checkbox', { name: 'Bancontact' }).click();
        await goNext(page, 'Wat organiseer of verkoop je?');
        await page.getByTestId('stripe-description').fill('Kampen en weekends');
        const data = await continueToStripe(page);
        expect(data.company).toMatchObject({ name: 'Ruimtereis', structure: 'incorporated_non_profit' });
        expect(data.business_profile.url).toContain(organization.uri + '.');
        expect(data.business_profile.url).toMatch(/\/leden$/);
        expect(Object.keys(data.capabilities as object).sort()).toEqual(['card_payments', 'transfers']);
        expect(data.business_profile.product_description).toBe('Kampen en weekends');
        // Stripe asks for the persons and the bank account
        expect(data.external_account).toBeUndefined();
        expect(stripeMocker.createdPersons).toEqual([]);
    });

    test('Nothing is filled in at Stripe for an organization that already has a Stripe account', async ({ page }) => {
        organization.meta.companies = [Company.create({ name: 'Ruimtereis', companyNumber: '0411905847', legalForm: CompanyLegalForm.Association, address: organization.address })];
        await organization.save();
        await openStripeSteps(page);
        await expect(page.getByRole('button', { name: /^Doorgaan/ })).toBeDisabled();

        await test.step('the answer can still be changed after the first steps', async () => {
            await chooseNewAccount(page);
            await goNext(page, 'Wat is je website?');
            await expect.poll(() => page.evaluate(() => window.localStorage.getItem('stripe-draft'))).not.toBeNull();
            for (const title of ['Gegevens van je vereniging', 'Heeft je vereniging al een Stripe-account?']) {
                await page.getByRole('button', { name: 'Terug' }).filter({ visible: true }).last().click();
                await expectStep(page, title);
            }
        });
        await page.getByTestId('stripe-existing-account').getByRole('radio').click();
        await goNext(page, 'Je bestaande Stripe-account');
        await page.getByRole('checkbox', { name: 'Bancontact' }).click();

        const data = await continueToStripe(page);
        expect(data.type).toBe('standard');
        expect(Object.keys(data.capabilities as object).sort()).toEqual(['card_payments', 'transfers']);
        // Stripe only offers to reuse data that matches what we fill in
        expect(data.country).toBeUndefined();
        expect(data.business_type).toBeUndefined();
        expect(data.company).toBeUndefined();
        expect(data.business_profile?.name).toBeUndefined();
        expect(data.business_profile?.url).toBeUndefined();
        await expect.poll(() => page.evaluate(() => window.localStorage.getItem('stripe-draft'))).toBeNull();
    });

    test('A Stripe account can be added for a new association with its own website', async ({ page }) => {
        organization.website = 'www.ruimtereis.be/';
        await organization.save();
        await addStripeAccount(page);
        // Without billing details, the form is part of the first step
        await expect(page.getByTestId('add-company')).toHaveCount(0);
        await page.getByRole('button', { name: /^Rechtsvorm: / }).click();
        await page.getByRole('option', { name: 'Feitelijke vereniging' }).click();
        await test.step('leaving the form asks for a confirmation', async () => {
            await page.getByRole('button', { name: 'Terug' }).filter({ visible: true }).last().click();
            const dialog = page.getByTestId('centered-message');
            await dialog.getByRole('button', { name: 'Annuleren' }).click();
            await expect(dialog).toHaveCount(0);
            await expect(page.getByRole('heading', { name: 'Gegevens van je vereniging' }).last()).toBeVisible();
        });
        await goNext(page, 'Wat is je website?');

        await test.step('a refused website shows an error', async () => {
            stripeMocker.refuseAccount = () => ({ param: 'business_profile[url]', message: 'Not a valid URL' });
            await page.getByTestId('stripe-website').filter({ hasText: 'Andere website' }).getByRole('radio').click();
            await page.getByRole('textbox', { name: 'Website' }).fill('https://www.example.com');
            await goNext(page, 'Welke betaalmethodes wil je aanbieden?');
            await goNext(page, 'Wat organiseer of verkoop je?');
            await page.getByRole('button', { name: 'Doorgaan naar Stripe' }).click();
            await expect(page.getByText('Stripe aanvaardt dit websiteadres niet')).toBeVisible();
            await expectStep(page, 'Wat is je website?');
            await expect(page.getByRole('textbox', { name: 'Website' })).toHaveValue('https://www.example.com');
            expect(stripeMocker.createdAccounts[0].business_profile.url).toBe('https://www.example.com');
            stripeMocker.refuseAccount = () => undefined;
            stripeMocker.createdAccounts = [];
        });

        await page.getByTestId('stripe-website').filter({ hasText: 'Je eigen website' }).getByRole('radio').click();
        await goNext(page, 'Welke betaalmethodes wil je aanbieden?');
        await goNext(page, 'Wat organiseer of verkoop je?');
        // Going back while the account is created would hide an error
        await page.route('**/stripe/connect', async (route) => {
            await page.getByRole('button', { name: 'Terug' }).filter({ visible: true }).last().click();
            await page.waitForTimeout(500);
            await expect(page.getByRole('heading', { name: 'Wat organiseer of verkoop je?' }).last()).toBeVisible();
            await route.continue();
        }, { times: 1 });
        const data = await continueToStripe(page);
        expect(data.company).toMatchObject({ name: organization.name, structure: 'unincorporated_non_profit' });
        expect(data.business_profile.url).toBe('https://www.ruimtereis.be');
    });

    test('The legal form in the name of a company is already filled in for Stripe', async ({ page }) => {
        const { address } = organization;
        organization.meta.companies = [Company.create({ name: 'Ruimtereis VZW', companyNumber: '0411905847', address })];
        organization.website = null;
        await organization.save();
        await addStripeAccount(page);
        await expect(page.getByRole('button', { name: 'Rechtsvorm: Vereniging zonder winstoogmerk' })).toBeVisible();
        await page.getByRole('button', { name: /^Doorgaan(?! naar)/ }).click();

        // Only what the organization has
        await expect(page.getByText('Kies bij voorkeur je ledenportaal.')).toBeVisible();
        await organization.refresh();
        expect(organization.meta.companies[0].legalForm).toBe(CompanyLegalForm.Association);
    });

    test('The chosen legal form is kept after changing the billing details', async ({ page }) => {
        const { address } = organization;
        organization.meta.companies = [
            Company.create({ name: 'Ruimtereis VZW', companyNumber: '0411905847', address }),
            Company.create({ name: 'Maanreis BV', companyNumber: '0123456749', address }),
        ];
        await organization.save();
        await addStripeAccount(page);
        const legalForm = page.getByTestId('stripe-company').getByRole('button', { name: /^Rechtsvorm: / });
        await legalForm.click();
        await page.getByRole('option', { name: 'Stichting' }).click();

        const email = page.getByTestId('email-input');
        const changeEmail = async (name: string) => {
            await page.getByTestId('stripe-company').filter({ hasText: name }).getByRole('button', { name: 'Facturatiegegevens bewerken' }).click();
            await email.fill('facturen@example.com');
            await page.getByRole('button', { name: 'Opslaan' }).last().click();
            await expect(email).toHaveCount(0);
        };
        await changeEmail('Ruimtereis');
        await expect(legalForm).toHaveAccessibleName('Rechtsvorm: Stichting');

        // The choice is only for the selected company
        await changeEmail('Maanreis');
        await organization.refresh();
        expect(organization.meta.companies).toMatchObject([
            { administrationEmail: 'facturen@example.com', legalForm: null },
            { administrationEmail: 'facturen@example.com', legalForm: CompanyLegalForm.PrivateLimitedCompany },
        ]);
    });

    test('The address of a company is asked before its Stripe account', async ({ page }) => {
        organization.meta.companies = [Company.create({ name: 'Ruimtereis' })];
        await organization.save();
        await addStripeAccount(page);
        await expect(page.getByTestId('stripe-company').getByText('Het adres ontbreekt nog.')).toBeVisible();

        await page.getByRole('button', { name: /^Doorgaan(?! naar)/ }).click();
        await expect(page.getByRole('heading', { name: 'Facturatiegegevens bewerken' }).last()).toBeVisible();
    });

    test('The legal form of the company register is already filled in for Stripe', async ({ page }) => {
        kbo.companies.set('0411905847', { legalFormCode: '017', names: { nl: 'Ruimtereis' } });
        kbo.start();
        organization.meta.companies = [Company.create({ name: 'Ruimtereis', companyNumber: '0411905847', address: organization.address })];
        await organization.save();
        await addStripeAccount(page);
        await expect(page.getByRole('button', { name: 'Rechtsvorm: Vereniging zonder winstoogmerk' })).toBeVisible();

        // Nothing else can be opened and going back is not possible while the first step is saving
        let save!: () => void;
        const isAllowed = new Promise<void>(resolve => save = resolve);
        await page.route('**/organization', async (route) => {
            await isAllowed;
            await route.continue();
        });
        await page.getByRole('button', { name: /^Doorgaan(?! naar)/ }).click();
        await expect(page.getByTestId('add-company')).toBeDisabled();
        await page.getByRole('button', { name: 'Terug' }).filter({ visible: true }).last().click();
        await page.waitForTimeout(500);
        await expect(page.getByRole('heading', { name: 'Gegevens van je vereniging' }).last()).toBeVisible();
        save();

        await expect(page.getByRole('heading', { name: 'Wat is je website?' }).last()).toBeVisible();
        await organization.refresh();
        expect(organization.meta.companies[0].legalForm).toBe(CompanyLegalForm.Association);
    });

    test('Billing details are filled in with the company register', async ({ page }) => {
        kbo.companies.set('0411905847', { legalFormCode: '017', names: { nl: 'Maanreis' } });
        kbo.start();
        organization.meta.companies = [Company.create({
            name: 'Ruimtereis',
            companyNumber: '0123456749',
            legalForm: CompanyLegalForm.Association,
            address: organization.address,
        })];
        await organization.save();
        await addStripeAccount(page);

        const next = page.getByRole('button', { name: /^Doorgaan(?! naar)/ });
        await expect(page.getByTestId('stripe-company').getByText('We vinden dit ondernemingsnummer niet in de KBO')).toBeVisible();
        await expect(next).toBeDisabled();

        await page.getByTestId('add-company').click();
        const companyNumber = page.getByRole('textbox', { name: 'Ondernemingsnummer' });
        await expect(companyNumber).toBeVisible();
        const save = page.getByRole('button', { name: 'Opslaan' }).last();
        await expect(save).toBeDisabled();
        await companyNumber.fill('BE 0411.905.847');
        await expect(page.getByPlaceholder('bv. Ruimtereis')).toHaveValue('Maanreis');
        await save.click();

        await expect(page.getByTestId('stripe-company').filter({ hasText: 'Maanreis' }).getByRole('radio')).toBeChecked();
        await expect(next).toBeEnabled();
        await organization.refresh();
        expect(organization.meta.companies[1]).toMatchObject({ name: 'Maanreis', companyNumber: '0411905847', legalForm: CompanyLegalForm.Association });
        expect(organization.meta.companies[1].address?.street).toBe('Demostraat');
    });

    test.describe('Persons and bank account', () => {
        test.beforeEach(() => {
            organization.privateMeta.featureFlags = ['stripe-kyc'];
        });

        async function startWithCompany(page: Page, legalForm: CompanyLegalForm) {
            organization.website = 'https://www.ruimtereis.be';
            organization.meta.companies = [Company.create({ name: 'Ruimtereis', companyNumber: '0411905847', legalForm, address: organization.address })];
            await organization.save();
            await addStripeAccount(page);
            await goNext(page, 'Wat is je website?');
            await goNext(page, 'Welke betaalmethodes wil je aanbieden?');
            await goNext(page, 'Wat organiseer of verkoop je?');
            await page.getByTestId('stripe-description').fill('Kampen en weekends');
        }

        async function completePerson(page: Page) {
            await page.getByTestId('day-select').selectOption('28');
            await page.getByTestId('month-select').selectOption('2');
            await page.getByTestId('year-select').selectOption('1990');
            await page.getByPlaceholder('Straat en nummer').fill('Demostraat 12');
            await page.getByPlaceholder('Postcode').fill('9000');
            await page.getByPlaceholder('Gemeente').fill('Gent');
        }

        async function addSam(page: Page) {
            await page.getByTestId('add-person').click();
            await page.getByTestId('first-name').fill('Sam');
            await page.getByTestId('last-name').fill('Demo');
            await page.getByTestId('email-input').fill('sam@example.com');
            await completePerson(page);
            await page.getByRole('button', { name: 'Opslaan' }).last().click();
            await expect(page.getByTestId('stripe-person').filter({ hasText: 'Sam Demo' })).toBeVisible();
        }

        async function goBack(page: Page, step: string, title: string) {
            await page.getByTestId('steps-compact').click();
            await page.getByTestId('steps-menu').getByRole('button', { name: step }).click();
            await expectStep(page, title);
        }

        async function fillBankAccount(page: Page) {
            await page.getByPlaceholder('BE71 6316 1793 1960').fill('BE62 5100 0754 7061');
            await expect(page.getByTestId('bank-account-holder')).toHaveValue('Ruimtereis');
        }

        test('The board and bank account of an association are filled in, also after closing the steps', async ({ page }) => {
            await startWithCompany(page, CompanyLegalForm.Association);
            await goNext(page, 'Wie zit er in het bestuur?');

            await test.step('the current administrator is only a suggestion', async () => {
                await expect(page.getByTestId('stripe-person')).toHaveCount(0);
                await expect(page.getByRole('button', { name: /^Doorgaan(?! naar)/ })).toBeDisabled();
                await page.getByTestId('stripe-person-suggestion').filter({ hasText: 'Alex Demo' }).getByRole('button', { name: 'Toevoegen' }).click();
                await completePerson(page);
                await page.getByRole('button', { name: 'Opslaan' }).last().click();
                await expect(page.getByTestId('stripe-person')).toContainText('Alex Demo');
            });

            await test.step('another director is added', async () => {
                await addSam(page);
                await expect(page.getByTestId('stripe-person')).toHaveCount(2);
            });

            await test.step('nothing is lost after closing the steps', async () => {
                // Only the question before the first step can be closed
                await goBack(page, 'Gegevens', 'Gegevens van je vereniging');
                await page.getByRole('button', { name: 'Terug' }).filter({ visible: true }).last().click();
                await expectStep(page, 'Heeft je vereniging al een Stripe-account?');
                await page.locator('[data-testid="close-button"]:visible').last().click();
                await expect(page.getByTestId('stripe-steps')).toHaveCount(0);
                await page.getByTestId('add-payment-account').click();
                await page.getByTestId('context-menu-item').filter({ hasText: 'Stripe' }).click();
                await chooseNewAccount(page);
                await goNext(page, 'Wat is je website?');
                await goNext(page, 'Welke betaalmethodes wil je aanbieden?');
                await goNext(page, 'Wat organiseer of verkoop je?');
                await expect(page.getByTestId('stripe-description')).toHaveValue('Kampen en weekends');
                await goNext(page, 'Wie zit er in het bestuur?');
                await expect(page.getByTestId('stripe-person')).toHaveCount(2);
            });

            await goNext(page, 'Wie is de vertegenwoordiger?');
            await expect(page.getByTestId('stripe-representative').filter({ hasText: 'Alex Demo' }).getByRole('radio')).toBeChecked();
            await page.getByTestId('phone-input').fill('0470 12 34 56');
            await goNext(page, 'Waar wil je het geld ontvangen?');
            await fillBankAccount(page);

            const data = await continueToStripe(page);
            expect(data).toMatchObject({
                company: { name: 'Ruimtereis', structure: 'incorporated_non_profit', phone: '+32470123456' },
                external_account: { account_number: 'BE62510007547061', account_holder_name: 'Ruimtereis' },
            });
            expect(stripeMocker.createdPersons).toMatchObject([
                { first_name: 'Alex', dob: { day: 28, month: 2, year: 1990 }, phone: '+32470123456', relationship: { representative: true, director: true } },
                { first_name: 'Sam', email: 'sam@example.com', relationship: { representative: false, director: true } },
            ]);
            // Contains personal data that is not needed anymore
            expect(await page.evaluate(() => window.localStorage.getItem('stripe-draft'))).toBeNull();
        });

        test('The directors of the company register are filled in when there are none yet', async ({ page }) => {
            kbo.companies.set('0411905847', {
                legalFormCode: '017',
                names: { nl: 'Ruimtereis' },
                functions: [{ code: '10010', person: ['Alex', 'Demo'] }, { code: '10002', person: ['Kim', 'Demo'] }],
            });
            kbo.start();
            await startWithCompany(page, CompanyLegalForm.Association);
            await goNext(page, 'Wie zit er in het bestuur?');

            const persons = page.getByTestId('stripe-person');
            await expect(page.getByTestId('registered-directors')).toBeVisible();
            await expect(persons).toHaveCount(2);
            // Also an administrator, so we know the email address
            await expect(persons.first()).toContainText('Alex Demo');
            await expect(persons.first()).toContainText('Voorzitter');
            await expect(persons.first()).toContainText('@');
            await expect(page.getByTestId('stripe-person-suggestion')).toHaveCount(0);

            await test.step('a removed director does not come back', async () => {
                await persons.filter({ hasText: 'Kim Demo' }).getByRole('button', { name: 'Persoon bewerken' }).click();
                await page.getByTestId('save-view').filter({ has: page.getByTestId('first-name') }).locator('button.trash').click();
                await page.getByTestId('centered-message').getByRole('button', { name: 'Ja, verwijderen' }).click();
                await expect(persons).toHaveCount(1);
                await goBack(page, 'Activiteit', 'Wat organiseer of verkoop je?');
                await goNext(page, 'Wie zit er in het bestuur?');
                await expect(persons).toHaveCount(1);
                await expect(page.getByTestId('registered-directors')).toHaveCount(0);
                // One lookup is enough, because every lookup is paid
                expect(kbo.requests).toHaveLength(1);
            });

            await page.getByTestId('complete-person').click();
            await completePerson(page);
            await page.getByRole('button', { name: 'Opslaan' }).last().click();
            await goNext(page, 'Wie is de vertegenwoordiger?');
            await expect(page.getByTestId('stripe-representative')).toHaveCount(1);
        });

        test('The directors are replaced after correcting the company number', async ({ page }) => {
            kbo.companies.set('0411905847', { legalFormCode: '017', names: { nl: 'Ruimtereis' }, functions: [{ code: '10002', person: ['Kim', 'Demo'] }] });
            kbo.companies.set('0447757344', { legalFormCode: '017', names: { nl: 'Ruimtereis' }, functions: [{ code: '10002', person: ['Sam', 'Demo'] }] });
            kbo.start();
            await startWithCompany(page, CompanyLegalForm.Association);
            await goNext(page, 'Wie zit er in het bestuur?');
            await expect(page.getByTestId('stripe-person')).toContainText('Kim Demo');

            await goBack(page, 'Gegevens', 'Gegevens van je vereniging');
            await page.getByTestId('stripe-company').getByRole('button').click();
            await page.getByRole('textbox', { name: 'Ondernemingsnummer' }).fill('0447.757.344');
            await page.getByRole('button', { name: 'Opslaan' }).last().click();
            await page.getByTestId('centered-message').getByRole('button', { name: 'KBO-gegevens overnemen' }).click();
            await expect(page.getByTestId('stripe-company')).toContainText('0447757344');
            await goNext(page, 'Wat is je website?');
            await goNext(page, 'Welke betaalmethodes wil je aanbieden?');
            await goNext(page, 'Wat organiseer of verkoop je?');
            await goNext(page, 'Wie zit er in het bestuur?');
            await expect(page.getByTestId('stripe-person')).toHaveCount(1);
            await expect(page.getByTestId('stripe-person')).toContainText('Sam Demo');
            await expect(page.getByTestId('registered-directors')).toBeVisible();
        });

        test('The directors are also filled in for new billing details', async ({ page }) => {
            kbo.companies.set('0411905847', { legalFormCode: '017', names: { nl: 'Ruimtereis' }, functions: [{ code: '10002', person: ['Kim', 'Demo'] }] });
            kbo.start();
            organization.website = 'https://www.ruimtereis.be';
            await organization.save();
            await addStripeAccount(page);
            await page.getByRole('button', { name: /^Rechtsvorm: / }).click();
            await page.getByRole('option', { name: 'Vereniging zonder winstoogmerk' }).click();
            await page.getByRole('textbox', { name: 'Ondernemingsnummer' }).fill('0411.905.847');
            await expect(page.getByPlaceholder('bv. Ruimtereis')).toHaveValue('Ruimtereis');
            await goNext(page, 'Wat is je website?');
            await goNext(page, 'Welke betaalmethodes wil je aanbieden?');
            await goNext(page, 'Wat organiseer of verkoop je?');
            await goNext(page, 'Wie zit er in het bestuur?');
            await expect(page.getByTestId('stripe-person')).toContainText('Kim Demo');
            // One lookup is enough, because every lookup is paid
            expect(kbo.requests).toHaveLength(1);
        });

        test('An administrator who is not in the board can represent the association', async ({ page }) => {
            await startWithCompany(page, CompanyLegalForm.Association);
            await goNext(page, 'Wie zit er in het bestuur?');
            await addSam(page);
            await goNext(page, 'Wie is de vertegenwoordiger?');

            const alex = page.getByTestId('stripe-representative').filter({ hasText: 'Alex Demo' });
            await expect(alex).toContainText('Geen bestuurder');
            await expect(alex.getByRole('radio')).toBeChecked();
            await expect(page.getByRole('button', { name: /^Doorgaan(?! naar)/ })).toBeDisabled();
            await page.getByTestId('complete-person').click();
            await completePerson(page);
            await page.getByTestId('phone-input').fill('0470 12 34 56');
            await page.getByRole('button', { name: 'Opslaan' }).last().click();
            await goNext(page, 'Waar wil je het geld ontvangen?');

            await test.step('the representative is not listed as a director', async () => {
                await goBack(page, 'Bestuur', 'Wie zit er in het bestuur?');
                await expect(page.getByTestId('stripe-person')).toHaveCount(1);
                await goNext(page, 'Wie is de vertegenwoordiger?');
                await page.getByTestId('stripe-representative').filter({ hasText: 'Sam Demo' }).getByRole('radio').click();
                await alex.getByRole('radio').click();
                // Everything that was filled in is kept, also the phone number
                await expect(page.getByTestId('phone-input')).toHaveCount(0);
                await expect(page.getByTestId('complete-person')).toHaveCount(0);
                await goNext(page, 'Waar wil je het geld ontvangen?');
            });
            await fillBankAccount(page);

            await test.step('a refused website opens its step again', async () => {
                stripeMocker.refuseAccount = () => ({ param: 'business_profile[url]', message: 'Not a valid URL' });
                await page.getByRole('button', { name: 'Doorgaan naar Stripe' }).click();
                await expectStep(page, 'Wat is je website?');
                await expect(page.getByText('Stripe aanvaardt dit websiteadres niet')).toBeVisible();
                stripeMocker.refuseAccount = () => undefined;
                stripeMocker.createdAccounts = [];
                for (const title of ['Welke betaalmethodes wil je aanbieden?', 'Wat organiseer of verkoop je?', 'Wie zit er in het bestuur?', 'Wie is de vertegenwoordiger?', 'Waar wil je het geld ontvangen?']) {
                    await goNext(page, title);
                }
            });

            await continueToStripe(page);
            expect(stripeMocker.createdPersons).toMatchObject([
                { first_name: 'Sam', relationship: { representative: false, director: true, owner: true } },
                { first_name: 'Alex', phone: '+32470123456', relationship: { representative: true, director: false, owner: false } },
            ]);
        });

        test('Correcting the legal form keeps what is filled in, another company starts again', async ({ page }) => {
            await startWithCompany(page, CompanyLegalForm.Association);
            await goNext(page, 'Wie zit er in het bestuur?');
            await addSam(page);

            const continueToPersons = async (title: string) => {
                await goNext(page, 'Wat is je website?');
                await goNext(page, 'Welke betaalmethodes wil je aanbieden?');
                await goNext(page, 'Wat organiseer of verkoop je?');
                await expect(page.getByTestId('stripe-description')).toHaveValue('Kampen en weekends');
                await goNext(page, title);
            };

            await test.step('the directors of a company are the same persons', async () => {
                await goBack(page, 'Gegevens', 'Gegevens van je vereniging');
                await page.getByTestId('stripe-company').getByRole('button', { name: 'Facturatiegegevens bewerken' }).click();
                await page.getByRole('button', { name: /^Rechtsvorm: / }).click();
                await page.getByRole('option', { name: 'Besloten vennootschap' }).click();
                await page.getByRole('button', { name: 'Opslaan' }).last().click();
                await expect(page.getByTestId('stripe-company')).toContainText('Besloten vennootschap');
                await continueToPersons('Wie zijn de bestuurders en eigenaars?');
                await expect(page.getByTestId('stripe-person')).toContainText('Sam Demo');
                await expect(page.getByTestId('missing-owner')).toBeVisible();
            });

            await test.step('a company needs a director', async () => {
                await expect(page.getByTestId('missing-director')).toHaveCount(0);
                await page.getByTestId('stripe-person').getByRole('button', { name: 'Persoon bewerken' }).click();
                await page.getByTestId('job-title').click();
                await page.getByRole('option', { name: 'Geen bestuurder' }).click();
                await page.getByRole('button', { name: 'Opslaan' }).last().click();
                await expect(page.getByTestId('missing-director')).toBeVisible();
                await expect(page.getByRole('button', { name: /^Doorgaan(?! naar)/ })).toBeDisabled();
            });

            await test.step('another company asks for a confirmation', async () => {
                await goBack(page, 'Gegevens', 'Gegevens van je vereniging');
                await page.getByTestId('add-company').click();
                await page.getByRole('button', { name: /^Rechtsvorm: / }).last().click();
                await page.getByRole('option', { name: 'Feitelijke vereniging' }).click();
                await page.getByPlaceholder('bv. Ruimtereis').fill('Maanreis');
                await page.getByRole('button', { name: 'Opslaan' }).last().click();
                const company = page.getByTestId('stripe-company').filter({ hasText: 'Maanreis' });
                await expect(company.getByRole('radio')).toBeChecked();

                const dialog = page.getByTestId('centered-message');
                await page.getByRole('button', { name: /^Doorgaan/ }).click();
                await expect(dialog).toContainText('Opnieuw beginnen voor Maanreis?');
                await dialog.getByRole('button', { name: 'Annuleren' }).click();
                await expect(dialog).toHaveCount(0);
                await expect(page.getByRole('heading', { name: 'Gegevens van je vereniging' }).last()).toBeVisible();

                await page.getByRole('button', { name: /^Doorgaan/ }).click();
                await dialog.getByRole('button', { name: 'Opnieuw beginnen' }).click();
                await expectStep(page, 'Wat is je website?');
                await goNext(page, 'Welke betaalmethodes wil je aanbieden?');
                await goNext(page, 'Wat organiseer of verkoop je?');
                await expect(page.getByTestId('stripe-description')).not.toHaveValue('Kampen en weekends');
                await goNext(page, 'Wie zit er in het bestuur?');
                await expect(page.getByTestId('stripe-person')).toHaveCount(0);
            });
        });

        test('Going back is not possible while the next step loads', async ({ page }) => {
            let load!: () => void;
            const isAllowed = new Promise<void>(resolve => load = resolve);
            await page.route('**/organization/admins*', async (route) => {
                await isAllowed;
                await route.continue();
            });
            const goBackToPaymentMethods = async () => {
                await page.getByTestId('steps-compact').click();
                await page.getByTestId('steps-menu').getByRole('button', { name: 'Betaalmethodes' }).click();
            };
            await startWithCompany(page, CompanyLegalForm.Association);
            await page.getByRole('button', { name: /^Doorgaan/ }).click();
            await goBackToPaymentMethods();
            await expect(page.getByRole('heading', { name: 'Wat organiseer of verkoop je?' }).last()).toBeVisible();

            load();
            await expect(page.getByRole('heading', { name: 'Wie zit er in het bestuur?' }).last()).toBeVisible();
            await goBackToPaymentMethods();
            await expect(page.getByRole('heading', { name: 'Welke betaalmethodes wil je aanbieden?' }).last()).toBeVisible();
        });

        test('A sole proprietor only fills in their own data', async ({ page }) => {
            organization.meta.registrationPaymentConfiguration.transferSettings.iban = 'BE56 5871 2795 2688';
            await startWithCompany(page, CompanyLegalForm.SoleProprietorship);
            await goNext(page, 'Wie ben je?');
            await expect(page.getByTestId('add-person')).toHaveCount(0);
            await page.getByTestId('complete-person').click();
            await completePerson(page);
            await page.getByTestId('phone-input').fill('0470 12 34 56');
            await page.getByRole('button', { name: 'Opslaan' }).last().click();
            await goNext(page, 'Waar wil je het geld ontvangen?');

            await test.step('another bank account than the suggested one is kept while going back', async () => {
                const other = page.getByTestId('stripe-bank-account').filter({ hasText: 'Andere rekening' }).getByRole('radio');
                await expect(page.getByTestId('stripe-bank-account').first().getByRole('radio')).toBeChecked();
                await other.click();
                await goBack(page, 'Bestuur', 'Wie ben je?');
                await goNext(page, 'Waar wil je het geld ontvangen?');
                await expect(other).toBeChecked();
            });

            await test.step('the account holder is kept while going back', async () => {
                await page.getByTestId('bank-account-holder').fill('Alex Demo');
                await goBack(page, 'Bestuur', 'Wie ben je?');
                await goNext(page, 'Waar wil je het geld ontvangen?');
                await expect(page.getByTestId('bank-account-holder')).toHaveValue('Alex Demo');
            });

            await test.step('the account holder follows a corrected company name', async () => {
                await page.getByTestId('bank-account-holder').fill('Ruimtereis');
                await page.getByPlaceholder('BE71 6316 1793 1960').fill('BE62 5100 0754 7061');
                await goBack(page, 'Gegevens', 'Gegevens van je vereniging');
                await page.getByTestId('stripe-company').getByRole('button', { name: 'Facturatiegegevens bewerken' }).click();
                await page.getByPlaceholder('bv. Ruimtereis').fill('Maanreis');
                await page.getByRole('button', { name: 'Opslaan' }).last().click();
                await expect(page.getByTestId('stripe-company')).toContainText('Maanreis');
                for (const title of ['Wat is je website?', 'Welke betaalmethodes wil je aanbieden?', 'Wat organiseer of verkoop je?', 'Wie ben je?', 'Waar wil je het geld ontvangen?']) {
                    await goNext(page, title);
                }
                await expect(page.getByPlaceholder('BE71 6316 1793 1960')).toHaveValue('BE62 5100 0754 7061');
                await expect(page.getByTestId('bank-account-holder')).toHaveValue('Maanreis');
                await page.getByTestId('bank-account-holder').fill('Alex Demo');
            });

            const popupPromise = page.waitForEvent('popup');
            await page.getByRole('button', { name: 'Doorgaan naar Stripe' }).dblclick();
            await (await popupPromise).waitForURL('https://connect.stripe.com/setup/test');
            await expect(page.getByTestId('stripe-account')).toHaveCount(1);
            expect(stripeMocker.createdAccounts).toHaveLength(1);
            expect(stripeMocker.createdAccounts[0]).toMatchObject({
                business_type: 'individual',
                individual: { first_name: 'Alex', last_name: 'Demo', phone: '+32470123456' },
                external_account: { account_holder_type: 'individual', account_holder_name: 'Alex Demo' },
            });
            expect(stripeMocker.createdPersons).toEqual([]);
        });
    });

    test.describe('Coming back from Stripe', () => {
        const document = 'person_123.verification.document';

        /** Opens the form of Stripe, and then the page to which Stripe returns. */
        async function returnFromStripe(page: Page, account: StripeAccount, changes: Record<string, unknown>) {
            await page.context().route('https://connect.stripe.com/**', route => route.fulfill({ body: 'Stripe' }));
            stripeMocker.accountChanges.set(account.accountId, { details_submitted: false, charges_enabled: false, payouts_enabled: false, requirements: { currently_due: ['company.name'] } });
            await openPaymentAccounts(page);
            const popupPromise = page.waitForEvent('popup');
            await page.getByRole('button', { name: 'Vervolledig gegevens' }).click();
            await (await popupPromise).waitForURL('https://connect.stripe.com/setup/test');

            stripeMocker.accountChanges.set(account.accountId, changes);
            await page.goto(page.url().replace(/\/$/, '') + '/stripe/' + account.id);
        }

        test('Stripe opens again when it asks for something new', async ({ page }) => {
            const account = await stripeMocker.createStripeAccount(organization.id);
            await returnFromStripe(page, account, { details_submitted: true, requirements: { currently_due: [document] } });

            await expect(page.getByTestId('centered-message')).toContainText('Stripe vraagt nog');
            await page.waitForURL('https://connect.stripe.com/setup/test');
        });

        test('Stripe does not open by itself after the message about the check closed', async ({ page }) => {
            const account = await stripeMocker.createStripeAccount(organization.id);
            await returnFromStripe(page, account, { charges_enabled: false, requirements: { pending_verification: [document] } });
            const message = page.getByTestId('centered-message');
            await expect(message).toContainText('Stripe kijkt je gegevens na');
            await expect(message).toHaveCount(0, { timeout: 10_000 });

            stripeMocker.accountChanges.set(account.accountId, { details_submitted: true, requirements: { currently_due: [document] } });
            await expect(message).toContainText('Stripe vraagt nog');
            // Longer than the time to read the message
            await page.waitForTimeout(5_000);
            await expect(message).toBeVisible();
            await message.getByRole('button', { name: 'Doorgaan naar Stripe' }).click();
            await page.waitForURL('https://connect.stripe.com/setup/test');
        });
    });

    test.describe('Express accounts', () => {
        test.beforeEach(() => {
            TestUtils.setEnvironment('STRIPE_CONNECT_METHOD', 'express');
        });

        test.afterEach(() => {
            TestUtils.setEnvironment('STRIPE_CONNECT_METHOD', undefined);
        });

        async function openMenuItem(page: Page, name: string) {
            await page.getByTestId('stripe-account').first().getByRole('button', { name: /^Opties/ }).click();
            await page.getByTestId('context-menu-item').filter({ hasText: name }).click();
        }

        test('An account can be renamed, get other payment methods and be duplicated', async ({ page }) => {
            await page.context().route('https://connect.stripe.com/**', route => route.fulfill({ body: 'Stripe' }));
            await stripeMocker.createStripeAccount(organization.id);
            await openPaymentAccounts(page);
            const accounts = page.getByTestId('stripe-account');
            const dialog = page.getByTestId('centered-message');

            await test.step('rename', async () => {
                await openMenuItem(page, 'Weergavenaam wijzigen');
                await expect(dialog.getByRole('textbox')).toHaveValue('Stamhoofd');
                await dialog.getByRole('textbox').fill('Kampwinkel');
                await dialog.getByRole('button', { name: 'Opslaan' }).click();
                await expect(accounts).toContainText('Kampwinkel');
                expect(stripeMocker.sentDisplayNames).toEqual(['Kampwinkel']);
            });

            await test.step('payment methods', async () => {
                await openMenuItem(page, 'Betaalmethodes wijzigen');
                await page.getByRole('checkbox', { name: 'iDEAL' }).click();
                // Closing it while saving would hide the error
                await page.route('**/stripe/accounts/*', async (route) => {
                    await page.locator('[data-testid="close-button"]:visible').last().click();
                    await page.waitForTimeout(500);
                    await route.fulfill({ status: 500, body: '' });
                }, { times: 1 });
                await page.getByTestId('save-view').filter({ has: page.getByRole('heading', { name: 'Betaalmethodes wijzigen' }) }).getByRole('button', { name: 'Opslaan' }).click();
                await expect(page.locator('.error-box')).toBeVisible();
                await page.getByTestId('save-view').filter({ has: page.getByRole('heading', { name: 'Betaalmethodes wijzigen' }) }).getByRole('button', { name: 'Opslaan' }).click();
                await expect(page.getByRole('heading', { name: 'Betaalmethodes wijzigen' })).toHaveCount(0);
                expect(stripeMocker.updatedAccounts).toEqual([{ capabilities: { ideal_payments: { requested: false } } }]);
            });

            await test.step('Stripe needs more data for a new payment method', async () => {
                const [{ accountId }] = await StripeAccount.where({ organizationId: organization.id });
                stripeMocker.accountChanges.set(accountId, { ...stripeMocker.accountChanges.get(accountId), requirements: { currently_due: ['company.tax_id'] } });
                await openMenuItem(page, 'Betaalmethodes wijzigen');
                await page.getByRole('checkbox', { name: 'iDEAL' }).click();
                await page.getByTestId('save-view').filter({ has: page.getByRole('heading', { name: 'Betaalmethodes wijzigen' }) }).getByRole('button', { name: 'Opslaan' }).click();
                await expect(dialog).toContainText('Nog één stap bij Stripe');

                const popupPromise = page.waitForEvent('popup');
                const linkRequest = page.waitForRequest('**/stripe/account-link');
                await dialog.getByRole('button', { name: 'Doorgaan naar Stripe' }).click();
                await (await popupPromise).waitForURL('https://connect.stripe.com/setup/test');
                const { accountId: id, returnUrl } = (await linkRequest).postDataJSON() as { accountId: string; returnUrl: string };
                expect(new URL(returnUrl).pathname).toMatch(new RegExp(`/stripe/${id}$`));
                await expect(dialog).toHaveCount(0);
            });

            await test.step('duplicate', async () => {
                await openMenuItem(page, 'Account dupliceren');
                const popupPromise = page.waitForEvent('popup');
                await dialog.getByRole('button', { name: 'Aanmaken' }).click();
                await (await popupPromise).waitForURL('https://connect.stripe.com/setup/test');
                await expect(accounts).toHaveCount(2);
                expect(stripeMocker.createdAccounts).toHaveLength(1);
            });
        });

        test('An organization can choose for an account that it manages itself', async ({ page }) => {
            await openStripeSteps(page);
            // Without the question whether the organization already has an account
            await expect(page.getByRole('heading', { name: 'Gegevens van je vereniging' }).last()).toBeVisible();
            await page.getByTestId('standard-stripe-account').click();
            await expect(page.getByTestId('separate-account-warning')).toBeVisible();

            await test.step('the new tab tells what we are doing, and closes when it fails', async () => {
                stripeMocker.refuseAccount = () => ({ message: 'Not possible' });
                let answer!: () => void;
                const isAllowed = new Promise<void>(resolve => answer = resolve);
                await page.route('**/stripe/connect/standard', async (route) => {
                    await isAllowed;
                    await route.continue();
                }, { times: 1 });
                const popupPromise = page.waitForEvent('popup');
                await page.getByRole('button', { name: 'Doorgaan naar Stripe' }).click();
                const popup = await popupPromise;
                await expect(popup.getByTestId('stripe-waiting-page')).toContainText('We maken je Stripe-account aan');

                const closed = popup.waitForEvent('close');
                answer();
                await closed;
                await expect(page.locator('.error-box')).toBeVisible();
                stripeMocker.refuseAccount = () => undefined;
                stripeMocker.createdAccounts = [];
            });

            const data = await continueToStripe(page);
            expect(data.type).toBe('standard');
            expect(data.company).toBeUndefined();
            await expect(page.getByTestId('stripe-account')).toContainText('Eigen beheer');
        });
    });

    test('Data for Stripe that can not be used anymore is removed when the dashboard opens', async ({ page }) => {
        await page.addInitScript(() => window.localStorage.setItem('stripe-draft', '{}'));
        const dashboard = new DashboardPage(page);
        await login(page, Permissions.create({ level: PermissionLevel.Full }));
        await page.goto(dashboard.getOrganizationDashboardUrl(organization.uri));
        await expect.poll(() => page.evaluate(() => window.localStorage.getItem('stripe-draft'))).toBeNull();
    });

    test('A failed load does not look like an organization without accounts', async ({ page }) => {
        await stripeMocker.createStripeAccount(organization.id);
        await page.route('**/stripe/accounts', route => route.fulfill({ status: 500, body: '' }));
        await openPaymentAccounts(page);
        await expect(page.getByText('We konden je Stripe-accounts niet laden')).toBeVisible();
        await expect(page.getByTestId('add-payment-account')).toHaveCount(0);

        await page.unroute('**/stripe/accounts');
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        await expect(page.getByTestId('stripe-account')).toBeVisible();
        await expect(page.getByTestId('add-payment-account')).toBeVisible();
    });

    test('Returning to the tab keeps the accounts visible while they are refreshed', async ({ page }) => {
        await stripeMocker.createStripeAccount(organization.id);
        await openPaymentAccounts(page);
        const account = page.getByTestId('stripe-account');
        await expect(account).toBeVisible();

        let answer!: () => void;
        const isAllowed = new Promise<void>((resolve) => {
            answer = resolve;
        });
        await page.route('**/stripe/accounts', async (route) => {
            await isAllowed;
            await route.continue();
        });
        const request = page.waitForRequest('**/stripe/accounts');
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        await request;
        // The loader replaces the view after a transition of 200 ms
        await page.waitForTimeout(500);
        await expect(account).toBeVisible();

        const response = page.waitForResponse('**/stripe/accounts');
        answer();
        await response;
        await expect(account).toBeVisible();
    });

    test('Deleting a Stripe account keeps the balance of another account that is still loading', async ({ page }) => {
        const deleted = await stripeMocker.createStripeAccount(organization.id);
        stripeMocker.accountChanges.set(deleted.accountId, { payouts_enabled: false });
        stripeMocker.balances.set(deleted.accountId, { available: 7_00 });
        const other = await stripeMocker.createStripeAccount(organization.id);
        stripeMocker.balances.set(other.accountId, { available: 12_50 });

        let answerBalance!: () => void;
        const isBalanceAllowed = new Promise<void>((resolve) => {
            answerBalance = resolve;
        });
        await page.route(`**/stripe/accounts/${other.id}/balance`, async (route) => {
            await isBalanceAllowed;
            await route.continue();
        });
        await openPaymentAccounts(page);
        await expect(page.getByText(/7 in wacht/)).toBeVisible();

        await page.getByTestId('stripe-account').filter({ hasText: deleted.accountId }).getByRole('button', { name: 'Opties' }).click();
        await page.getByTestId('context-menu-item').filter({ hasText: 'Verwijder' }).click();
        const dialog = page.getByTestId('centered-message');
        await expect(dialog.getByText(/Er staat nog €\s7 in wacht op dit account/)).toBeVisible();
        await dialog.getByTestId('centered-message-button').first().click();
        await expect(page.getByText('Het Stripe-account is verwijderd')).toBeVisible();
        await expect(page.getByText(deleted.accountId)).toHaveCount(0);

        answerBalance();
        await expect(page.getByText(/12,50 wordt uitbetaald rond/)).toBeVisible();
        expect((await StripeAccount.getByID(deleted.id))!.status).toBe('deleted');
    });

    test('Explains why an active Stripe account can not be deleted', async ({ page }) => {
        await stripeMocker.createStripeAccount(organization.id);
        await openPaymentAccounts(page);

        await page.getByTestId('stripe-account').getByRole('button', { name: 'Opties' }).click();
        await page.getByTestId('context-menu-item').filter({ hasText: 'Verwijder' }).click();
        await expect(page.getByTestId('centered-message')).toContainText('Je kan een actief Stripe-account niet zelf verwijderen');
    });

    test('A rejected Stripe account does not ask to complete data', async ({ page }) => {
        const account = await stripeMocker.createStripeAccount(organization.id);
        stripeMocker.accountChanges.set(account.accountId, {
            charges_enabled: false,
            payouts_enabled: false,
            requirements: { currently_due: ['external_account'], disabled_reason: 'rejected.fraud' },
        });
        await openPaymentAccounts(page);

        await expect(page.getByText('Stripe heeft dit account geweigerd.')).toBeVisible();
        await expect(page.getByRole('button', { name: 'Stripe Dashboard' })).toBeVisible();
        await expect(page.getByRole('heading', { name: /Niet in orde|Ontbreekt nog/ })).toHaveCount(0);
        await expect(page.getByRole('button', { name: /Problemen oplossen|Vervolledig gegevens/ })).toHaveCount(0);
    });

    test('A Mollie account shows its details, and can change profile and be disconnected', async ({ page }) => {
        const missingScopes = ['payments.write'];
        organization.privateMeta.mollieOnboarding = MollieOnboarding.create({
            canReceivePayments: true,
            canReceiveSettlements: true,
            status: MollieStatus.Completed,
            missingScopes,
        });
        await organization.save();
        await mollieMocker.setupToken(organization, {
            scopes: MollieRequiredScopes.filter(s => !missingScopes.includes(s)),
        });
        mollieMocker.primaryBalance = { availableAmount: { currency: 'EUR', value: '421.50' } };
        mollieMocker.extraProfiles = [{ id: 'pfl_webshop', name: 'Webshop', website: 'https://webshop.example.com' }];
        await openPaymentAccounts(page);
        const account = page.getByTestId('mollie-account');

        await expect(account).toContainText('BE68 5390 0754 7034');
        await expect(account).toContainText('421,50 in wacht voor uitbetaling');
        await expect(account.getByRole('button', { name: 'Opnieuw koppelen' })).toBeVisible();

        await test.step('the profile can be changed', async () => {
            await account.getByRole('button', { name: 'Profiel: Kies een profiel' }).click();
            await page.getByText('webshop.example.com').click();
            await expect(account).toContainText('Webshop');
            await page.getByRole('button', { name: 'Opslaan' }).click();
            await expect.poll(async () => (await Organization.getByID(organization.id))!.privateMeta.mollieProfile?.id).toBe('pfl_webshop');
        });

        await test.step('a blocked profile is a problem of the account', async () => {
            mollieMocker.extraProfiles = [{ id: 'pfl_webshop', name: 'Webshop', website: 'https://webshop.example.com', status: 'blocked' }];
            await openPaymentAccounts(page);
            await expect(account).toContainText('Mollie heeft dit profiel geblokkeerd');
        });

        await test.step('a single blocked profile is a problem without selecting it', async () => {
            mollieMocker.extraProfiles = [];
            mollieMocker.primaryProfile = { status: 'blocked' };
            await openPaymentAccounts(page);
            await expect(account).toContainText('Mollie heeft je profiel geblokkeerd');
        });

        await test.step('without a choice, every profile has to be verified', async () => {
            const updated = (await Organization.getByID(organization.id))!;
            updated.privateMeta.mollieProfile = null;
            await updated.save();
            mollieMocker.extraProfiles = [{ id: 'pfl_webshop', name: 'Webshop', website: 'https://webshop.example.com' }];
            await openPaymentAccounts(page);
            await expect(account).toContainText('Kies een geverifieerd profiel');

            // Also stored, because the session loads the organization at the same time as the check of Mollie
            const setOnboarding = async (status: MollieStatus, canReceiveSettlements: boolean) => {
                const mollieStatus = { [MollieStatus.NeedsData]: 'needs-data', [MollieStatus.InReview]: 'in-review', [MollieStatus.Completed]: 'completed' }[status];
                mollieMocker.onboarding = { status: mollieStatus, canReceiveSettlements };
                const updated = (await Organization.getByID(organization.id))!;
                updated.privateMeta.mollieOnboarding!.status = status;
                updated.privateMeta.mollieOnboarding!.canReceiveSettlements = canReceiveSettlements;
                await updated.save();
            };
            await setOnboarding(MollieStatus.InReview, true);
            await openPaymentAccounts(page);
            await expect(account).toContainText('Kies een geverifieerd profiel');

            await setOnboarding(MollieStatus.NeedsData, false);
            await openPaymentAccounts(page);
            await expect(account).toContainText('Als je uitbetalingen wil ontvangen');
            await expect(account.getByRole('button', { name: 'Vervolledig gegevens' })).toBeVisible();

            mollieMocker.extraProfiles[0].status = 'unverified';
            await openPaymentAccounts(page);
            await expect(account).toContainText('Je kan nog geen betalingen verwerken');
            await expect(account.getByRole('button', { name: 'Vervolledig gegevens' })).toBeVisible();

            await setOnboarding(MollieStatus.Completed, true);
            await openPaymentAccounts(page);
            await expect(account).toContainText('Mollie kijkt je profielen nog na');

            mollieMocker.extraProfiles[0].status = 'blocked';
            await openPaymentAccounts(page);
            await expect(account).toContainText('Mollie heeft al je profielen geblokkeerd');
        });

        await test.step('disconnecting removes the account', async () => {
            await openPaymentAccounts(page);
            await account.getByRole('button', { name: 'Opties' }).click();
            await page.getByTestId('context-menu-item').filter({ hasText: 'Loskoppelen' }).click();
            await page.getByTestId('centered-message').getByRole('button', { name: 'Ja, loskoppelen' }).click();
            await expect(account).toHaveCount(0);
            expect((await Organization.getByID(organization.id))!.privateMeta.mollieOnboarding).toBeNull();
        });
    });

    test('A completed Mollie account is updated when returning to the tab', async ({ page }) => {
        const setStatus = (canReceivePayments: boolean) => {
            mollieMocker.onboarding = {
                status: canReceivePayments ? 'completed' : 'needs-data',
                canReceivePayments,
                canReceiveSettlements: canReceivePayments,
            };
        };
        setStatus(false);
        organization.privateMeta.mollieOnboarding = MollieOnboarding.create({ status: MollieStatus.NeedsData });
        await organization.save();
        await mollieMocker.setupToken(organization);
        await openPaymentAccounts(page);
        const account = page.getByTestId('mollie-account');
        await expect(account).toContainText('Je kan nog geen betalingen verwerken');
        // Only the check returns the IBAN, so the first one is done
        await expect(account).toContainText('BE68 5390 0754 7034');

        setStatus(true);
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        await expect(account).not.toContainText('Je kan nog geen betalingen verwerken');
        await expect(account.getByRole('button', { name: 'Vervolledig gegevens' })).toHaveCount(0);
    });

    test('A Mollie account that Mollie disconnected is reported and can be connected again', async ({ page }) => {
        organization.privateMeta.mollieOnboarding = MollieOnboarding.create({ status: MollieStatus.Completed, canReceivePayments: true });
        await organization.save();
        await mollieMocker.setupToken(organization);
        mollieMocker.isAccessRevoked = true;
        TestUtils.setEnvironment('MOLLIE_CLIENT_ID', 'test-client');
        await openPaymentAccounts(page);

        const message = page.getByTestId('mollie-disconnected');
        await expect(message).toContainText('Mollie is niet meer gekoppeld');
        await expect(page.getByTestId('mollie-account')).toHaveCount(0);

        await page.route('https://www.mollie.com/**', route => route.fulfill({ body: 'Mollie' }));
        await message.getByRole('button', { name: 'Opnieuw koppelen' }).click();
        await expect(page).toHaveURL(/^https:\/\/www\.mollie\.com\/oauth2\/authorize/);
    });

    test('The message about a disconnected Mollie account disappears after connecting it in another tab', async ({ page }) => {
        organization.privateMeta.mollieOnboarding = MollieOnboarding.create({ status: MollieStatus.Completed, canReceivePayments: true });
        await organization.save();
        await mollieMocker.setupToken(organization);
        mollieMocker.isAccessRevoked = true;
        await openPaymentAccounts(page);
        await expect(page.getByTestId('mollie-disconnected')).toBeVisible();

        mollieMocker.isAccessRevoked = false;
        await mollieMocker.setupToken(organization);
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        await expect(page.getByTestId('mollie-account')).toContainText('BE68 5390 0754 7034');
        await expect(page.getByTestId('mollie-disconnected')).toHaveCount(0);
    });

    test('Cancelling at Mollie forgets where the connection started', async ({ page }) => {
        await login(page, Permissions.create({ level: PermissionLevel.Full }));
        const path = '/beheerders/' + organization.uri + '/start/betaal-accounts/oauth/mollie';
        await page.goto(WorkerData.urls.dashboard);
        await page.evaluate((path) => {
            window.localStorage.setItem('mollie-saved-state', 'test-state');
            window.localStorage.setItem('mollie-saved-redirect-url', path);
        }, path);

        await page.goto(WorkerData.urls.dashboard + '/oauth/mollie?error=access_denied&state=test-state');
        await expect(page.getByRole('heading', { name: 'Betaalaccounts' }).first()).toBeVisible();
        await expect.poll(() => page.evaluate(() => [
            window.localStorage.getItem('mollie-saved-state'),
            window.localStorage.getItem('mollie-saved-redirect-url'),
        ])).toEqual([null, null]);
    });

    test.describe('Checks of Mollie that overlap with something else', () => {
        const returnToTab = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

        /** Holds the next check until the returned function is called, and then answers with this response. */
        async function holdCheck(page: Page, body: Buffer) {
            let answer!: () => void;
            const isAllowed = new Promise<void>((resolve) => {
                answer = resolve;
            });
            await page.route('**/mollie/check', async (route) => {
                await isAllowed;
                await route.fulfill({ body, contentType: 'application/json' });
            }, { times: 1 });
            return async () => {
                const response = page.waitForResponse('**/mollie/check');
                answer();
                await response;
            };
        }

        test.beforeEach(async () => {
            organization.privateMeta.mollieOnboarding = MollieOnboarding.create({ status: MollieStatus.Completed, canReceivePayments: true });
            await organization.save();
            await mollieMocker.setupToken(organization);
        });

        test('The other accounts are visible while Mollie answers slowly', async ({ page }) => {
            await stripeMocker.createStripeAccount(organization.id);
            const answer = await holdCheck(page, Buffer.from('{}'));
            await openPaymentAccounts(page);
            await expect(page.getByTestId('stripe-account')).toBeVisible();
            await expect(page.getByTestId('mollie-account')).toContainText('Gegevens van Mollie ophalen');

            await answer();
            await expect(page.getByTestId('mollie-account')).not.toContainText('Gegevens van Mollie ophalen');
        });

        test('A failed check on return shows no error', async ({ page }) => {
            await openPaymentAccounts(page);
            const account = page.getByTestId('mollie-account');
            await expect(account).toContainText('BE68 5390 0754 7034');

            await page.route('**/mollie/check', route => route.fulfill({ status: 500, body: '' }));
            const failed = page.waitForResponse('**/mollie/check');
            await returnToTab(page);
            await failed;
            await page.waitForTimeout(500);
            await expect(page.locator('.toast-view')).toHaveCount(0);
            await expect(account).toContainText('BE68 5390 0754 7034');
        });

        test('An answer from before disconnecting is ignored', async ({ page }) => {
            const firstCheck = page.waitForResponse('**/mollie/check');
            await openPaymentAccounts(page);
            const connectedBody = await (await firstCheck).body();
            const account = page.getByTestId('mollie-account');
            await expect(account).toContainText('BE68 5390 0754 7034');

            const answer = await holdCheck(page, connectedBody);
            const request = page.waitForRequest('**/mollie/check');
            await returnToTab(page);
            await request;
            await account.getByRole('button', { name: 'Opties' }).click();
            await page.getByTestId('context-menu-item').filter({ hasText: 'Loskoppelen' }).click();
            await page.getByTestId('centered-message').getByRole('button', { name: 'Ja, loskoppelen' }).click();
            await expect(account).toHaveCount(0);

            await answer();
            await page.waitForTimeout(500);
            await expect(account).toHaveCount(0);
            await expect(page.getByTestId('mollie-disconnected')).toHaveCount(0);
        });

        test('Mollie is checked again when another account was connected during the check', async ({ page }) => {
            const answer = await holdCheck(page, Buffer.from('{}'));
            await openPaymentAccounts(page);
            const account = page.getByTestId('mollie-account');
            await expect(account).toBeVisible();

            await page.getByTestId('add-payment-account').click();
            await page.getByTestId('context-menu-item').filter({ hasText: 'Bancontact Pay' }).click();
            await page.getByTestId('centered-message').getByRole('textbox', { name: 'API-key' }).fill('first-key');
            await page.getByTestId('centered-message').getByRole('button', { name: 'Koppelen' }).click();
            await expect(page.getByTestId('payconiq-account')).toBeVisible();

            await answer();
            await expect(account).toContainText('BE68 5390 0754 7034');
        });

        test('Billing details for Stripe that were added during the check are kept', async ({ page }) => {
            organization.meta.companies = [Company.create({ name: 'Ruimtereis', address: organization.address })];
            await organization.save();
            const firstCheck = page.waitForResponse('**/mollie/check');
            await addStripeAccount(page);
            const body = await (await firstCheck).body();

            const answer = await holdCheck(page, body);
            const request = page.waitForRequest('**/mollie/check');
            await returnToTab(page);
            await request;
            await page.getByTestId('add-company').click();
            await page.getByRole('button', { name: /^Rechtsvorm: / }).click();
            await page.getByRole('option', { name: 'Feitelijke vereniging' }).click();
            await page.getByRole('button', { name: 'Opslaan' }).last().click();
            await expect(page.getByTestId('stripe-company')).toHaveCount(2);

            await answer();
            await page.waitForTimeout(500);
            await expect(page.getByTestId('stripe-company')).toHaveCount(2);
        });
    });

    for (const isFullAdmin of [true, false]) {
        test(`The payment methods of a webshop ${isFullAdmin ? 'link to the payment accounts for a full administrator' : 'do not link to the payment accounts for an administrator of only that webshop'}`, async ({ page }) => {
            const account = await stripeMocker.createStripeAccount(organization.id);
            account.meta.requirements.current_deadline = Math.floor(new Date(2030, 0, 15).getTime() / 1000);
            account.meta.capabilities.set('ideal_payments', 'inactive');
            await account.save();
            const webshop = await new WebshopFactory({ organizationId: organization.id, name: 'Wafelverkoop' }).create();

            await login(page, isFullAdmin
                ? Permissions.create({ level: PermissionLevel.Full })
                : Permissions.create({
                        level: PermissionLevel.None,
                        resources: new Map([
                            [PermissionsResourceType.Webshops, new Map([[webshop.id, ResourcePermissions.create({
                                resourceName: 'Wafelverkoop',
                                level: PermissionLevel.Full,
                            })]])],
                        ]),
                    }));
            await openWebshopPaymentMethods(page, webshop.meta.name.toString());

            const links = isFullAdmin ? 1 : 0;
            await expect(page.getByText('Breng je gegevens bij Stripe in orde')).toBeVisible();
            await expect(page.getByRole('button', { name: 'Nakijken' })).toHaveCount(links);

            const method = page.locator('label').filter({ has: page.getByRole('heading', { name: 'iDEAL' }) });
            await expect(method.getByRole('button', { name: 'Activeren' })).toHaveCount(links);
            // The checkbox in this label is disabled, but a click on the row explains why.
            // A forced click does not wait until the view has stopped sliding in.
            const title = method.getByRole('heading');
            await waitForAnimationEnd(title);
            // The spinner lies over the rows until it has faded away
            await expect(page.locator('.fade-leave-active')).toHaveCount(0);
            await title.click({ force: true });
            await expect(page.getByText('iDEAL is niet beschikbaar voor je Stripe account.')).toBeVisible();
            await expect(page.getByText('Open instellingen')).toHaveCount(links);
        });
    }

    test('An account that is added from the payment methods of a webshop can be used without reloading', async ({ page }) => {
        const webshop = await new WebshopFactory({ organizationId: organization.id, name: 'Wafelverkoop' }).create();
        await login(page, Permissions.create({ level: PermissionLevel.Full }));
        await openWebshopPaymentMethods(page, webshop.meta.name.toString());

        const activate = page.locator('label').filter({ has: page.getByRole('heading', { name: 'Bancontact', exact: true }) }).getByRole('button', { name: 'Activeren' });
        await activate.click();
        await expect(page.getByRole('heading', { name: 'Betaalaccounts' }).first()).toBeVisible();

        await stripeMocker.createStripeAccount(organization.id);
        await page.locator('[data-testid="close-button"]:visible').last().click();
        await expect(activate).toHaveCount(0);
    });

    test('The choice for no account stays after returning to the payment methods of a webshop', async ({ page }) => {
        for (let i = 0; i < 2; i++) {
            await stripeMocker.createStripeAccount(organization.id);
        }
        const webshop = await new WebshopFactory({ organizationId: organization.id, name: 'Wafelverkoop' }).create();
        await login(page, Permissions.create({ level: PermissionLevel.Full }));
        await openWebshopPaymentMethods(page, webshop.meta.name.toString());

        const dropdown = page.getByRole('button', { name: /^Betaalaccount: / });
        await expect(dropdown).not.toHaveText('Geen');
        await dropdown.click();
        await page.getByRole('listbox', { name: 'Betaalaccount' }).getByRole('option', { name: 'Geen' }).click();
        await expect(dropdown).toHaveText('Geen');

        const refresh = page.waitForResponse('**/stripe/accounts');
        await page.evaluate(() => {
            window.dispatchEvent(new Event('blur'));
            window.dispatchEvent(new Event('focus'));
        });
        await refresh;
        await expect(dropdown).toHaveText('Geen');
    });

    test('The payment methods of a webshop stay when the Stripe accounts can not be loaded', async ({ page }) => {
        const account = await stripeMocker.createStripeAccount(organization.id);
        const webshop = await new WebshopFactory({ organizationId: organization.id, name: 'Wafelverkoop' }).create();
        webshop.meta.paymentConfiguration.paymentMethods = [PaymentMethod.Bancontact, PaymentMethod.Transfer];
        webshop.privateMeta.paymentConfiguration.stripeAccountId = account.id;
        await webshop.save();
        await page.route('**/stripe/accounts', route => route.fulfill({ status: 500, body: '' }));
        await login(page, Permissions.create({ level: PermissionLevel.Full }));
        await openWebshopPaymentMethods(page, webshop.meta.name.toString());

        await page.locator('label').filter({ has: page.getByRole('heading', { name: 'Betalingen ter plaatse' }) }).locator('.checkbox').click();
        await page.getByRole('button', { name: 'Opslaan' }).click();
        await expect.poll(async () => [...(await Webshop.getByID(webshop.id))!.meta.paymentConfiguration.paymentMethods].sort()).toEqual(
            [PaymentMethod.Bancontact, PaymentMethod.PointOfSale, PaymentMethod.Transfer].sort(),
        );
    });
});
