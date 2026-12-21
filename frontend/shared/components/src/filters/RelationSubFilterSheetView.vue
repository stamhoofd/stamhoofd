<template>
    <STMenu :title="title" @submit="pop({ force: true })">
        <STMenuItem
            v-for="(option, index) of options"
            :key="index"
            :label="option.name"
            check="checkmark"
            :checked="isSelected(option)"
            @click="choose(option)"
        />
    </STMenu>
</template>

<script lang="ts" setup>
import { usePop } from '@stamhoofd/browser-navigation';
import STMenu from '@stamhoofd/ui/overlays/STMenu.vue';
import STMenuItem from '@stamhoofd/ui/overlays/STMenuItem.vue';
import type { RelationFetcherSubFilterOption } from './RelationFilterTypes';

/**
 * The options of the sub filter of a relation in the compact filter sheet, such as the periods of the groups.
 * A choice narrows the list of values and goes back to it.
 */
const props = defineProps<{
    title: string;
    options: RelationFetcherSubFilterOption[];
    selected: RelationFetcherSubFilterOption | null;
    chooseHandler: (option: RelationFetcherSubFilterOption) => void;
}>();

const pop = usePop();

// By filter, not by name: two periods can have the same name, such as a custom name and the shortened default name
const selectedFilter = JSON.stringify(props.selected?.filter ?? null);
function isSelected(option: RelationFetcherSubFilterOption) {
    return props.selected !== null && JSON.stringify(option.filter ?? null) === selectedFilter;
}

async function choose(option: RelationFetcherSubFilterOption) {
    props.chooseHandler(option);
    await pop({ force: true });
}
</script>
