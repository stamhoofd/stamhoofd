<template>
    <span class="icon-container"><STThumbnail v-bind="visual" size="medium" filled /></span>{{ name }}
</template>

<script lang="ts" setup>
import type { PaymentMethod, PaymentType } from '@stamhoofd/structures';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { computed } from 'vue';
import { getPaymentMethodThumbnail } from '../paymentIcons.ts';

/** The value of a row about a payment in an STDefinitionList: the logo or icon of the method, and its name. */
const props = defineProps<{
    name: string;
    method: PaymentMethod;
    type: PaymentType;
}>();

const visual = computed(() => getPaymentMethodThumbnail(props));
</script>

<style lang="scss" scoped>
.icon-container {
    display: inline-flex;
    // Centered on the first line of the name, without making it higher
    margin: -4px 8px -4px 0;
    vertical-align: middle;
}
</style>
