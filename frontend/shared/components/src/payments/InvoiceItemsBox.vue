<template>
    <STGrid>
        <STGridItem v-for="item of invoice.items" :key="item.id" :selectable="canShowItemFees(item)" :show-arrow="canShowItemFees(item)" class="price-grid" @click="openItem(item)">
            <template #left>
                <STThumbnail size="large" :icon="getBalanceItemTypeIcon(item.type)" />
            </template>

            <h3 class="style-title-list">
                {{ item.name }}
            </h3>

            <p v-if="item.description" class="style-description-small pre-wrap" v-text="item.description" />

            <p class="style-description-small">
                {{ $t('%1J3', {price: formatPrice(item.unitPrice)}) }}
            </p>

            <p v-if="STAMHOOFD.environment === 'development' && item.addedToUnitPriceToCorrectVAT !== 0" class="style-description-small">
                <span class="style-discount-old-price">{{ $t('%1J3', {price: formatPrice(item.unitPrice - item.addedToUnitPriceToCorrectVAT)}) }}</span>
                <span> ({{ formatPriceChange(item.addedToUnitPriceToCorrectVAT) }})</span>
            </p>

            <p v-if="invoice.VATTotal.length > 1" class="style-description-small">
                {{ $t('%1KT', {'percentage%': formatPercentage(item.VATPercentage * 100)}) }}
            </p>

            <template #middleRight>
                <p class="style-price-base" :class="{negative: item.quantity < 0}">
                    {{ formatFloat(item.quantity / 1_00_00) }}
                </p>
            </template>

            <template #right>
                <p class="style-price-base" :class="{negative: item.totalWithoutVAT < 0}">
                    {{ formatPrice(item.totalWithoutVAT) }}
                </p>
            </template>
        </STGridItem>
    </STGrid>

    <PriceBreakdownBox :price-breakdown="invoice.getPriceBreakdown({vatAction: {icon: 'info-circle', handler: showVATDetails}})" />
</template>

<script lang="ts" setup>
import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import PriceBreakdownBox from '#views/PriceBreakdownBox.vue';
import STGrid from '#layout/STGrid.vue';
import STGridItem from '#layout/STGridItem.vue';
import { usePositionableSheet } from '#tables/usePositionableSheet.ts';
import { getBalanceItemTypeIcon } from '@stamhoofd/structures';
import type { Invoice, InvoicedBalanceItem } from '@stamhoofd/structures';
import { useShowBalanceItemFees } from './hooks/useShowBalanceItemFees.ts';
import { default as InvoiceVATDetailsBox } from './InvoiceVATDetailsBox.vue';

const props = withDefaults(
    defineProps<{
        invoice: Invoice;
    }>(), {
    },
);

const { presentPositionableSheet } = usePositionableSheet();
const { canShowFees, showFees } = useShowBalanceItemFees();

function canShowItemFees(item: InvoicedBalanceItem) {
    return canShowFees({ type: item.type, payingOrganizationId: props.invoice.payingOrganizationId });
}

function openItem(item: InvoicedBalanceItem) {
    if (!canShowItemFees(item)) {
        return;
    }

    // A balance item can have more than one line, such as a separate line for a rounding difference
    const coveredAmount = props.invoice.items
        .filter(i => i.balanceItemId === item.balanceItemId)
        .reduce((sum, i) => sum + i.balanceInvoicedAmount, 0);

    showFees({ balanceItemId: item.balanceItemId, title: item.name, coveredAmount, openedFrom: 'invoice' });
}

async function showVATDetails(event: MouseEvent) {
    await presentPositionableSheet(event, {
        components: [
            new ComponentWithProperties(NavigationController, {
                root: new ComponentWithProperties(InvoiceVATDetailsBox, {
                    invoice: props.invoice,
                }),
            }),
        ],
    }, { minimumHeight: 185 });
}

</script>
