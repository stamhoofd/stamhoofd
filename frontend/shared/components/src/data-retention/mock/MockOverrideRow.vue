<template>
    <STListItem :selectable="true" element-name="label">
        <template #left>
            <Checkbox :model-value="months !== null" @update:model-value="months = $event ? startMonths : null" />
        </template>
        <h3 class="style-title-list">
            {{ name }}
        </h3>
        <p class="style-description-small">
            {{ months === null ? baseLabel + '.' : overrideLabel + '.' }}{{ keeps ? ' ' + keeps : '' }}
        </p>
        <template v-if="months !== null" #right>
            <DataRetentionMonthsInput v-model="months" />
        </template>
    </STListItem>
</template>

<script lang="ts" setup>
import Checkbox from '#inputs/Checkbox.vue';
import STListItem from '#layout/STListItem.vue';
import DataRetentionMonthsInput from '../DataRetentionMonthsInput.vue';

withDefaults(defineProps<{
    name: string;
    baseLabel: string;
    overrideLabel?: string;
    keeps?: string | null;
    startMonths?: number;
}>(), {
    overrideLabel: 'Sneller wissen',
    keeps: null,
    startMonths: 24,
});

const months = defineModel<number | null>({ required: true });
</script>
