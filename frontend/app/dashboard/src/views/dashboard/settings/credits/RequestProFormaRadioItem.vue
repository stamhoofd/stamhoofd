<template>
    <STGridItem v-if="grid" selectable element-name="label" class="right-stack left-center" data-testid="request-pro-forma">
        <template #left>
            <Radio v-model="model" name="choose-payment-mandate" :value="true" />
        </template>
        <STListItemTitle :title="title" />
        <STSecondaryText :label="description" />
        <template #right>
            <STThumbnail size="large" icon="purchase-order" variant="gray" />
        </template>
        <template v-if="needsCredits && model" #footer>
            <BuyCreditsFirstMessage :credits="needsCredits" :loading="loading" @buy-credits="emit('buyCredits')" />
        </template>
    </STGridItem>
    <STRadioListItem v-else v-model="model" :left-align="needsCredits && model ? 'top' : 'center'" name="choose-payment-method" :value="true" :title="title" :description="description" data-testid="request-pro-forma">
        <template #right>
            <STIcon name="purchase-order" size="medium" />
        </template>
        <template v-if="needsCredits" #default>
            <BuyCreditsFirstMessage :credits="needsCredits" :loading="loading" @buy-credits="emit('buyCredits')" />
        </template>
    </STRadioListItem>
</template>

<script lang="ts" setup>
import Radio from '@stamhoofd/components/inputs/Radio.vue';
import STGridItem from '@stamhoofd/components/layout/STGridItem.vue';
import STRadioListItem from '@stamhoofd/ui/inputs/STRadioListItem.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { computed } from 'vue';
import BuyCreditsFirstMessage from './BuyCreditsFirstMessage.vue';

/** An option next to the payment methods, although it doesn't start a payment */
const model = defineModel<boolean | undefined>({ required: true });

const props = withDefaults(defineProps<{
    /** Between the saved cards and bank accounts instead of the payment methods */
    grid?: boolean;
    /** Packages are paid with credits, which can be bought with a purchase order: how many to buy */
    needsCredits?: number | null;
    /** Whether the purchase of credits is starting */
    loading?: boolean;
}>(), {
    grid: false,
    needsCredits: null,
    loading: false,
});

const emit = defineEmits<{ buyCredits: [] }>();

const title = $t('Via bestelbon of pro forma aanvragen');
const description = computed(() => props.needsCredits
    ? $t('Je koopt eerst credits aan met je bestelbon. Daarmee betaal je daarna dit pakket.')
    : $t('Je krijgt een pro forma en betaalt nog niets. Daarmee vraag je een bestelbon aan of betaal je later.'));
</script>
