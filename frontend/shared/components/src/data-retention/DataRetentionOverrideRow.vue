<template>
    <STListItem :selectable="!showsBothTerms" :element-name="showsBothTerms ? 'div' : 'label'" :data-testid="'data-retention-row-' + termKey">
        <template #left>
            <Checkbox :model-value="months !== null" :data-testid="'data-retention-override-' + termKey" @update:model-value="setEnabled" />
        </template>
        <h3 class="style-title-list">
            {{ name }}
        </h3>
        <p class="style-description-small">
            {{ months === null ? (baseLabel ?? $t('Zoals anonimiseren ({term}).', { term: formatDataRetentionMonths(parentTerm) })) : (overrideLabel ?? $t('Sneller wissen.')) }}{{ keeps ? ' ' + keeps : '' }}
        </p>
        <div v-if="showsBothTerms" class="split-inputs data-retention-override-terms">
            <STInputBox :title="$t('Na de laatste inschrijving')">
                <DataRetentionMonthsInput v-model="months" />
            </STInputBox>
            <STInputBox :title="$t('Na laatst nagekeken')" :data-testid="'data-retention-reviewed-' + termKey">
                <DataRetentionMonthsInput v-model="reviewedMonths" :required="false" :placeholder="$t('Optioneel')" />
            </STInputBox>
        </div>
        <STErrorsInput :error-fields="getDataRetentionErrorField(termKey)" :error-box="errorBox" />
        <template v-if="months !== null && !showsBothTerms" #right>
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
import STInputBox from '#inputs/STInputBox.vue';
import STListItem from '#layout/STListItem.vue';
import DataRetentionMonthsInput from './DataRetentionMonthsInput.vue';
import { getDataRetentionErrorField } from './useDataRetention';

const props = withDefaults(defineProps<{
    termKey: string;
    name: string;
    /** The term that applies without an own term */
    parentTerm: number | null;
    keeps?: string | null;
    /** Shown without an own term, instead of following the term of anonymizing */
    baseLabel?: string | null;
    /** Shown with an own term, instead of erasing sooner */
    overrideLabel?: string | null;
    errorBox?: ErrorBox | null;
    /**
     * Whether the data has a date when it was last checked, so it can also have a term after last checked (reviewedMonths).
     */
    allowsReviewed?: boolean;
}>(), {
    keeps: null,
    baseLabel: null,
    overrideLabel: null,
    errorBox: null,
    allowsReviewed: false,
});

/**
 * Null: no own term, so the data follows the term of its parent.
 */
const months = defineModel<number | null>({ required: true });

/**
 * Null: no term after last checked. Only used with allowsReviewed.
 */
const reviewedMonths = defineModel<number | null>('reviewedMonths', { default: null });

const showsBothTerms = computed(() => props.allowsReviewed && months.value !== null);

// The term after last checked only exists next to an own term
function setEnabled(enabled: boolean) {
    months.value = enabled ? startMonths.value : null;
    if (!enabled && reviewedMonths.value !== null) {
        reviewedMonths.value = null;
    }
}

// Turning it on starts below the term of the parent: 2 years, or the parent term when that is shorter
const startMonths = computed(() => Math.min(24, props.parentTerm ?? 24));
</script>

<style lang="scss" scoped>
.data-retention-override-terms {
    margin-top: 10px;
}
</style>
