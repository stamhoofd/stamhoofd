<template>
    <STMenu :title="title" @submit="pop({ force: true })">
        <STMenuItem
            v-for="option of options"
            :key="option.name"
            :label="option.name"
            check="checkmark"
            :checked="option.name === selected?.name"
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

async function choose(option: RelationFetcherSubFilterOption) {
    props.chooseHandler(option);
    await pop({ force: true });
}
</script>
