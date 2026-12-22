<template>
    <STTableRow aria-hidden="true">
        <div class="st-table-row-skeleton">
            <STSkeleton class="heading" />
            <STSkeleton class="value" />
            <STSkeleton v-for="line in details" :key="line" class="detail" />
        </div>
    </STTableRow>
</template>

<script setup lang="ts">
import STSkeleton from '../feedback/STSkeleton.vue';
import STTableRow from './STTableRow.vue';

withDefaults(defineProps<{
    /** Estimated number of detail lines below the heading. */
    details?: 0 | 1 | 2;
}>(), { details: 1 });
</script>

<style scoped lang="scss">
.st-table-row-skeleton {
    display: grid;
    grid-template-columns: minmax(0, 1fr) min(25%, 64px);
    gap: 10px 12px;
    padding-block: 3px;
    font-size: 14px;

    .heading {
        --st-skeleton-width: min(80%, 180px);
    }

    .value {
        --st-skeleton-width: 100%;
    }

    .detail {
        --st-skeleton-width: min(90%, 360px);
        --st-skeleton-height: 12px;
        grid-column: 1 / -1;

        &:last-child {
            --st-skeleton-width: min(65%, 240px);
        }
    }
}
</style>
