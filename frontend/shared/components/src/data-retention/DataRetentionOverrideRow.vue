<template>
    <STListItem :selectable="true" element-name="label" :data-testid="'data-retention-row-' + termKey">
        <template #left>
            <Checkbox :model-value="months !== null" @update:model-value="months = $event ? startMonths : null" />
        </template>
        <h3 class="style-title-list">
            {{ name }}
        </h3>
        <p class="style-description-small">
            {{ months === null ? $t('Zoals anonimiseren ({term}).', { term: formatDataRetentionMonths(parentTerm) }) : $t('Sneller wissen.') }}{{ keeps ? ' ' + keeps : '' }}
        </p>
        <STErrorsInput :error-fields="getDataRetentionErrorField(termKey)" :error-box="errorBox" />
        <template v-if="months !== null" #right>
            <DataRetentionMonthsInput v-model="months" />
        </template>
    </STListItem>
</template>

<script lang="ts" setup>
import { formatDataRetentionMonths } from '@stamhoofd/structures';
import { computed } from 'vue';

import type { ErrorBox } from '#errors/ErrorBox.ts';
import STErrorsInput from '#errors/STErrorsInput.vue';
import Checkbox from '#inputs/Checkbox.vue';
import STListItem from '#layout/STListItem.vue';
import DataRetentionMonthsInput from './DataRetentionMonthsInput.vue';
import { getDataRetentionErrorField } from './useDataRetention';

const props = withDefaults(defineProps<{
    termKey: string;
    name: string;
    /** The term that applies without an own term */
    parentTerm: number | null;
    keeps?: string | null;
    errorBox?: ErrorBox | null;
}>(), {
    keeps: null,
    errorBox: null,
});

/**
 * Null: no own term, so the data follows the term of its parent.
 */
const months = defineModel<number | null>({ required: true });

// Turning it on starts below the term of the parent: 2 years, or the parent term when that is shorter
const startMonths = computed(() => Math.min(24, props.parentTerm ?? 24));
</script>
