<template>
    <STMenu :title="title">
        <STMenuItem
            v-for="option of options"
            :key="option.label"
            :label="option.label"
            check="checkmark"
            :checked="filter.isInverted === option.inverted"
            @click="choose(option.inverted)"
        />
    </STMenu>
</template>

<script lang="ts" setup>
import { useDismiss } from '@stamhoofd/browser-navigation';
import STMenu from '@stamhoofd/ui/overlays/STMenu.vue';
import STMenuItem from '@stamhoofd/ui/overlays/STMenuItem.vue';
import { Formatter } from '@stamhoofd/utility';
import { reactive } from 'vue';
import type { GroupUIFilter } from './GroupUIFilter';

/**
 * The operator of a relation pill in the compact filter sheet: “Heeft” or “Heeft geen”. A choice applies right away.
 */
const props = defineProps<{
    /** A relation that is part of the filter of a table. */
    filter: GroupUIFilter;
}>();

// The same proxy as in the filter of the table, so the table and its pill follow the choice
const filter = reactive<object>(props.filter) as GroupUIFilter;
const title = Formatter.capitalizeFirstLetter(filter.builder.name);
const dismiss = useDismiss();

const options = [
    { label: $t('%bN'), inverted: false },
    { label: $t('%bO'), inverted: true },
];

async function choose(inverted: boolean) {
    filter.isInverted = inverted;
    await dismiss({ force: true });
}
</script>
