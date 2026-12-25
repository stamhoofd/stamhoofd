<template>
    <div class="st-view" :style="bottomSheetStyle">
        <!-- Swiping a bottom sheet away or tapping next to it closes it, so no close button there -->
        <STNavigationBar v-if="!popup" :title="$t('%1Xl')" :disable-dismiss="!!bottomSheet" />

        <main>
            <STTitle v-if="!popup">
                {{ $t('%1Xl') }}
            </STTitle>

            <STGrid>
                <BalanceItemRow v-for="item of items" :key="item.id" :item="item" :is-payable="true" />
            </STGrid>
        </main>
    </div>
</template>

<script lang="ts" setup>
import { usePopup } from '@stamhoofd/browser-navigation';
import { useBottomSheet, useBottomSheetViewStyle } from '@stamhoofd/ui/overlays/useBottomSheet.ts';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import STGrid from '#layout/STGrid.vue';
import BalanceItemRow from '#payments/BalanceItemRow.vue';
import type { BalanceItem } from '@stamhoofd/structures';

withDefaults(
    defineProps<{
        items: BalanceItem[];
    }>(), {
    },
);

const popup = usePopup();
const bottomSheet = useBottomSheet();
const bottomSheetStyle = useBottomSheetViewStyle();

</script>
