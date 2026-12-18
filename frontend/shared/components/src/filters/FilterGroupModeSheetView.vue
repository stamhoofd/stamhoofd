<template>
    <STMenu :title="$t('Combineer de voorwaarden met')">
        <STMenuItem
            v-for="option of options"
            :key="option.mode"
            :label="option.label"
            check="checkmark"
            :checked="filter.mode === option.mode"
            @click="choose(option.mode)"
        />
    </STMenu>
</template>

<script lang="ts" setup>
import { useDismiss } from '@stamhoofd/browser-navigation';
import STMenu from '@stamhoofd/ui/overlays/STMenu.vue';
import STMenuItem from '@stamhoofd/ui/overlays/STMenuItem.vue';
import { reactive } from 'vue';
import type { GroupUIFilter } from './GroupUIFilter';
import { GroupUIFilterMode } from './GroupUIFilter';

/**
 * The operator of a filter group pill in the compact filter sheet: “en” or “of”. A choice applies right away.
 */
const props = withDefaults(defineProps<{
    /** A filter group (en/of) that is part of the filter of a table, or the filter of the table itself. */
    filter: GroupUIFilter;
    /** Called after a choice, to clean up the group in the filter it is part of. */
    changeHandler?: (() => void) | null;
}>(), {
    changeHandler: null,
});

// The same proxy as in the filter of the table, so the table and its pills follow the choice
const filter = reactive<object>(props.filter) as GroupUIFilter;
const dismiss = useDismiss();

const options = [
    { label: $t('%M1'), mode: GroupUIFilterMode.And },
    { label: $t('%GT'), mode: GroupUIFilterMode.Or },
];

async function choose(mode: GroupUIFilterMode) {
    filter.mode = mode;
    props.changeHandler?.();
    await dismiss({ force: true });
}
</script>
