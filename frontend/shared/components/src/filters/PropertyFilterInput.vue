<template>
    <STList data-testid="property-filter-input">
        <STCheckboxListItem v-if="defaultConfiguration" v-model="deviating" :title="$t('Afwijken van de standaardinstelling')">
            <template #footer>
                <PropertyFilterPills :filter="defaultConfiguration" :builder="builder" />
            </template>
        </STCheckboxListItem>

        <STCheckboxListItem v-if="groupBuilder && (hasFilters || shown.onlySome)" v-model="onlySome" :title="texts.onlySomeTitle" :description="texts.onlySomeDescription" :disabled="locked">
            <UIFilterConditionList v-if="!locked" v-model="enabledConditions" :builder="groupBuilder" :label="texts.onlySomeTitle" />
        </STCheckboxListItem>

        <STCheckboxListItemDropdown
            v-if="allowOptional"
            v-model="optional"
            v-model:choice="optionalFor"
            :title="$t('%14p')"
            :description="texts.optionalDescription"
            :dropdown-label="texts.optionalDropdownLabel"
            :options="optionalOptions"
            :disabled="locked"
        >
            <template v-if="groupBuilder && !locked && shown.optionalFor === OptionalFor.Some" #default>
                <UIFilterConditionList v-model="optionalConditions" :builder="groupBuilder" :label="texts.optionalForSome" />
            </template>
        </STCheckboxListItemDropdown>
    </STList>
</template>

<script lang="ts" setup>
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { PropertyFilter } from '@stamhoofd/structures';
import STCheckboxListItem from '@stamhoofd/ui/inputs/STCheckboxListItem.vue';
import STCheckboxListItemDropdown from '@stamhoofd/ui/inputs/STCheckboxListItemDropdown.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import { computed, shallowReactive, watch } from 'vue';
import PropertyFilterPills from './components/PropertyFilterPills.vue';
import UIFilterConditionList from './components/UIFilterConditionList.vue';
import { GroupUIFilterBuilder } from './GroupUIFilter';
import { buildPropertyFilter, OptionalFor, readPropertyFilter } from './PropertyFilterChoices';
import type { PropertyFilterTexts } from './PropertyFilterTexts';
import { getPropertyFilterTexts } from './PropertyFilterTexts';
import type { UIFilterBuilder } from './UIFilter';

/**
 * The checkboxes of “Wanneer vragen we dit?”: “Enkel voor sommige leden” and “Optioneel”, with their conditions as pills.
 * The view shows the title and `texts.intro` above it.
 */
const model = defineModel<PropertyFilter | null>({ required: true });
const props = withDefaults(defineProps<{
    builder: UIFilterBuilder;
    /** Shows “Optioneel”. Without it, requiredWhen stays as it is. */
    allowOptional?: boolean;
    /**
     * The standard setting that applies while the model is null. Shows “Afwijken van de standaardinstelling” with the
     * standard as read-only pills; the other checkboxes only work while it is on.
     */
    defaultConfiguration?: PropertyFilter | null;
    texts?: PropertyFilterTexts;
}>(), {
    allowOptional: true,
    defaultConfiguration: null,
    texts: () => getPropertyFilterTexts('questionnaire', 'members'),
});

const groupBuilder = computed(() => props.builder instanceof GroupUIFilterBuilder ? props.builder : null);
const hasFilters = computed(() => !!groupBuilder.value && groupBuilder.value.builders.length > 0);

// A new deviation starts from the standard setting, so turning it on changes nothing yet
const initial = model.value ?? props.defaultConfiguration?.clone() ?? PropertyFilter.createDefault();
// Kept while a checkbox is off, so the conditions come back when it is turned on again or “Voor sommige leden” is chosen again
const choices = shallowReactive(readPropertyFilter(initial));

const locked = computed(() => !!props.defaultConfiguration && model.value === null);
const shown = computed(() => locked.value && props.defaultConfiguration ? readPropertyFilter(props.defaultConfiguration) : choices);

function save() {
    const filter = buildPropertyFilter(choices);
    // Without “Optioneel” the view keeps requiredWhen as it is, also when allowOptional changed while editing
    if (!props.allowOptional) {
        filter.requiredWhen = model.value ? model.value.requiredWhen : initial.requiredWhen;
    }
    model.value = filter;
}

watch(() => [choices.onlySome, choices.enabledConditions, choices.optionalFor, choices.optionalConditions], () => {
    if (!locked.value) {
        save();
    }
});

const deviating = computed({
    get: () => model.value !== null,
    set: (value: boolean) => {
        if (value) {
            save();
        } else {
            model.value = null;
        }
    },
});

const onlySome = computed({
    get: () => shown.value.onlySome,
    set: (value: boolean) => {
        choices.onlySome = value;
    },
});

const enabledConditions = computed({
    get: () => choices.enabledConditions,
    set: (value: StamhoofdFilter | null) => {
        choices.enabledConditions = value;
    },
});

const optional = computed({
    get: () => shown.value.optionalFor !== OptionalFor.Nobody,
    set: (value: boolean) => {
        choices.optionalFor = value ? OptionalFor.Everyone : OptionalFor.Nobody;
    },
});

const optionalFor = computed({
    get: () => shown.value.optionalFor,
    set: (value: OptionalFor) => {
        choices.optionalFor = value;
    },
});

const optionalConditions = computed({
    get: () => choices.optionalConditions,
    set: (value: StamhoofdFilter | null) => {
        choices.optionalConditions = value;
    },
});

const optionalOptions = computed(() => [
    { value: OptionalFor.Everyone, label: props.texts.optionalForEveryone },
    ...(hasFilters.value || shown.value.optionalFor === OptionalFor.Some ? [{ value: OptionalFor.Some, label: props.texts.optionalForSome }] : []),
    { value: OptionalFor.Nobody, label: props.texts.optionalForNobody },
]);
</script>
