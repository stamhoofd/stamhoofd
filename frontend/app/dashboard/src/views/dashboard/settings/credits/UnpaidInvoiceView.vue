<template>
    <STView :title="title" :disable-pop="created" data-testid="unpaid-invoice-view">
        <p>{{ $t('%aeW') }}</p>

        <STMessageBox v-if="proForma.credits > 0" variant="info">
            {{ $t('%aih', { credits: formatPrice(proForma.credits) }) }}
        </STMessageBox>

        <STDefinitionList>
            <STDefinitionListItem :label="$t('%1YZ')" :value="invoice.number" copyable />
            <STDefinitionListItem v-if="invoice.reference" :label="$t('%acF')" :value="invoice.reference" />
            <STDefinitionListItem :label="$t('%m0')">
                <STPrice :label="formatPrice(invoice.totalWithVAT)" />
            </STDefinitionListItem>
            <STDefinitionListItem v-if="invoice.didSendPeppol" :label="$t('%agS')" :value="$t('%acn')" />
            <STDefinitionListItem v-else-if="invoice.customer.email" :label="$t('%abj')" :value="invoice.customer.email" />
        </STDefinitionList>

        <template v-if="payment?.transferSettings?.iban">
            <STSeparator />
            <STTitle :level="2">
                {{ $t('%abo') }}
            </STTitle>

            <STDefinitionList>
                <STDefinitionListItem :label="$t('%J5')" :value="payment.transferSettings.creditor ?? invoice.seller.name" copyable />
                <STDefinitionListItem :label="$t('%kc')" :value="Formatter.iban(payment.transferSettings.iban)" copyable />
                <STDefinitionListItem :label="$t('%J8')" :value="payment.transferDescription" copyable />
            </STDefinitionList>
        </template>

        <STSeparator />
        <STList>
            <STListItem selectable left-align="center" data-testid="pay-invoice" @click="pay">
                <template #left>
                    <STThumbnail size="large" icon="card" />
                </template>
                <STListItemTitle :title="$t('%ahz')" />
                <STSecondaryText :label="$t('%aec')" />
                <template #right>
                    <STListItemArrow />
                </template>
            </STListItem>
        </STList>

        <template #toolbar-right>
            <STButton icon="download" data-testid="download-invoice" @click="downloadInvoicePdf(invoice)">
                {{ $t('%aau') }}
            </STButton>
            <STButton variant="primary" data-testid="done" @click="dismiss({ force: true })">
                {{ $t('%K8') }}
            </STButton>
        </template>
    </STView>
</template>

<script lang="ts" setup>
import { useDismiss, useShow } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { useDownloadInvoice } from '@stamhoofd/components/payments/hooks/useDownloadInvoice.ts';
import type { BaseOrganization } from '@stamhoofd/structures';
import { Invoice, PaymentMethod } from '@stamhoofd/structures';
import type { ProFormaInvoice } from '@stamhoofd/structures/billing/ProFormaInvoice.js';
import { Formatter } from '@stamhoofd/utility';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STListItemArrow from '@stamhoofd/ui/layout/STListItemArrow.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STView from '@stamhoofd/ui/layout/STView.vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import STPrice from '@stamhoofd/ui/typography/STPrice.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { computed } from 'vue';

const props = withDefaults(defineProps<{
    /** With an invoice that isn't paid yet */
    proForma: ProFormaInvoice;
    sellingOrganization: BaseOrganization;
    /** The invoice was created just now */
    created?: boolean;
}>(), {
    created: false,
});

const invoice = computed(() => props.proForma.createdInvoice ?? Invoice.create({ ...props.proForma.invoice }));
const payment = computed(() => props.proForma.invoice.payments.find(p => p.method === PaymentMethod.Transfer) ?? null);
const title = props.created ? $t('%aaJ') : $t('%aeb', { number: invoice.value.number ?? '' });
const { downloadInvoicePdf } = useDownloadInvoice();
const show = useShow();
const dismiss = useDismiss();

async function pay() {
    await show({
        components: [
            AsyncComponent(() => import('./PayProFormaInvoiceView.vue'), {
                proForma: props.proForma,
                sellingOrganization: props.sellingOrganization,
                purchaseOrderNumber: invoice.value.reference,
            }),
        ],
    });
}
</script>
