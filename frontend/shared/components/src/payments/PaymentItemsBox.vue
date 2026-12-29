<template>
    <STGrid>
        <STGridItem v-for="item in sortedItems" :key="item.id" :selectable="canWrite || canShowFees(item.balanceItem)" :show-arrow="!canWrite && canShowFees(item.balanceItem)" class="price-grid" @click="openItem(item)">
            <template #left>
                <STThumbnail :icon="getBalanceItemTypeIcon(item.balanceItem.type)" variant="gray" size="large" :count="item.balanceItem.amount > 1 ? item.balanceItem.amount : null" />
            </template>

            <BalanceItemTitleBox :item="item.balanceItem" :is-payable="false" :price="item.price" :payment-status="payment.status" />

            <p v-if="item.quantity !== 1" class="style-description-small">
                {{ $t('%1J3', {price: formatPrice(item.unitPrice)}) }}
            </p>

            <template #middleRight>
                <span class="style-price-base" :class="{negative: item.quantity < 0}">{{ formatFloat(item.quantity) }}</span>
            </template>

            <template #right>
                <span class="style-price-base" :class="{negative: item.price < 0}">{{ item.price === 0 ? $t('%1Mn') : formatPrice(item.price, {maximumFractionDigits: 4}) }}</span>
            </template>
        </STGridItem>
    </STGrid>

    <PriceBreakdownBox :price-breakdown="payment.priceBreakdown" />
</template>

<script lang="ts" setup>
import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import STGrid from '#layout/STGrid.vue';
import STGridItem from '#layout/STGridItem.vue';
import PriceBreakdownBox from '#views/PriceBreakdownBox.vue';
import type { BalanceItem, BalanceItemPaymentDetailed, PaymentGeneral } from '@stamhoofd/structures';
import { getBalanceItemTypeIcon } from '@stamhoofd/structures';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { computed } from 'vue';

import BalanceItemTitleBox from './BalanceItemTitleBox.vue';
import { useShowBalanceItemFees } from './hooks/useShowBalanceItemFees.ts';
import { sortBalanceItemPayments } from './sortBalanceItemPayments.ts';

const props = withDefaults(
    defineProps<{
        payment: PaymentGeneral;
        canWrite?: boolean;
    }>(), {
        canWrite: false,
    },
);

const present = usePresent();
const { canShowFees, showFees } = useShowBalanceItemFees();
const sortedItems = computed(() => sortBalanceItemPayments(props.payment.balanceItemPayments));

async function openItem({ balanceItem }: BalanceItemPaymentDetailed) {
    if (props.canWrite) {
        await editBalanceItem(balanceItem);
    } else if (canShowFees(balanceItem)) {
        // A payment can have more than one line for the same balance item
        const coveredAmount = props.payment.balanceItemPayments
            .filter(p => p.balanceItem.id === balanceItem.id)
            .reduce((sum, p) => sum + p.price, 0);
        showFees({ balanceItemId: balanceItem.id, title: balanceItem.itemTitle, coveredAmount, openedFrom: 'payment' });
    }
}

async function editBalanceItem(balanceItem: BalanceItem) {
    const component = AsyncComponent(() => import('#payments/EditBalanceItemView.vue'), {
        balanceItem,
        isNew: false,
    });
    await present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: component,
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

</script>
