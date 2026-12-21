<template>
    <div v-if="filter" class="list-filter-pills">
        <UIFilterPills :filter="filter" @add="emit('add', $event)" />
    </div>
</template>

<script setup lang="ts">
import type { GroupUIFilter } from '../GroupUIFilter';
import UIFilterPills from './UIFilterPills.vue';

defineProps<{
    /** `pillsFilter` of useListFilter: shows nothing when it is null. */
    filter: GroupUIFilter | null;
}>();

const emit = defineEmits<{
    /** + was clicked: call `editFilter` of useListFilter with this event. */
    add: [event: MouseEvent];
}>();
</script>

<style lang="scss" scoped>
// The pills sit below the search bar of a table or list
.list-filter-pills {
    padding-top: 12px;
}
</style>
