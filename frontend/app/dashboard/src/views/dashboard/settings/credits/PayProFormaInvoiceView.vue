<template>
    <LoadingViewTransition :error-box="errors.errorBox">
        <SaveView v-if="mandates !== null" :title="title" :loading="loading" :error-box="errors.errorBox" :action="{ type: 'finish', text: $t('Betalen'), icon: 'card' }" data-testid="pay-pro-forma-view" @save="pay">
            <STTitle>{{ title }}</STTitle>
            <p v-if="proForma.createdInvoice">
                {{ $t('Kies hoe je factuur {number} betaalt.', { number: proForma.createdInvoice.number ?? '' }) }}
            </p>
            <p v-else>
                {{ $t('Je krijgt de factuur zodra we je betaling ontvangen.') }}
            </p>

            <STErrorsDefault :error-box="errors.errorBox" />

            <STDefinitionList>
                <STDefinitionListItem :label="$t('Te betalen')">
                    <STPrice :label="formatPrice(proForma.invoice.totalWithVAT)" />
                </STDefinitionListItem>
                <STDefinitionListItem v-if="purchaseOrderNumber" :label="$t('Bestelbonnummer')" :value="purchaseOrderNumber" />
            </STDefinitionList>

            <STSeparator />
            <STTitle :level="2">
                {{ $t('Betaalmethode') }}
            </STTitle>
            <STGrid v-if="mandates.length > 0">
                <PaymentMandateRadioRow v-for="mandate of mandates" :key="mandate.id" v-model="mandateId" :mandate="mandate" />
                <STGridItem selectable element-name="label" class="right-stack left-center" data-testid="other-payment-method">
                    <template #left>
                        <Radio v-model="mandateId" name="choose-mandate" :value="null" />
                    </template>
                    <STListItemTitle :title="$t('Andere betaalmethode')" />
                    <STSecondaryText :label="$t('Je kiest ze hieronder.')" />
                    <template #right>
                        <STThumbnail size="large" icon="card" variant="gray" />
                    </template>
                </STGridItem>
            </STGrid>
            <STSeparator v-if="mandates.length > 0 && mandateId === null" />
            <PaymentSelectionList v-if="mandateId === null" v-model="paymentMethod" :payment-configuration="paymentConfiguration" :amount="proForma.invoice.totalWithVAT" :customer="proForma.invoice.customer" :country="organization.address.country" />
        </SaveView>
    </LoadingViewTransition>
</template>

<script lang="ts" setup>
import LoadingViewTransition from '@stamhoofd/components/containers/LoadingViewTransition.vue';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { useContext } from '@stamhoofd/components/hooks/useContext';
import { useRequiredOrganization } from '@stamhoofd/components/hooks/useOrganization';
import Radio from '@stamhoofd/components/inputs/Radio.vue';
import STGrid from '@stamhoofd/components/layout/STGrid.vue';
import STGridItem from '@stamhoofd/components/layout/STGridItem.vue';
import PaymentMandateRadioRow from '@stamhoofd/components/mandates/PaymentMandateRadioRow.vue';
import { useOrganizationPaymentMandates } from '@stamhoofd/components/mandates/useOrganizationPaymentMandates';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import { useNavigationActions } from '@stamhoofd/components/types/NavigationActions.ts';
import PaymentSelectionList from '@stamhoofd/components/views/PaymentSelectionList.vue';
import type { BaseOrganization } from '@stamhoofd/structures';
import { PaymentMethod } from '@stamhoofd/structures';
import type { ProFormaInvoice } from '@stamhoofd/structures/billing/ProFormaInvoice.js';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import STPrice from '@stamhoofd/ui/typography/STPrice.vue';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { computed, ref, watch } from 'vue';
import { handleCheckoutResponse } from '../packages/handleCheckoutResponse';
import { useCreditsEnabled } from './useCreditsEnabled';
import { useProFormaInvoices } from './useProFormaInvoices';

const props = defineProps<{
    proForma: ProFormaInvoice;
    sellingOrganization: BaseOrganization;
    /** Mentioned on the invoice that is created after paying */
    purchaseOrderNumber: string | null;
}>();

const title = $t('Betalen');
const errors = useErrors();
const loading = ref(false);
const context = useContext();
const organization = useRequiredOrganization();
const navigate = useNavigationActions();
const { payProFormaInvoice } = useProFormaInvoices();
const { getPaymentConfiguration } = useCreditsEnabled();
const paymentMethod = ref<PaymentMethod | null>(null);
const paymentConfiguration = computed(() => getPaymentConfiguration(props.sellingOrganization, props.proForma.invoice.customer));
const { mandates } = props.sellingOrganization.meta.registrationPaymentConfiguration.enableMandates
    ? useOrganizationPaymentMandates({ sellingOrganizationId: props.sellingOrganization.id, errors })
    : { mandates: ref([]) };
/** Null to choose another payment method */
const mandateId = ref<string | null | undefined>(null);

watch(mandates, (n, old) => {
    if (n && (old === null || !n.some(m => m.id === mandateId.value && !m.isBlocked))) {
        mandateId.value = n.find(m => !m.isBlocked)?.id ?? null;
    }
});

async function pay() {
    const mandate = mandates.value?.find(m => m.id === mandateId.value) ?? null;
    const method = mandate ? PaymentMethod.Unknown : paymentMethod.value;
    if (loading.value || !method) {
        return;
    }
    loading.value = true;
    errors.errorBox = null;

    try {
        const response = await payProFormaInvoice(props.sellingOrganization.id, props.proForma.id, {
            purchaseOrderNumber: props.purchaseOrderNumber,
            paymentMethod: method,
            mandate,
        });
        await handleCheckoutResponse({
            response,
            sellingOrganization: props.sellingOrganization,
            context: context.value,
            navigate,
        });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        loading.value = false;
    }
}
</script>
