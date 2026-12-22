<template>
    <STList data-testid="property-filter-input">
        <STCheckboxListItem v-if="defaultConfiguration" v-model="deviating" :title="$t('%aFa')">
            <template v-if="showsDefault" #footer>
                <PropertyFilterPills :filter="defaultConfiguration" :builder="builder" />
            </template>
        </STCheckboxListItem>

        <STCheckboxListItem v-if="groupBuilder && (hasFilters || shown.onlySome)" v-model="onlySome" :title="texts.onlySomeTitle" :description="texts.onlySomeDescription" :disabled="locked">
            <STErrorsInput v-if="!locked" error-fields="enabledWhen" :error-box="errorBox">
                <UIFilterConditionList v-model="enabledConditions" :builder="groupBuilder" :label="texts.onlySomeTitle" />
            </STErrorsInput>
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
                <STErrorsInput error-fields="requiredWhen" :error-box="errorBox">
                    <UIFilterConditionList v-model="optionalConditions" :builder="groupBuilder" :label="texts.optionalForSome" />
                </STErrorsInput>
            </template>
        </STCheckboxListItemDropdown>
    </STList>
</template>

<script lang="ts" setup generic="T extends PropertyFilter | null">
import { SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { isEqualFilter, PropertyFilter } from '@stamhoofd/structures';
import STCheckboxListItem from '@stamhoofd/ui/inputs/STCheckboxListItem.vue';
import STCheckboxListItemDropdown from '@stamhoofd/ui/inputs/STCheckboxListItemDropdown.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import type { Ref } from 'vue';
import { computed, shallowReactive, shallowRef, watch } from 'vue';
import { ErrorBox } from '../errors/ErrorBox';
import STErrorsInput from '../errors/STErrorsInput.vue';
import { useValidation } from '../errors/useValidation';
import type { Validator } from '../errors/Validator';
import PropertyFilterPills from './components/PropertyFilterPills.vue';
import UIFilterConditionList from './components/UIFilterConditionList.vue';
import { GroupUIFilterBuilder } from './GroupUIFilter';
import { buildPropertyFilter, hasConditions, OptionalFor, readPropertyFilter } from './PropertyFilterChoices';
import type { PropertyFilterTexts } from './PropertyFilterTexts';
import { getPropertyFilterTexts } from './PropertyFilterTexts';
import type { UIFilterBuilder } from './UIFilter';

/**
 * When a question or questionnaire is asked: the checkboxes “Enkel voor sommige leden” and “Optioneel”, with their
 * conditions as pills.
 */
// Generic: only becomes null when there is a defaultConfiguration
const model = defineModel<T>({ required: true }) as Ref<PropertyFilter | null>;
const props = withDefaults(defineProps<{
    builder: UIFilterBuilder;
    /** Shows “Optioneel”. Without it, requiredWhen stays as it is. */
    allowOptional?: boolean;
    /**
     * The standard setting that applies while the model is null. Shows “Afwijken van de standaardinstelling” with the
     * standard as read-only pills until it is checked; the other checkboxes only work while it is on.
     */
    defaultConfiguration?: PropertyFilter | null;
    texts?: PropertyFilterTexts;
    /** Refuses to save a checked “Enkel voor sommige leden” or “Optioneel – Voor sommige leden” without conditions. Read once, when the input is created. */
    validator?: Validator | null;
}>(), {
    allowOptional: true,
    defaultConfiguration: null,
    validator: null,
    texts: () => getPropertyFilterTexts('questionnaire', 'members'),
});

const groupBuilder = computed(() => props.builder instanceof GroupUIFilterBuilder ? props.builder : null);
const hasFilters = computed(() => !!groupBuilder.value && groupBuilder.value.builders.length > 0);

// A new deviation starts from the standard setting, so turning it on changes nothing yet
const initial = model.value ?? props.defaultConfiguration?.clone() ?? PropertyFilter.createDefault();
// Kept while a checkbox is off, so the conditions come back when it is turned on again or “Voor sommige leden” is chosen again
const choices = shallowReactive(readPropertyFilter(initial));

const locked = computed(() => !!props.defaultConfiguration && model.value === null);

// A deviation that starts as a copy of the standard shows the standard in its own conditions, so the read-only pills would repeat it.
// A stored deviation with other conditions keeps the pills: the standard still applies on top of it.
const startsFromDefault = model.value === null || (!!props.defaultConfiguration && isEqualFilter(model.value.enabledWhen, props.defaultConfiguration.enabledWhen) && isEqualFilter(model.value.requiredWhen, props.defaultConfiguration.requiredWhen));
const showsDefault = computed(() => model.value === null || !startsFromDefault);
const shown = computed(() => locked.value && props.defaultConfiguration ? readPropertyFilter(props.defaultConfiguration) : choices);

function save() {
    const filter = buildPropertyFilter(choices);
    // Without “Optioneel” the view keeps requiredWhen as it is, also when allowOptional changed while editing
    if (!props.allowOptional) {
        filter.requiredWhen = model.value ? model.value.requiredWhen : initial.requiredWhen;
    }
    model.value = filter;
}

const errorBox = shallowRef<ErrorBox | null>(null);

// Without conditions, a checked box would be saved as unchecked
function validate() {
    const errors = new SimpleErrors();
    if (!locked.value) {
        const message = 'Add at least one condition or uncheck this';
        const human = $t('%aFR');
        if (choices.onlySome && !hasConditions(choices.enabledConditions)) {
            errors.addError(new SimpleError({ code: 'missing_conditions', field: 'enabledWhen', message, human }));
        }
        if (props.allowOptional && choices.optionalFor === OptionalFor.Some && !hasConditions(choices.optionalConditions)) {
            errors.addError(new SimpleError({ code: 'missing_conditions', field: 'requiredWhen', message, human }));
        }
    }
    errorBox.value = errors.errors.length > 0 ? new ErrorBox(errors) : null;
    return errors.errors.length === 0;
}

if (props.validator) {
    useValidation(props.validator, validate);
}

watch(() => [choices.onlySome, choices.enabledConditions, choices.optionalFor, choices.optionalConditions], () => {
    if (!locked.value) {
        save();
    }
    // An error disappears as soon as it is fixed
    if (errorBox.value) {
        validate();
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
