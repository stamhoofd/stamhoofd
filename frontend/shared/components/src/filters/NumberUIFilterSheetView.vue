<template>
    <STMenu :title="title" :submit-label="$t('%bt')" @submit="apply">
        <template #prefix>
            <STMenuField v-if="time" v-model="timeText" :label="title" :placeholder="$t('Bv. 9:30')" inputmode="text" :invalid="invalid" />
            <!-- Without autoFix, text that is not a number stays in the field when it loses focus, e.g. by clicking Toepassen -->
            <STMenuField v-else @input="invalid = false">
                <STPriceInput v-if="currency" ref="numberField" v-model="value" :label="title" :placeholder="$t('%1JL')" currency="€" :required="false" :auto-fix="false" :invalid="invalid" ignore-arrow-keys />
                <STNumberInput v-else ref="numberField" v-model="value" :label="title" :placeholder="$t('%bV')" :fraction-digits="filter.builder.floatingPoint ? 2 : 0" :required="false" :auto-fix="false" :invalid="invalid" ignore-arrow-keys />
            </STMenuField>
        </template>
        <STMenuItem v-for="option of modes" :key="option.mode" :label="option.label" check="checkmark" :checked="mode === option.mode" @click="mode = option.mode" />
    </STMenu>
</template>

<script lang="ts" setup>
import { useDismiss } from '@stamhoofd/browser-navigation';
import STNumberInput from '@stamhoofd/ui/inputs/STNumberInput.vue';
import STPriceInput from '@stamhoofd/ui/inputs/STPriceInput.vue';
import STMenu from '@stamhoofd/ui/overlays/STMenu.vue';
import STMenuField from '@stamhoofd/ui/overlays/STMenuField.vue';
import STMenuItem from '@stamhoofd/ui/overlays/STMenuItem.vue';
import { Formatter } from '@stamhoofd/utility';
import { nextTick, ref, useTemplateRef, watch } from 'vue';
import { parseTimeMinutes } from '../inputs/parseTimeMinutes';
import { NumberFilterFormat } from './NumberFilterFormat';
import { NumberUIFilter } from './NumberUIFilter';
import type { SimpleNumberUIFilter } from './SimpleNumberUIFilter';
import type { UIFilterSheetHandlers } from './UIFilter';
import { UINumberFilterMode } from './UINumberFilterMode';

const props = defineProps<{
    /** A filter with an operator, or a filter on one value without operators. */
    filter: NumberUIFilter | SimpleNumberUIFilter;
} & UIFilterSheetHandlers>();

const dismiss = useDismiss();
const title = Formatter.capitalizeFirstLetter(props.filter.builder.name);
const currency = props.filter.builder.type === NumberFilterFormat.Currency;
const time = props.filter.builder.type === NumberFilterFormat.TimeMinutes;
const numberField = useTemplateRef<{ valid: boolean }>('numberField');

// A new filter starts empty instead of with the 0 of its builder. Only a filter that is already in the table has a deleteHandler.
const value = ref<number | null>(props.deleteHandler ? props.filter.value : null);
const timeText = ref(props.deleteHandler && time ? Formatter.minutesPadded(props.filter.value) : '');
const invalid = ref(false);
watch(timeText, () => {
    invalid.value = false;
});

const mode = ref(props.filter instanceof NumberUIFilter ? props.filter.mode : null);
const modes = props.filter instanceof NumberUIFilter
    ? [
            { mode: UINumberFilterMode.Equals, label: $t('Gelijk aan') },
            { mode: UINumberFilterMode.NotEquals, label: $t('Niet gelijk aan') },
            { mode: UINumberFilterMode.GreaterThan, label: $t('Groter dan') },
            { mode: UINumberFilterMode.GreaterThanOrEqual, label: $t('Groter dan of gelijk aan') },
            { mode: UINumberFilterMode.LessThan, label: $t('Kleiner dan') },
            { mode: UINumberFilterMode.LessThanOrEqual, label: $t('Kleiner dan of gelijk aan') },
        ]
    : [];

/** The typed value, 'empty' for an empty field, or null when the text is not a number or a time. */
function readValue(): number | 'empty' | null {
    if (time) {
        const trimmed = timeText.value.trim();
        return trimmed === '' ? 'empty' : parseTimeMinutes(trimmed);
    }
    // Without autoFix the model keeps the last number while the text is not a number
    if (numberField.value?.valid === false) {
        return null;
    }
    return value.value ?? 'empty';
}

async function apply() {
    const typed = readValue();
    if (typed === 'empty' && props.deleteHandler) {
        // Clearing the field of a filter in the table removes it, like an empty text filter
        props.deleteHandler();
        await close();
        return;
    }
    if (typed === null || typed === 'empty') {
        invalid.value = true;
        return;
    }

    const edited = props.filter.clone() as NumberUIFilter | SimpleNumberUIFilter;
    edited.value = typed;
    if (edited instanceof NumberUIFilter && mode.value !== null) {
        edited.mode = mode.value;
    }
    props.saveHandler(edited);
    await close();
}

async function close() {
    await nextTick();
    if (props.appliedHandler) {
        await props.appliedHandler();
        return;
    }
    await dismiss({ force: true });
}
</script>
