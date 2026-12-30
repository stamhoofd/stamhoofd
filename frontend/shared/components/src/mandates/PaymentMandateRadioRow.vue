<template>
    <STGridItem :selectable="!mandate.isBlocked" element-name="label" class="right-stack left-center">
        <template #left>
            <Radio v-model="model" name="choose-mandate" :value="mandate.id" :disabled="mandate.isBlocked" />
        </template>

        <h3 class="style-title-list">
            <span>{{ mandate.name }}</span>
            <span v-if="mandate.isBlocked" class="style-tag error">{{ $t('%O3') }}</span>
            <span v-else-if="mandate.isDefault && model === mandate.id" class="style-tag success">{{ $t('%v6') }}</span>
        </h3>
        <p v-if="mandate.description" class="style-description-small">
            {{ mandate.description }}
        </p>

        <p v-if="mandate.isBlocked" class="style-description-small">
            {{ $t('%Zqg') }}
        </p>

        <p v-if="mandate.bankName" class="style-description-small">
            {{ mandate.bankName }}
        </p>

        <template v-if="mandate.formattedExpiryDate" #middleRight>
            <p class="style-description-small expiry-date">
                {{ mandate.formattedExpiryDate }}
            </p>
        </template>

        <slot />

        <template #right>
            <STThumbnail v-tooltip="thumbnail.tooltip" v-bind="thumbnail.thumbnail" size="large" />
        </template>
    </STGridItem>
</template>

<script lang="ts" setup>
import type { PaymentMandate } from '@stamhoofd/structures/PaymentMandate.js';
import STGridItem from '../layout/STGridItem.vue';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { computed } from 'vue';
import { getPaymentMandateThumbnail } from './paymentMandateThumbnail.ts';

const props = defineProps<{
    mandate: PaymentMandate;
}>();

const thumbnail = computed(() => getPaymentMandateThumbnail(props.mandate));

const model = defineModel<string | null | undefined>({
    required: true,
});

</script>

<style scoped>
.expiry-date {
    white-space: nowrap;
}
</style>
