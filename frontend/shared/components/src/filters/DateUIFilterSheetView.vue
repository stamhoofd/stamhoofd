<template>
    <STMenu :title="title" :submit-label="$t('%bt')" @submit="apply">
        <template #prefix>
            <STMenuField>
                <DateSelection v-model="value" :label="title" :placeholder="$t('%bM')" :required="false" :invalid="invalid" calendar="click" keep-focus />
            </STMenuField>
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
const modes = [
    { mode: UIDateFilterMode.Equals, label: $t('Gelijk aan') },
    { mode: UIDateFilterMode.NotEquals, label: $t('Niet gelijk aan') },
    { mode: UIDateFilterMode.GreaterThan, label: $t('Later dan') },
    { mode: UIDateFilterMode.LessThan, label: $t('Vroeger dan') },
];

async function apply() {
    if (value.value === null) {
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
    edited.value = value.value;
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
