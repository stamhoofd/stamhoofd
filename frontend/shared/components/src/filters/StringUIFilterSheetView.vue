<template>
    <STMenu :title="title" :submit-label="$t('%bt')" @submit="apply">
        <template v-if="!ignoresValue" #prefix>
            <STMenuField v-model="value" :label="title" :placeholder="$t('%bl')" :invalid="invalid" />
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
import { computed, nextTick, ref, watch } from 'vue';
import { StringFilterMode, stringFilterModeIgnoresValue } from './StringFilterMode';
import type { StringUIFilter } from './StringUIFilter';
import type { UIFilterSheetHandlers } from './UIFilter';

const props = defineProps<{
    filter: StringUIFilter;
} & UIFilterSheetHandlers>();

const dismiss = useDismiss();
const title = Formatter.capitalizeFirstLetter(props.filter.builder.name);

const value = ref(props.filter.value);
const invalid = ref(false);
watch(value, () => {
    invalid.value = false;
});
const mode = ref(props.filter.mode);
const modes = [
    { mode: StringFilterMode.Contains, label: $t('Bevat') },
    { mode: StringFilterMode.NotContains, label: $t('Bevat niet') },
    { mode: StringFilterMode.Equals, label: $t('Is gelijk aan') },
    { mode: StringFilterMode.NotEquals, label: $t('Is niet gelijk aan') },
    { mode: StringFilterMode.Empty, label: $t('%bj') },
    { mode: StringFilterMode.NotEmpty, label: $t('%bk') },
];

const ignoresValue = computed(() => stringFilterModeIgnoresValue(mode.value));

async function apply() {
    // An empty field removes a filter that is in the table, like the number filters. Only such a filter has a deleteHandler.
    if (!ignoresValue.value && value.value.trim() === '') {
        if (!props.deleteHandler) {
            invalid.value = true;
            return;
        }
        props.deleteHandler();
        await close();
        return;
    }

    const edited = props.filter.clone() as StringUIFilter;
    edited.mode = mode.value;
    edited.value = ignoresValue.value ? '' : value.value;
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
