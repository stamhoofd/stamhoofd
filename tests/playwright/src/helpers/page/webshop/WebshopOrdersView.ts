import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import type { PaymentMethod, Product } from '@stamhoofd/structures';
import type { TestAddress, TestBirthDay } from '../../../flows/WebshopOrderFlow.js';
import { TableHelper } from '../TableHelper.js';
import { EditOrderView } from './EditOrderView.js';

export class WebshopOrdersView {
    constructor(public readonly page: Page) {
    }

    async addOrder({ firstName, lastName, email, phone, product, amount, paymentMethod, birthDay, gender, address }: { firstName: string; lastName: string; email: string; phone?: string; product: Product; amount?: number; paymentMethod?: PaymentMethod; birthDay?: TestBirthDay; gender?: 'Male' | 'Female' | 'Other'; address?: TestAddress }) {
        // table
        const table = new TableHelper(this.page);
        await table.clickAction('Bestelling toevoegen');

        const editOrderView = new EditOrderView(this.page);
        await editOrderView.fillCustomerData({ firstName, lastName, email, phone, birthDay, gender, address });
        await editOrderView.addProduct({
            product,
            amount: amount ?? 1,
        });

        if (paymentMethod) {
            await editOrderView.selectPaymentMethod(paymentMethod);
        }

        await editOrderView.save();
    }

    async waitForFirstRow() {
        const table = new TableHelper(this.page);
        await table.waitForFirstRow();
    }

    /**
     * Select all orders and mark their payments as paid via the
     * "Wijzig betaalstatus" → "Betaald" table action.
     */
    async markAllOrdersPaid() {
        const table = new TableHelper(this.page);
        await table.waitForFirstRow();
        await table.toggleSelectAllRows();
        await table.clickActions(['Wijzig betaalstatus', 'Betaald']);

        // Marking a transfer as paid may ask for confirmation (it can send an email)
        const confirmButton = this.page.getByRole('button', { name: 'Markeer als betaald' });
        // Leaving the page before the payments are saved would cancel the request
        const [saved] = await Promise.all([
            this.page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname.endsWith('/organization/payments')),
            confirmButton.click(),
        ]);
        expect(saved.ok()).toBe(true);
    }
}
