<template>
    <STMessageBox size="small" data-testid="purchase-order-needs-credits">
        {{ $t('Koop credits aan voor minstens {price}. Je krijgt een e-mail zodra je betaling binnen is. Daarna kan je dit pakket activeren.', { price: formatPrice(credits) }) }}
        <template #button>
            <STButton variant="outline" size="small" :loading="loading" data-testid="buy-credits-first" @click="emit('buyCredits')">
                {{ $t('Credits aankopen') }}
            </STButton>
        </template>
    </STMessageBox>
</template>

<script lang="ts" setup>
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';

defineProps<{ credits: number; loading: boolean }>();
const emit = defineEmits<{ buyCredits: [] }>();
</script>
