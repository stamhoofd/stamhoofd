<template>
    <STFilterPillBar v-if="!isAlwaysAskedAndRequired(filter) || customized" readonly data-testid="property-filter-pills">
        <STFilterPillBarSection v-if="enabledPills.length">
            <STSecondaryText :label="enabledLabel" />
            <UIFilterPill v-for="(pill, index) in enabledPills" :key="index" :pill="pill" size="small" readonly />
        </STFilterPillBarSection>
        <STFilterPillBarSection v-if="optionalPills.length">
            <STSecondaryText :label="optionalForSomeLabel" />
            <UIFilterPill v-for="(pill, index) in optionalPills" :key="index" :pill="pill" size="small" readonly />
        </STFilterPillBarSection>
        <STFilterPillBarSection v-if="optionalForEveryone || customized">
            <STTag v-if="optionalForEveryone" icon="help" :label="optionalLabel" />
            <STTag v-if="customized" icon="edit" :label="customizedLabel" />
        </STFilterPillBarSection>
    </STFilterPillBar>
</template>

<script setup lang="ts">
import type { PropertyFilter } from '@stamhoofd/structures';
import STFilterPillBar from '@stamhoofd/ui/inputs/STFilterPillBar.vue';
import STFilterPillBarSection from '@stamhoofd/ui/inputs/STFilterPillBarSection.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTag from '@stamhoofd/ui/typography/STTag.vue';
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { computed } from 'vue';
import { OptionalFor, readPropertyFilter } from '../PropertyFilterChoices';
import type { UIFilterBuilder } from '../UIFilter';
import { getUIFilterPills, isAlwaysAskedAndRequired } from '../UIFilterPillData';
import UIFilterPill from './UIFilterPill.vue';

/**
 * When a question or questionnaire is asked and when it is optional, as read-only pills in a list.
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
const optionalForSomeLabel = $t('Optioneel als');
const optionalLabel = $t('%14p');
const customizedLabel = $t('%1It');

// Read the same way as the editor (“Wanneer vragen we dit?”), so the list shows the conditions of being optional
const choices = computed(() => readPropertyFilter(props.filter));

const enabledPills = computed(() => {
    const conditions = choices.value.enabledConditions;
    return conditions ? getUIFilterPills(conditions, props.builder) : [];
});

const optionalPills = computed(() => {
    const conditions = choices.value.optionalConditions;
    return conditions ? getUIFilterPills(conditions, props.builder) : [];
});

const optionalForEveryone = computed(() => choices.value.optionalFor === OptionalFor.Everyone);
</script>
