<template>
    <STListItem :selectable="true" class="right-stack" data-testid="invoice-row" @click="openInvoice">
        <h3 class="style-title-list">
            {{ capitalizeFirstLetter(InvoiceTypeHelper.getName(invoice.type)) }} {{ invoice.number }}
        </h3>
        <p v-if="invoice.invoicedAt" class="style-description">
            {{ formatDate(invoice.invoicedAt, true) }}
        </p>

        <p v-if="description" class="style-description pre-wrap" v-text="description" />

        <template #right>
            <button v-if="invoice.xml && invoice.pdf" v-tooltip="$t('Download PDF in plaats van XML (niet officieel)')" type="button" class="button icon color-pdf file-pdf" @click.stop="downloadInvoicePdf(invoice)" />
            <STButton v-if="invoice.xml || invoice.pdf" v-tooltip="$t('%1B7')" variant="icon" icon="download" :label="$t('%1B7')" @click.stop="downloadInvoice(invoice)" />
            <STListItemArrow />
        </template>
    </STListItem>
</template>

<script lang="ts" setup>
import { useShow } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { reportCaughtException } from '#errors/reportCaughtException';
import type { Invoice } from '@stamhoofd/structures';
import { InvoiceTypeHelper } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STListItemArrow from '@stamhoofd/ui/layout/STListItemArrow.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';
import { useDownloadInvoice } from './hooks/useDownloadInvoice';

const props = defineProps<{
    invoice: Invoice;
}>();

const description = computed(() => {
    if (props.invoice.items.length > 2) {
        return $t('%1Zv', { count: props.invoice.items.length });
    }
    return Formatter.uniqueArray(props.invoice.items.map(i => i.name)).join('\n');
});

const show = useShow();
const { downloadInvoice, downloadInvoicePdf } = useDownloadInvoice();

function openInvoice() {
    show({
        components: [
            AsyncComponent(() => import('./InvoiceView.vue'), { invoice: props.invoice }),
        ],
    }).catch(reportCaughtException('browser.navigation.show'));
}

</script>
