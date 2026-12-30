<template>
    <STListItem :selectable="true" :class="'right-stack ' + (invoice.theme ?? '')" @click="navigate(Route)">
        <template #left>
            <STThumbnail size="large" :icon="icon" />
        </template>

        <h3 class="style-title-list">
            {{ capitalizeFirstLetter(InvoiceTypeHelper.getName(invoice.type)) }} {{ invoice.number ?? invoice.id }}
        </h3>

        <p v-if="invoice.invoicedAt" class="style-description-small">
            {{ formatDate(invoice.invoicedAt) }}
        </p>

        <p v-if="description" class="style-description-small pre-wrap" v-text="description" />

        <template #right>
            <STPrice :label="formatPrice(invoice.totalWithVAT)" :variant="invoice.totalWithVAT < 0 ? 'negative' : undefined" />
            <span class="icon arrow-right-small gray" />
        </template>
    </STListItem>
</template>

<script setup lang="ts">
import { defineRoute, useNavigate } from '@stamhoofd/browser-navigation';
import type { Invoice } from '@stamhoofd/structures';
import { InvoiceType, InvoiceTypeHelper } from '@stamhoofd/structures';
import STPrice from '@stamhoofd/ui/typography/STPrice.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';

const props = withDefaults(
    defineProps<{
        invoice: Invoice;
        invoices?: Invoice[];
    }>(), {
        invoices: () => [],
    },
);

const navigate = useNavigate();

const icon = computed(() => {
    switch (props.invoice.type) {
        case InvoiceType.Invoice: return 'invoice';
        case InvoiceType.CreditNote: return 'credit-note';
        default: return 'bill';
    }
});

const description = computed(() => {
    if (props.invoice.items.length > 2) {
        return $t('%1Zv', { count: props.invoice.items.length });
    }
    return Formatter.uniqueArray(props.invoice.items.map(i => i.name)).join('\n');
});

const Route = defineRoute({
    url: props.invoice.id,
    show: true,
    component: async () => (await import('../InvoiceView.vue')).default,
    defaultProperties() {
        return {
            invoice: props.invoice,
            getNext: (invoice: Invoice) => {
                const index = props.invoices.findIndex(i => i.id === invoice.id);
                if (index === -1 || index === props.invoices.length - 1) {
                    return null;
                }
                return props.invoices[index + 1];
            },
            getPrevious: (invoice: Invoice) => {
                const index = props.invoices.findIndex(i => i.id === invoice.id);
                if (index === -1 || index === 0) {
                    return null;
                }
                return props.invoices[index - 1];
            },
        };
    },
});
</script>
