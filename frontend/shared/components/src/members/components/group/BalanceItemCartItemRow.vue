<template>
    <STListItem class="right-stack">
        <template #left>
            <STThumbnail :icon="getBalanceItemTypeIcon(item.item.type)" variant="gray" size="large" :count="item.item.amount > 1 ? item.item.amount : null" />
        </template>

        <BalanceItemTitleBox :item="item.item" :is-payable="true" :price="item.price" />

        <template #right>
            <p class="style-price-base">
                {{ formatPrice(item.price) }}
            </p>
            <button class="button icon trash gray" type="button" @click.stop="deleteMe()" />
        </template>
    </STListItem>
</template>

<script setup lang="ts">
import type { BalanceItemCartItem, RegisterCheckout } from '@stamhoofd/structures';
import { getBalanceItemTypeIcon } from '@stamhoofd/structures';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import BalanceItemTitleBox from '#payments/BalanceItemTitleBox.vue';

const props = withDefaults(
    defineProps<{
        item: BalanceItemCartItem;
        checkout: RegisterCheckout;
    }>(),
    {},
);

async function deleteMe() {
    props.checkout.removeBalanceItem(props.item);
}

</script>
