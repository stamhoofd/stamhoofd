<template>
    <STFilterPillBar v-if="enabledPills.length || requiredPills.length || optional || customized" readonly data-testid="property-filter-pills">
        <template v-if="enabledPills.length">
            <STListItemDetail :label="enabledLabel" />
            <UIFilterPill v-for="(pill, index) in enabledPills" :key="'enabled-' + index" :pill="pill" size="small" readonly />
        </template>
        <template v-if="requiredPills.length">
            <STListItemDetail :label="enabledPills.length ? requiredAfterEnabledLabel : requiredLabel" />
            <UIFilterPill v-for="(pill, index) in requiredPills" :key="'required-' + index" :pill="pill" size="small" readonly />
        </template>
        <STTag v-if="optional" icon="help" :label="optionalLabel" />
        <STTag v-if="customized" icon="edit" variant="primary" :label="customizedLabel" />
    </STFilterPillBar>
</template>

<script setup lang="ts">
import type { PropertyFilter } from '@stamhoofd/structures';
import { isEmptyFilter } from '@stamhoofd/structures';
import STFilterPillBar from '@stamhoofd/ui/inputs/STFilterPillBar.vue';
import STListItemDetail from '@stamhoofd/ui/typography/STListItemDetail.vue';
import STTag from '@stamhoofd/ui/typography/STTag.vue';
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { computed } from 'vue';
import type { UIFilterBuilder } from '../UIFilter';
import { getUIFilterPills } from '../UIFilterPillData';
import UIFilterPill from './UIFilterPill.vue';

/**
 * When a question or questionnaire is asked and when it is required, as read-only pills in a list.
 * Shows nothing when it is always asked and always required.
 */
const props = withDefaults(defineProps<{
    filter: PropertyFilter;
    builder: UIFilterBuilder;
    /** Shows the label “Aangepast vanaf standaardinstelling”. */
    customized?: boolean;
}>(), {
    customized: false,
});

const $t = useTranslate();
const enabledLabel = $t('Gevraagd als');
const requiredLabel = $t('Verplicht als');
const requiredAfterEnabledLabel = $t('· verplicht als');
const optionalLabel = $t('%14p');
const customizedLabel = $t('%1It');

const enabledPills = computed(() => {
    const enabledWhen = props.filter.enabledWhen;
    return enabledWhen === null || isEmptyFilter(enabledWhen) ? [] : getUIFilterPills(enabledWhen, props.builder);
});

const requiredPills = computed(() => {
    const requiredWhen = props.filter.requiredWhen;
    return requiredWhen === null || isEmptyFilter(requiredWhen) ? [] : getUIFilterPills(requiredWhen, props.builder);
});

const optional = computed(() => props.filter.requiredWhen === null);
</script>
