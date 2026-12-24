// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { SettlementService } from '@stamhoofd/backend/services/SettlementService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import type { Organization, User } from '@stamhoofd/models';
import { OrganizationFactory, Payment, UserFactory } from '@stamhoofd/models';
import { appToUri, PaymentCustomer, PaymentMethod, PaymentProvider, PaymentStatus, Permissions, STPackageBundle, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { SettlementChargeType } from '@stamhoofd/structures/settlements/SettlementChargeType.js';
import { SettlementStatus } from '@stamhoofd/structures/settlements/SettlementStatus.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { readFile } from 'node:fs/promises';
import XLSX from 'xlsx';
import { TableHelper, WorkerData } from '../helpers/index.js';

test.describe('Payouts of an organization @settlements', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    async function seed({ featureFlags = ['settlements'] } = {}) {
        const runId = `${WorkerData.id}-${Date.now()}`;
        const organization = await new OrganizationFactory({
            name: `Payouts ${runId}`,
            uri: `payouts-${runId}`,
            packages: [STPackageBundle.Members],
        }).create();
        organization.privateMeta.featureFlags = featureFlags;
        await organization.save();
        await STPackageService.updateOrganizationPackages(organization.id);

        const user = await new UserFactory({
            email: `payouts-${runId}@test.be`,
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        // Two payments of a different amount with a cost of € 0,39 each, and a second cost on one of them
        const mollie = await createPayout(organization, { provider: PaymentProvider.Mollie, reference: '1234567.2612.02', amount: 74_1200, settledAt: new Date(2026, 11, 15, 12) });
        await addPayment(mollie, 'Lotte', 45_0000);
        const jonas = await addPayment(mollie, 'Jonas', 30_0000);
        await addCost(mollie, jonas, -1000);
        await SettlementService.refreshTotals(mollie);

        // Pays out less than its payment
        const stripe = await createPayout(organization, { provider: PaymentProvider.Stripe, reference: 'STAMHOOFD', amount: 10_0000, settledAt: new Date(2026, 11, 8, 12) });
        await addPayment(stripe, 'Emma', 20_0000);
        await SettlementService.refreshTotals(stripe);

        return { organization, user };
    }

    async function createPayout(organization: Organization, data: { provider: PaymentProvider; reference: string; amount: number; settledAt: Date; status?: SettlementStatus }) {
        return await SettlementService.upsertSettlement({ ...data, externalId: 'payout-' + data.reference, organizationId: organization.id });
    }

    async function addPayment(settlement: Awaited<ReturnType<typeof createPayout>>, firstName: string, price: number) {
        const payment = new Payment();
        payment.organizationId = settlement.organizationId;
        payment.method = PaymentMethod.Bancontact;
        payment.provider = settlement.provider;
        payment.status = PaymentStatus.Succeeded;
        payment.price = price;
        payment.paidAt = settlement.settledAt;
        payment.customer = PaymentCustomer.create({ firstName, lastName: 'Peeters' });
        await payment.save();

        await SettlementService.upsertPaymentLine(settlement, { paymentId: payment.id, amount: price, externalId: 'payment-' + payment.id, occurredAt: settlement.settledAt });
        await addCost(settlement, payment, -3900);
        return payment;
    }

    async function addCost(settlement: Awaited<ReturnType<typeof createPayout>>, payment: Payment, amount: number) {
        await SettlementService.upsertCharge({
            type: SettlementChargeType.ProviderTransactionFee,
            amount,
            externalId: 'charge-' + payment.id + amount,
            providerInvoiceId: 'MOLR2026.0001399669',
            paymentId: payment.id,
            settlementId: settlement.id,
            organizationId: settlement.organizationId,
            occurredAt: settlement.settledAt,
        });
    }

    async function openFinances(page: Page, { organization, user }: { organization: Organization; user: User }) {
        const token = await SessionService.createSession(user);
        const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));
        await page.addInitScript(({ organizationId, tokenString }) => {
            window.localStorage.setItem('token-' + organizationId, tokenString);
        }, { organizationId: organization.id, tokenString });
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}/boekhouding`);
    }

    const rows = (page: Page) => page.getByTestId('table').locator('[data-testid="table-row"]:visible');

    test('follows a payout down to one of its payments', async ({ page }) => {
        await openFinances(page, await seed());
        await page.getByTestId('settlements-button').click();

        // Newest first
        await expect(rows(page)).toHaveText([/1234567\.2612\.02/, /STAMHOOFD/]);
        await rows(page).first().click();

        await expect(page.getByRole('img', { name: /komen overeen met het uitbetaalde bedrag/ })).toBeVisible();

        // Payments of different amounts are one line
        const lines = page.getByTestId('settlement-line');
        await expect(lines).toHaveText([/Bancontact\s*Aantal: 2\s*€\s75/]);
        await page.getByRole('radio', { name: /Kosten/ }).click();
        await expect(lines).toHaveText([/Bancontact\s*Aangerekend door Mollie\s*Factuur: MOLR2026\.0001399669\s*Aantal: 3\s*€\s0,88/]);

        await lines.first().click();
        const entries = page.getByTestId('settlement-entry');
        await expect(entries).toHaveCount(3);
        await expect(page.getByRole('heading', { name: 'Transactiekosten' }).last()).toBeVisible();
        await expect(page.getByText('MOLR2026.0001399669', { exact: true })).toBeVisible();
        await entries.filter({ hasText: 'Lotte Peeters' }).click();
        await expect(page.getByTestId('payment-view')).toContainText('Lotte Peeters');
    });

    test('goes to the next payout and the next payment with the arrows', async ({ page }) => {
        await openFinances(page, await seed());
        await page.getByTestId('settlements-button').click();
        await expect(rows(page)).toHaveText([/1234567\.2612\.02/, /STAMHOOFD/]);
        await rows(page).first().click();
        await expect(page.getByRole('heading', { name: '1234567.2612.02' }).last()).toBeVisible();
        await page.getByRole('radio', { name: /Kosten/ }).click();
        await page.getByRole('button', { name: 'Volgende uitbetaling' }).click();
        await expect(page.getByRole('heading', { name: 'STAMHOOFD' }).last()).toBeVisible();
        await expect(page.getByText(/er is een verschil van/)).toBeVisible();
        await page.getByRole('button', { name: 'Vorige uitbetaling' }).click();

        // The tab stays open. Jonas has a second cost: the arrow may not stay on the same payment
        await expect(page.getByRole('radio', { name: /Kosten/ })).toHaveAttribute('aria-checked', 'true');
        await expect(page.getByRole('heading', { name: '1234567.2612.02' }).last()).toBeVisible();
        await page.getByTestId('settlement-line').first().click();
        const entries = page.getByTestId('settlement-entry');
        await expect(entries).toHaveCount(3);
        await entries.filter({ hasText: 'Jonas Peeters' }).first().click();
        const payment = page.getByTestId('payment-view');
        await expect(payment).toContainText('Jonas Peeters');
        await payment.locator('.arrow-down:enabled, .arrow-up:enabled').first().click();
        await expect(payment).toContainText('Lotte Peeters');
    });

    test('warns when the payout differs from its revenue and costs', async ({ page }) => {
        await openFinances(page, await seed());
        await page.getByTestId('settlements-button').click();
        await rows(page).filter({ hasText: 'STAMHOOFD' }).click();

        await expect(page.getByText(/er is een verschil van/)).toBeVisible();
        await expect(page.getByRole('img', { name: /komen overeen met het uitbetaalde bedrag/ })).toHaveCount(0);
    });

    test('does not warn about a payout that is still pending', async ({ page }) => {
        const seeded = await seed();
        await createPayout(seeded.organization, { provider: PaymentProvider.Stripe, reference: 'PENDING', amount: 50_0000, settledAt: new Date(2026, 11, 20, 12), status: SettlementStatus.Pending });
        await openFinances(page, seeded);
        await page.getByTestId('settlements-button').click();
        await rows(page).filter({ hasText: 'PENDING' }).click();

        await expect(page.getByText(/nog in behandeling/)).toBeVisible();
        await expect(page.getByText(/er is een verschil van/)).toHaveCount(0);
    });

    test('shows the logo of the provider in the list view and filters on the provider', async ({ page }) => {
        await openFinances(page, await seed({ featureFlags: ['settlements', 'table-list-view'] }));
        await page.getByTestId('settlements-button').click();

        await expect(rows(page)).toHaveCount(2);
        // One logo per payout instead of the name, different per provider
        const logos = page.getByTestId('table').locator('img');
        await expect(logos).toHaveCount(2);
        expect(await logos.first().getAttribute('src')).not.toBe(await logos.last().getAttribute('src'));
        await expect(page.getByTestId('table')).not.toContainText('Mollie');

        await page.locator('.input-with-buttons').getByRole('button', { name: 'Filter' }).click();
        const sheet = page.locator('.positionable-sheet');
        for (const name of ['Uitbetalingsdatum', 'Uitbetaald bedrag', 'Mededeling']) {
            await expect(sheet.getByRole('option', { name, exact: true })).toBeVisible();
        }
        await sheet.getByRole('option', { name: 'Betaalprovider', exact: true }).click();
        await sheet.getByRole('option', { name: 'Stripe' }).click();
        await expect(page.getByTestId('filter-pill')).toHaveText([/Betaalprovider\s*is\s*Stripe/]);
        await expect(rows(page)).toHaveCount(1);
        await expect(rows(page)).toContainText('STAMHOOFD');
    });

    test('exports the selected payouts to Excel, with their revenue and costs', async ({ page }) => {
        await openFinances(page, await seed());
        await page.getByTestId('settlements-button').click();

        const table = new TableHelper(page);
        await table.waitForFirstRow();
        await table.toggleSelectRow('1234567.2612.02');
        await table.clickAction('Exporteer naar Excel');

        const exportView = page.getByTestId('save-view').filter({ has: page.getByRole('heading', { name: 'Exporteren naar Excel' }) });
        await exportView.getByTestId('save-button').click();

        // The file is prepared on the server and offered in a toast
        const downloadPromise = page.waitForEvent('download');
        await page.locator('.toast-view').filter({ hasText: 'Downloaden' }).click();
        const path = test.info().outputPath('payouts.xlsx');
        await (await downloadPromise).saveAs(path);

        const workbook = XLSX.read(await readFile(path));
        expect(workbook.SheetNames).toEqual(['Uitbetalingen', 'Opbrengsten', 'Kosten']);
        // The first column is the date, which Excel stores as a number
        const getRows = (sheet: string) => XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheet], { header: 1 }).map(row => row.slice(1));

        expect(getRows('Uitbetalingen')).toEqual([
            ['Mededeling', 'Betaalprovider', 'Opbrengsten', 'Kosten', 'Bedrag', 'Status'],
            ['1234567.2612.02', 'Mollie', 75, 0.88, 74.12, 'Uitbetaald'],
        ]);
        expect(getRows('Opbrengsten')).toEqual([
            ['Mededeling', 'Betaalprovider', 'Omschrijving', 'Toelichting', 'Aantal', 'Bedrag'],
            ['1234567.2612.02', 'Mollie', 'Bancontact', '', 2, 75],
        ]);
        expect(getRows('Kosten')).toEqual([
            ['Mededeling', 'Betaalprovider', 'Omschrijving', 'Toelichting', 'Factuur', 'Aantal', 'Bedrag'],
            ['1234567.2612.02', 'Mollie', 'Transactiekosten · Bancontact', 'Aangerekend door Mollie', 'MOLR2026.0001399669', 3, 0.88],
        ]);
    });

    test('is not available without the feature flag', async ({ page }) => {
        await openFinances(page, await seed({ featureFlags: [] }));
        await expect(page.getByRole('heading', { name: 'Boekhouding' }).first()).toBeVisible();
        await expect(page.getByTestId('settlements-button')).toHaveCount(0);
    });
});
