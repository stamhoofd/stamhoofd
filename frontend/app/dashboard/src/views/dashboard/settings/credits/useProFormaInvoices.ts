import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import type { RequestInitializer } from '@stamhoofd/common-networking';
import { useRequestOwner } from '@stamhoofd/components/hooks/networking/useRequestOwner';
import { useContext } from '@stamhoofd/components/hooks/useContext';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus';
import type { OrganizationCheckout, PaymentMethod } from '@stamhoofd/structures';
import { CheckoutResponse } from '@stamhoofd/structures';
import type { PaymentMandate } from '@stamhoofd/structures/PaymentMandate.js';
import { ConvertProFormaInvoiceRequest, PatchProFormaInvoiceRequest, PayProFormaInvoiceRequest, ProFormaInvoice } from '@stamhoofd/structures/billing/ProFormaInvoice.js';

/** Sent after a pro forma invoice was changed */
export const PRO_FORMA_INVOICES_CHANGED = 'pro-forma-invoices-changed';

export function useProFormaInvoices() {
    const context = useContext();
    const owner = useRequestOwner();

    /** Also sent after an error: the server can finish a request that timed out */
    async function change<T>(request: RequestInitializer<T>) {
        try {
            return await context.value.authenticatedServer.request(request);
        } finally {
            await GlobalEventBus.sendEvent(PRO_FORMA_INVOICES_CHANGED, null);
        }
    }

    async function getProFormaInvoices(sellingOrganizationId: string) {
        const response = await context.value.authenticatedServer.request({
            method: 'GET',
            path: `/billing/${sellingOrganizationId}/pro-forma-invoices`,
            decoder: new ArrayDecoder(ProFormaInvoice as Decoder<ProFormaInvoice>),
            shouldRetry: true,
            owner,
        });
        return response.data;
    }

    async function createProFormaInvoice(sellingOrganizationId: string, checkout: OrganizationCheckout) {
        const response = await change({
            method: 'POST',
            path: `/billing/${sellingOrganizationId}/pro-forma-invoices`,
            body: checkout,
            decoder: ProFormaInvoice as Decoder<ProFormaInvoice>,
            shouldRetry: false,
            timeout: 60_000,
            owner,
        });
        return response.data;
    }

    async function savePurchaseOrderNumber(sellingOrganizationId: string, id: string, purchaseOrderNumber: string | null) {
        const response = await change({
            method: 'PATCH',
            path: `/billing/${sellingOrganizationId}/pro-forma-invoices/${id}`,
            body: PatchProFormaInvoiceRequest.create({ purchaseOrderNumber }),
            decoder: ProFormaInvoice as Decoder<ProFormaInvoice>,
            shouldRetry: false,
            owner,
        });
        return response.data;
    }

    async function convertProFormaInvoice(sellingOrganizationId: string, id: string, purchaseOrderNumber: string | null) {
        const response = await change({
            method: 'POST',
            path: `/billing/${sellingOrganizationId}/pro-forma-invoices/${id}/invoice`,
            body: ConvertProFormaInvoiceRequest.create({ purchaseOrderNumber }),
            decoder: CheckoutResponse as Decoder<CheckoutResponse>,
            shouldRetry: false,
            timeout: 60_000,
            owner,
        });
        return response.data;
    }

    async function payProFormaInvoice(sellingOrganizationId: string, id: string, options: { purchaseOrderNumber: string | null; paymentMethod: PaymentMethod; mandate: PaymentMandate | null }) {
        const url = new URL(window.location.href);
        // The app uses capacitor:// instead of https (setting the protocol doesn't work in all situations)
        const returnUrl = new URL(url.toString().replace(url.protocol, 'https:'));
        const response = await change({
            method: 'POST',
            path: `/billing/${sellingOrganizationId}/pro-forma-invoices/${id}/payment`,
            body: PayProFormaInvoiceRequest.create({
                ...options,
                redirectUrl: returnUrl,
                cancelUrl: returnUrl,
            }),
            decoder: CheckoutResponse as Decoder<CheckoutResponse>,
            shouldRetry: false,
            timeout: 60_000,
            owner,
        });
        return response.data;
    }

    async function deleteProFormaInvoice(sellingOrganizationId: string, id: string) {
        await change({
            method: 'DELETE',
            path: `/billing/${sellingOrganizationId}/pro-forma-invoices/${id}`,
            shouldRetry: false,
            owner,
        });
    }

    return { getProFormaInvoices, createProFormaInvoice, convertProFormaInvoice, payProFormaInvoice, deleteProFormaInvoice, savePurchaseOrderNumber };
}
