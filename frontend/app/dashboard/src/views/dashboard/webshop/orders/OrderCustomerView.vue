<template>
    <div v-if="visible" class="st-view" :style="bottomSheetStyle" data-testid="order-customer-view">
        <!-- Next to the row that opened it, the sheet needs no title. Swiping a bottom sheet away or tapping next to it closes it, so no close button there. -->
        <STNavigationBar v-if="bottomSheet" :title="$t('%ZwU')" disable-dismiss />

        <main>
            <STTitle v-if="bottomSheet" :level="2" size="large">
                {{ $t('%ZwU') }}
            </STTitle>

            <STDefinitionList>
                <STDefinitionListItem :label="$t('%1Os')" :value="order.data.customer.name" />
                <STDefinitionListItem v-if="order.data.customer.email" :label="$t('%1FK')">
                    <EmailAddresses :emails="[order.data.customer.email]" />
                </STDefinitionListItem>
                <STDefinitionListItem :label="$t('%2k')" :value="order.data.customer.phone" copyable />
                <STDefinitionListItem v-if="order.data.customer.birthDay" :label="$t('%17w')" :value="Formatter.date(order.data.customer.birthDay, true)" />
                <STDefinitionListItem v-if="order.data.customer.gender !== Gender.Other" :label="$t('%Zd4')" :value="getGenderName(order.data.customer.gender)" />
                <STDefinitionListItem v-if="!order.data.address" :label="$t('%Cn')" :value="order.data.customer.address?.toString()" copyable />
                <STDefinitionListItem v-if="webshop && order.consumerLanguage !== webshop.meta.getFixedLanguage(organization?.language ?? null)" :label="$t('%14T')" :value="LanguageHelper.getName(order.consumerLanguage)" />
                <STDefinitionListItem v-for="a in order.data.fieldAnswers" :key="a.field.id" layout="stacked" :label="a.field.name.toString()" :value="a.answer" :placeholder="$t('%1CJ')" />
            </STDefinitionList>

            <!-- Questions about the customer belong to the customer details: no separate title -->
            <RecordCategoryAnswersBox v-if="recordCategory" :category="recordCategory" :value="order.data" />
        </main>
    </div>
</template>

<script lang="ts" setup>
import EmailAddresses from '@stamhoofd/components/email/EmailAddresses.vue';
import { useOrganization } from '@stamhoofd/components/hooks/useOrganization.ts';
import RecordCategoryAnswersBox from '@stamhoofd/components/records/components/RecordCategoryAnswersBox.vue';
import type { PrivateOrder } from '@stamhoofd/structures';
import { Gender, getGenderName, LanguageHelper } from '@stamhoofd/structures';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';
import { useBottomSheet, useBottomSheetViewStyle } from '@stamhoofd/ui/overlays/useBottomSheet.ts';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';
import type { WebshopManager } from '../WebshopManager';
import { useOrderSheetAccess } from './useOrderAccess';

/** The details of the person who placed an order, in a sheet of OrderView. */
const props = defineProps<{
    order: PrivateOrder;
    webshopManager: WebshopManager;
}>();

const organization = useOrganization();
const bottomSheet = useBottomSheet();
const bottomSheetStyle = useBottomSheetViewStyle();
const { visible } = useOrderSheetAccess(props.webshopManager, props.order);

const webshop = computed(() => props.webshopManager.webshop);
const recordCategory = computed(() => {
    const category = webshop.value?.meta.customerSettings.recordCategory;
    return category?.isEnabled(props.order.data) ? category : null;
});
</script>
