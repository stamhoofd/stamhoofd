<template>
    <div v-if="visible" class="st-view" :style="bottomSheetStyle" data-testid="order-checkout-method-view">
        <!-- Next to the row that opened it, the sheet needs no title. Swiping a bottom sheet away or tapping next to it closes it, so no close button there. -->
        <STNavigationBar v-if="bottomSheet" :title="title" disable-dismiss />

        <main>
            <STTitle v-if="bottomSheet" :level="2" size="large">
                {{ title }}
            </STTitle>

            <STDefinitionList>
                <CheckoutMethodDefinitionListItems :data="order.data" />
            </STDefinitionList>
        </main>
    </div>
</template>

<script lang="ts" setup>
import CheckoutMethodDefinitionListItems from '@stamhoofd/components/views/CheckoutMethodDefinitionListItems.vue';
import type { PrivateOrder } from '@stamhoofd/structures';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';
import { useBottomSheet, useBottomSheetViewStyle } from '@stamhoofd/ui/overlays/useBottomSheet.ts';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { computed } from 'vue';
import type { WebshopManager } from '../WebshopManager';
import { useOrderSheetAccess } from './useOrderAccess';

/** The details of the takeout, delivery or consumption on site of an order, in a sheet of OrderView. */
const props = defineProps<{
    order: PrivateOrder;
    webshopManager: WebshopManager;
}>();

const bottomSheet = useBottomSheet();
const bottomSheetStyle = useBottomSheetViewStyle();
const { visible } = useOrderSheetAccess(props.webshopManager, props.order);

const title = computed(() => props.order.data.checkoutMethod?.typeName ?? '');
</script>
