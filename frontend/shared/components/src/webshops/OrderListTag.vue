<template>
    <STTag v-if="enabled && style.icon" :icon="style.icon" :variant="style.color" :label="column.getFormattedValue(order)" />
</template>

<script setup lang="ts">
import type { PrivateOrderWithTickets } from '@stamhoofd/structures';
import STTag from '@stamhoofd/ui/typography/STTag.vue';
import { computed } from 'vue';
import { useFeatureFlagComputed } from '#hooks/useFeatureFlag';
import type { Column } from '#tables/classes/Column';
import { orderStatusGroup } from './orderListMetadata';

const props = defineProps<{
    order: PrivateOrderWithTickets;
    column: Column<PrivateOrderWithTickets, any>;
}>();

const enabled = useFeatureFlagComputed('table-list-view');
const style = computed(() => {
    if (props.column.id === 'status') {
        return orderStatusGroup.getStyle(props.order.status);
    }
    if (props.column.id === 'openBalance') {
        return { icon: props.column.getValue(props.order) > 0 ? props.column.icon : undefined, color: 'warning' as const };
    }
    return { icon: props.column.icon, color: undefined };
});
</script>
