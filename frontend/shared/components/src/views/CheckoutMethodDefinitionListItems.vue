<template>
    <STDefinitionListItem v-if="data.timeSlot" :label="$t('%ag')" :value="Formatter.capitalizeFirstLetter(data.timeSlot.toString())" />
    <template v-if="data.checkoutMethod">
        <STDefinitionListItem :label="data.checkoutMethod.type === CheckoutMethodType.Delivery ? $t('%Va') : $t('%8a')" :value="data.checkoutMethod.name.toString() || locationAddress" :description="data.checkoutMethod.name.length ? locationAddress : null" />
        <STDefinitionListItem :label="$t('%Us')" :value="data.address?.toString()" copyable />
        <STDefinitionListItem v-if="data.deliveryPrice > 0" :label="$t('%Sn')" :value="Formatter.price(data.deliveryPrice)" />
        <STDefinitionListItem layout="stacked" :label="$t('%YT')" :value="data.checkoutMethod.description.toString()" />
    </template>
</template>

<script lang="ts" setup>
import type { OrderData } from '@stamhoofd/structures';
import { CheckoutMethodType, WebshopOnSiteMethod, WebshopTakeoutMethod } from '@stamhoofd/structures';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';

/** The rows of an STDefinitionList about the takeout, delivery or consumption on site of an order. */
const props = defineProps<{
    data: OrderData;
}>();

const locationAddress = computed(() => {
    const method = props.data.checkoutMethod;
    return method instanceof WebshopTakeoutMethod || method instanceof WebshopOnSiteMethod ? method.address.toString() : undefined;
});
</script>
