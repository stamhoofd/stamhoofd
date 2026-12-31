<template>
    <STFilterButton
        v-if="preferences.mode.value"
        :label="$t('%1Zb')"
        icon="sliders"
        :active="!preferences.isDefaultGrouping.value"
        :active-description="preferences.grouping.value ? $t('%aOp') : $t('Niet gegroepeerd')"
        @click="show"
    />
</template>

<script lang="ts" setup generic="T">
import type { Column } from '#tables/classes/Column';
import type { SortItemDirection } from '@stamhoofd/structures';
import STFilterButton from '@stamhoofd/ui/actions/STFilterButton.vue';
import type { TableDisplay } from './useTableDisplaySheet';
import { useTableDisplaySheet } from './useTableDisplaySheet';

const props = defineProps<TableDisplay<T>>();
const emit = defineEmits<{ sort: [column: Column<T, any>, direction: SortItemDirection] }>();

const { presentTableDisplay } = useTableDisplaySheet();

async function show(event: MouseEvent) {
    // The props of this button stay up to date while the sheet is open
    await presentTableDisplay<T>(event, props, (column, direction) => emit('sort', column, direction));
}
</script>
