<template>
    <STMenu :title="title" :submit-label="$t('%bt')" @submit="apply">
        <template v-if="!empty" #prefix>
            <STMenuField>
                <DateSelection v-model="value" :label="title" :placeholder="$t('%bM')" :required="false" :invalid="invalid" calendar="click" keep-focus />
            </STMenuField>
        </template>
        <!-- One operator is no choice, so the view only shows the field -->
        <template v-if="options.length > 1">
            <STMenuItem v-for="option of options" :key="option.key" :label="option.label" check="checkmark" :checked="isDateFilterOperator(option, mode, empty)" @click="choose(option)" />
        </template>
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
import type { DateFilterOperator, DateUIFilter } from './DateUIFilter';
import { getDateFilterOperators, isDateFilterOperator } from './DateUIFilter';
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
// A nullable builder also filters on an empty date: “Is leeg” or “Is niet leeg”
const empty = ref(props.filter.builder.nullable && !!props.deleteHandler && props.filter.value === null);

const options = getDateFilterOperators(props.filter.builder.nullable);

function choose(option: DateFilterOperator) {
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
