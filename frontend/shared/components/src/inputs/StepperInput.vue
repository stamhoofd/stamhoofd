<template>
    <STStepperInput v-model="model" :min="min" :max="max" :disabled="disabled" :decrease-label="$t('Verlagen')" :increase-label="$t('Verhogen')" @limit="showLimit" />
</template>

<script setup lang="ts">
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import STStepperInput from '@stamhoofd/ui/inputs/STStepperInput.vue';

// Adds the translated button names and the toast at a limit to STStepperInput
const model = defineModel<number>({ default: 1 });
withDefaults(defineProps<{
    min?: number | null;
    max?: number | null;
    disabled?: boolean;
}>(), {
    min: 0,
    max: null,
    disabled: false,
});

function showLimit(limit: 'min' | 'max') {
    Toast.warning(limit === 'max' ? $t('%zD') : $t('%zE')).show();
}
</script>
