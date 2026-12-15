import { reportCaughtException } from '#errors/reportCaughtException';
import { ErrorBox } from '#errors/ErrorBox';
import { useContext } from '#hooks/useContext.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { AutoEncoderPatchType, Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder, deepSetArray, PatchableArray } from '@stamhoofd/common-encoding';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { PaymentMandate } from '@stamhoofd/structures/PaymentMandate.js';
import { reactive, ref } from 'vue';
import { useGlobalEventListener } from '../hooks/useGlobalEventListener';

/**
 * Get available mandates for your organization (current context), to pay at a different organization (B2B)
 */
export function useOrganizationPaymentMandates({
    payingOrganizationId = null,
    sellingOrganizationId,
    errors,
}: {
    payingOrganizationId?: string | null;
    sellingOrganizationId: string;
    errors: { errorBox: ErrorBox | null };
}) {
    const context = useContext();
    const owner = useRequestOwner();
    const loading = ref(true);
    const mandates = ref<PaymentMandate[] | null>(null);
    const updatingMandates = reactive(new Set<string>());

    // Reload after payment succeeded (mandates might have changed)
    useGlobalEventListener('payment-succeeded', async () => {
        load().catch(reportCaughtException('browser.components.use_organization_payment_mandates'));
    });

    // Load on create
    load().catch(reportCaughtException('browser.components.use_organization_payment_mandates'));

    async function load() {
        try {
            const response = await (payingOrganizationId ? context.value.getAuthenticatedServerForOrganization(payingOrganizationId) : context.value.authenticatedServer).request({
                method: 'GET',
                path: '/billing/' + encodeURIComponent(sellingOrganizationId) + '/mandates',
                shouldRetry: true,
                owner,
                decoder: new ArrayDecoder(PaymentMandate as Decoder<PaymentMandate>),
            });

            mandates.value = response.data;
        } catch (e) {
            errors.errorBox = new ErrorBox(e);
            mandates.value = [];
        }
        loading.value = false;
    }

    async function deleteMandate(mandateId: string) {
        if (updatingMandates.has(mandateId)) {
            return;
        }
        updatingMandates.add(mandateId);

        try {
            await (payingOrganizationId ? context.value.getAuthenticatedServerForOrganization(payingOrganizationId) : context.value.authenticatedServer).request({
                method: 'DELETE',
                path: '/billing/' + encodeURIComponent(sellingOrganizationId) + '/mandates/' + encodeURIComponent(mandateId),
                shouldRetry: false,
                owner,
            });

            if (mandates.value) {
                mandates.value = mandates.value.filter(m => m.id !== mandateId);
            }

            Toast.success($t('%1Sw')).show();
        } catch (e) {
            Toast.fromError(e).show();
        } finally {
            updatingMandates.delete(mandateId);
        }
    }

    async function patchMandate(patch: AutoEncoderPatchType<PaymentMandate>, successMessage: string) {
        const mandateId = patch.id;
        if (updatingMandates.has(mandateId)) {
            return;
        }
        updatingMandates.add(mandateId);

        try {
            const arr = new PatchableArray();
            arr.addPatch(patch);

            const response = await (payingOrganizationId ? context.value.getAuthenticatedServerForOrganization(payingOrganizationId) : context.value.authenticatedServer).request({
                method: 'PATCH',
                path: '/billing/' + encodeURIComponent(sellingOrganizationId) + '/mandates',
                body: arr,
                shouldRetry: false,
                owner,
                decoder: new ArrayDecoder(PaymentMandate as Decoder<PaymentMandate>),
            });

            if (mandates.value) {
                deepSetArray(mandates.value, response.data, { keepMissing: false });
            } else {
                mandates.value = response.data;
            }

            Toast.success(successMessage).show();
        } catch (e) {
            Toast.fromError(e).show();
        } finally {
            updatingMandates.delete(mandateId);
        }
    }

    async function setDefaultMandate(mandateId: string) {
        await patchMandate(PaymentMandate.patch({
            id: mandateId,
            isDefault: true,
        }), $t('%1QZ'));
    }

    /**
     * Block or unblock a mandate (only allowed for the selling organization)
     */
    async function setMandateBlocked(mandateId: string, blocked: boolean) {
        await patchMandate(PaymentMandate.patch({
            id: mandateId,
            blockedAt: blocked ? new Date() : null,
        }), blocked ? $t('%Zqr') : $t('%Zql'));
    }

    return {
        loading,
        deleteMandate,
        setDefaultMandate,
        setMandateBlocked,
        updatingMandates,
        mandates,
    };
}
