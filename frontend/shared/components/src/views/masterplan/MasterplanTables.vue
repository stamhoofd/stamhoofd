<template>
    <path v-for="(table, index) of tables" :key="index" :d="table" :fill="getThemeColor(tableColor, dark)" class="masterplan-table" />
</template>

<script lang="ts" setup>
import type { SeatingMasterplanZone, SeatingPlanSection } from '@stamhoofd/structures';
import { computed } from 'vue';

import { getTablePaths } from './geometry.ts';
import { getThemeColor, tableColor, useDarkMode } from './themeColor.ts';

// The tables of a zone, around the middle of its front row. Below the seats.
const props = defineProps<{
    section: SeatingPlanSection;
    zone: SeatingMasterplanZone;
}>();

const dark = useDarkMode();
const tables = computed(() => getTablePaths(props.section, props.zone));
</script>
