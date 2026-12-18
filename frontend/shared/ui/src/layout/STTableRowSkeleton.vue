<template>
    <STTableRow aria-hidden="true">
        <div class="st-table-row-skeleton">
            <span class="style-placeholder-skeleton heading" />
            <span class="style-placeholder-skeleton value" />
            <span v-for="line in details" :key="line" class="style-placeholder-skeleton detail" />
        </div>
    </STTableRow>
</template>

<script setup lang="ts">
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
        width: min(80%, 180px);
    }

    .value {
        width: 100%;
    }

    .detail {
        grid-column: 1 / -1;
        width: min(90%, 360px);
        height: 12px;

        &:last-child {
            width: min(65%, 240px);
        }
    }

    @media (prefers-reduced-motion: reduce) {
        .style-placeholder-skeleton {
            animation: none;
            background-image: none;
        }
    }
}
</style>
