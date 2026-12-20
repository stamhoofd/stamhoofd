<template>
    <STMenu :title="title" :submit-label="$t('%bt')" @submit="apply">
        <template v-if="!empty" #prefix>
            <STMenuField>
                <DateSelection v-model="value" :label="title" :placeholder="$t('%bM')" :required="false" :invalid="invalid" calendar="click" keep-focus />
            </STMenuField>
        </template>
        <STMenuItem v-for="option of options" :key="option.key" :label="option.label" check="checkmark" :checked="mode === option.mode && empty === option.empty" @click="choose(option)" />
    </STMenu>
</template>

<script lang="ts" setup>
import { useDismiss } from '@stamhoofd/browser-navigation';
import STMenu from '@stamhoofd/ui/overlays/STMenu.vue';
import STMenuField from '@stamhoofd/ui/overlays/STMenuField.vue';
import STMenuItem from '@stamhoofd/ui/overlays/STMenuItem.vue';
import { Formatter } from '@stamhoofd/utility';
import { nextTick, ref, watch } from 'vue';
import DateSelection from '../inputs/DateSelection.vue';
import type { DateUIFilter } from './DateUIFilter';
import { UIDateFilterMode } from './DateUIFilterTypes';
import type { UIFilterSheetHandlers } from './UIFilter';

const props = defineProps<{
    filter: DateUIFilter;
} & UIFilterSheetHandlers>();

const dismiss = useDismiss();
const title = Formatter.capitalizeFirstLetter(props.filter.builder.name);

// A new filter starts empty instead of with today. Only a filter that is already in the table has a deleteHandler.
const value = ref<Date | null>(props.deleteHandler ? props.filter.value : null);
const invalid = ref(false);
watch(value, () => {
    invalid.value = false;
});

const mode = ref(props.filter.mode);
// A nullable builder also filters on an empty date: “Gelijk aan” or “Niet gelijk aan” without a date
const empty = ref(props.filter.builder.nullable && !!props.deleteHandler && props.filter.value === null);

type Option = { key: string; mode: UIDateFilterMode; empty: boolean; label: string };
const options: Option[] = [
    { key: 'equals', mode: UIDateFilterMode.Equals, empty: false, label: $t('Gelijk aan') },
    { key: 'not-equals', mode: UIDateFilterMode.NotEquals, empty: false, label: $t('Niet gelijk aan') },
    { key: 'greater-than', mode: UIDateFilterMode.GreaterThan, empty: false, label: $t('Later dan') },
    { key: 'less-than', mode: UIDateFilterMode.LessThan, empty: false, label: $t('Vroeger dan') },
    ...(props.filter.builder.nullable
        ? [
                { key: 'empty', mode: UIDateFilterMode.Equals, empty: true, label: $t('%bj') },
                { key: 'not-empty', mode: UIDateFilterMode.NotEquals, empty: true, label: $t('%bk') },
            ]
        : []),
];

function choose(option: Option) {
    mode.value = option.mode;
    empty.value = option.empty;
}

async function apply() {
    if (value.value === null && !empty.value) {
        // An empty field removes a filter that is in the table, like the number and text filters
        if (!props.deleteHandler) {
            invalid.value = true;
            return;
        }
        props.deleteHandler();
        await close();
        return;
    }

    const edited = props.filter.clone() as DateUIFilter;
    edited.mode = mode.value;
    edited.value = empty.value ? null : value.value;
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
