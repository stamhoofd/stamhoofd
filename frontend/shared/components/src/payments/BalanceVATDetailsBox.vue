<template>
    <div class="st-view" :style="bottomSheetStyle">
        <!-- Swiping a bottom sheet away or tapping next to it closes it, so no close button there -->
        <STNavigationBar v-if="!popup" :title="$t('%1JE')" :disable-dismiss="!!bottomSheet" />

        <main>
            <STTitle v-if="!popup">
                {{ $t('%1JE') }}
            </STTitle>

            <STGrid>
                <STGridItem class="header price-grid">
                    {{ $t('%1KU') }}

                    <template #middleRight>
                        {{ $t('%1KV') }}
                    </template>

                    <template #right>
                        {{ $t('%1JE') }}
                    </template>
                </STGridItem>

                <STGridItem v-for="(subtotal, index) of vatBreakdown" :key="index" class="price-grid">
                    <h3 v-if="!subtotal.VATExcempt" class="style-title-list">
                        {{ formatPercentage(subtotal.VATPercentage * 100) }}
                    </h3>
                    <h3 v-else class="style-title-list">
                        {{ getVATExcemptInvoiceNote(subtotal.VATExcempt) }} ({{ formatPercentage(subtotal.VATPercentage * 100) }})
                    </h3>

                    <template #middleRight>
                        <p class="style-price-base" :class="{negative: subtotal.taxablePrice < 0}">
                            {{ formatPrice(subtotal.taxablePrice) }}
                        </p>
                    </template>

                    <template #right>
                        <p class="style-price-base" :class="{negative: subtotal.VAT < 0}">
                            {{ formatPrice(subtotal.VAT) }}
                        </p>
                    </template>
                </STGridItem>
            </STGrid>
        </main>
    </div>
</template>

<script lang="ts" setup>
import { usePopup } from '@stamhoofd/browser-navigation';
import { useBottomSheet, useBottomSheetViewStyle } from '@stamhoofd/ui/overlays/useBottomSheet.ts';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import STGrid from '#layout/STGrid.vue';
import STGridItem from '#layout/STGridItem.vue';
import type { BalanceItemVATSubtotal } from '@stamhoofd/structures';
import { getVATExcemptInvoiceNote } from '@stamhoofd/structures';
import STNavigationBar from '#navigation/STNavigationBar.vue';

defineProps<{
    vatBreakdown: BalanceItemVATSubtotal[];
}>();

const popup = usePopup();
const bottomSheet = useBottomSheet();
const bottomSheetStyle = useBottomSheetViewStyle();
</script>
