<template>
    <SaveView :title="title" :disabled="false" @save="() => {}">
        <h1>{{ title }}</h1>
        <p>{{ description }}</p>

        <STInputBox :title="label">
            <DataRetentionMonthsInput v-model="months" />
        </STInputBox>
        <p v-if="warning && (warningBelowMonths === null || (months !== null && months < warningBelowMonths))" class="warning-box">
            {{ warning }}
        </p>
        <p v-if="note" class="style-description-small">
            {{ note }}
        </p>
    </SaveView>
</template>

<script lang="ts" setup>
import { ref } from 'vue';

import STInputBox from '#inputs/STInputBox.vue';
import SaveView from '#navigation/SaveView.vue';
import DataRetentionMonthsInput from '../DataRetentionMonthsInput.vue';

const props = withDefaults(defineProps<{
    title: string;
    description: string;
    label: string;
    initialMonths: number;
    warning?: string | null;
    note?: string | null;
    warningBelowMonths?: number | null;
}>(), {
    warningBelowMonths: null,
    warning: null,
    note: null,
});

const months = ref<number | null>(props.initialMonths);
</script>
