<template>
    <STView :title="title" :disable-pop="created" data-testid="unpaid-invoice-view">
        <p>{{ $t('Bezorg deze factuur aan wie de betaling uitvoert. Alle betaalgegevens staan op de factuur.') }}</p>

        <STMessageBox v-if="proForma.credits > 0" variant="info">
            {{ $t('Zodra de betaling binnen is, krijg je een e-mail en kan je de {credits} credits gebruiken. Kocht je ze voor een nieuw pakket? Activeer het daarna zelf bij Functionaliteiten activeren.', { credits: formatPrice(proForma.credits) }) }}
        </STMessageBox>

        <STDefinitionList>
            <STDefinitionListItem :label="$t('Factuurnummer')" :value="invoice.number" copyable />
            <STDefinitionListItem v-if="invoice.reference" :label="$t('Bestelbonnummer')" :value="invoice.reference" />
            <STDefinitionListItem :label="$t('Te betalen')">
                <STPrice :label="formatPrice(invoice.totalWithVAT)" />
            </STDefinitionListItem>
            <STDefinitionListItem v-if="invoice.didSendPeppol" :label="$t('Verstuurd')" :value="$t('Via Peppol')" />
            <STDefinitionListItem v-else-if="invoice.customer.email" :label="$t('Gemaild naar')" :value="invoice.customer.email" />
        </STDefinitionList>

        <template v-if="payment?.transferSettings?.iban">
            <STSeparator />
            <STTitle :level="2">
                {{ $t('Overschrijving') }}
            </STTitle>

            <STDefinitionList>
                <STDefinitionListItem :label="$t('Begunstigde')" :value="payment.transferSettings.creditor ?? invoice.seller.name" copyable />
                <STDefinitionListItem :label="$t('Rekeningnummer')" :value="Formatter.iban(payment.transferSettings.iban)" copyable />
                <STDefinitionListItem :label="$t('Mededeling')" :value="payment.transferDescription" copyable />
            </STDefinitionList>
        </template>

        <STSeparator />
        <STList>
            <STListItem selectable left-align="center" data-testid="pay-invoice" @click="pay">
                <template #left>
                    <STThumbnail size="large" icon="card" />
                </template>
                <STListItemTitle :title="$t('Nu betalen')" />
                <STSecondaryText :label="$t('Betaal meteen online in plaats van via overschrijving.')" />
                <template #right>
                    <STListItemArrow />
                </template>
            </STListItem>
        </STList>

        <template #toolbar-right>
            <STButton icon="download" data-testid="download-invoice" @click="downloadInvoicePdf(invoice)">
                {{ $t('Factuur downloaden') }}
            </STButton>
            <STButton variant="primary" data-testid="done" @click="dismiss({ force: true })">
                {{ $t('Klaar') }}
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
const title = props.created ? $t('Je factuur is klaar') : $t('Factuur {number}', { number: invoice.value.number ?? '' });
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
