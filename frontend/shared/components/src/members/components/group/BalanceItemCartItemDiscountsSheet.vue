<template>
    <div class="st-view" :style="bottomSheetStyle">
        <!-- Swiping a bottom sheet away or tapping next to it closes it, so no close button there -->
        <STNavigationBar v-if="!popup" :title="$t('%1Xl')" :disable-dismiss="!!bottomSheet" />

        <main>
            <STTitle v-if="!popup">
                {{ $t('%1Xl') }}
            </STTitle>

            <STList>
                <BalanceItemCartItemDiscountRow v-for="item of items" :key="item.id" :item="item" />
            </STList>
        </main>
    </div>
</template>

<script lang="ts" setup>
import STList from '#layout/STList.vue';
import { usePopup } from '@stamhoofd/browser-navigation';
import { useBottomSheet, useBottomSheetViewStyle } from '@stamhoofd/ui/overlays/useBottomSheet.ts';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import type { BalanceItemCartItem } from '@stamhoofd/structures';
import BalanceItemCartItemDiscountRow from './BalanceItemCartItemDiscountRow.vue';

withDefaults(
    defineProps<{
        items: BalanceItemCartItem[];
    }>(), {
    },
);

const popup = usePopup();
const bottomSheet = useBottomSheet();
const bottomSheetStyle = useBottomSheetViewStyle();

</script>
