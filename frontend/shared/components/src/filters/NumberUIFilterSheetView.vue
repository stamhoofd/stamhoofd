<template>
    <STMenu :title="title" :submit-label="$t('%bt')" @submit="apply">
        <template #prefix>
            <STMenuField v-model="text" :label="title" :placeholder="numberText.placeholder" :inputmode="numberText.inputMode" :invalid="invalid" />
        </template>
        <STMenuItem v-for="option of modes" :key="option.mode" :label="option.label" check="checkmark" :checked="mode === option.mode" @click="mode = option.mode" />
    </STMenu>
</template>

<script lang="ts" setup>
import { useDismiss } from '@stamhoofd/browser-navigation';
import STMenu from '@stamhoofd/ui/overlays/STMenu.vue';
import STMenuField from '@stamhoofd/ui/overlays/STMenuField.vue';
import STMenuItem from '@stamhoofd/ui/overlays/STMenuItem.vue';
import { Formatter } from '@stamhoofd/utility';
import { nextTick, ref, watch } from 'vue';
import { NumberUIFilter } from './NumberUIFilter';
import type { SimpleNumberUIFilter } from './SimpleNumberUIFilter';
import type { UIFilterSheetHandlers } from './UIFilter';
import { UINumberFilterMode } from './UINumberFilterMode';
import { useNumberFilterText } from './useNumberFilterText';

const props = defineProps<{
    /** A filter with an operator, or a filter on one value without operators. */
    filter: NumberUIFilter | SimpleNumberUIFilter;
} & UIFilterSheetHandlers>();

const dismiss = useDismiss();
const title = Formatter.capitalizeFirstLetter(props.filter.builder.name);
const numberText = useNumberFilterText(props.filter.builder);

// A new filter starts empty instead of with the 0 of its builder. Only a filter that is already in the table has a deleteHandler.
const text = ref(props.deleteHandler ? numberText.toText(props.filter.value) : '');
const invalid = ref(false);
watch(text, () => {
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

async function apply() {
    const value = numberText.toValue(text.value);
    if (value === null) {
        // Clearing the field of a filter in the table removes it, like an empty text filter
        if (text.value.trim() === '' && props.deleteHandler) {
            props.deleteHandler();
            await close();
            return;
        }
        invalid.value = true;
        return;
    }

    const edited = props.filter.clone() as NumberUIFilter | SimpleNumberUIFilter;
    edited.value = value;
    if (edited instanceof NumberUIFilter && mode.value !== null) {
        edited.mode = mode.value;
    }
    props.saveHandler(edited);
    await close();
}

async function close() {
    await nextTick();
    await dismiss({ force: true });
}
</script>
