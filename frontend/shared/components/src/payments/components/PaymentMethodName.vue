<template>
    <span class="icon-container"><STThumbnail v-if="visual.src" v-bind="visual" size="medium" /><STIcon v-else :name="visual.icon" size="medium" /></span>{{ name }}
</template>

<script lang="ts" setup>
import type { PaymentMethod, PaymentType } from '@stamhoofd/structures';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { computed } from 'vue';
import { getPaymentMethodVisual } from '../paymentIcons.ts';

/** The value of a row about a payment in an STDefinitionList: the logo or icon of the method, and its name. */
const props = defineProps<{
    name: string;
    method: PaymentMethod;
    type: PaymentType;
}>();

const visual = computed(() => getPaymentMethodVisual(props.method, props.type));
</script>

<style lang="scss" scoped>
.icon-container {
    display: inline-flex;
    // Centered on the first line of the name, without making it higher
    margin: -4px 8px -4px 0;
    vertical-align: middle;
}
</style>
