<template>
    <STTableRow class="st-table-row-skeleton" aria-hidden="true" :loading="selectable ? 'selectable' : true">
        <template v-if="thumbnail" #left>
            <STSkeleton class="thumbnail" :data-shape="thumbnail" />
        </template>
        <div class="title-line">
            <STSkeleton class="heading" />
            <STSkeleton class="value" />
        </div>
        <div v-for="line in details" :key="line" class="detail-line" data-secondary-text>
            <STSkeleton class="detail" />
        </div>
    </STTableRow>
</template>

<script setup lang="ts">
import STSkeleton from '../feedback/STSkeleton.vue';
import STTableRow from './STTableRow.vue';

withDefaults(defineProps<{
    /** Estimated number of detail lines below the heading. */
    details?: 0 | 1 | 2;
    /** Leave room for the checkbox of the loaded rows. */
    selectable?: boolean;
    /** The shape of the large STThumbnail before the text of the loaded rows: a circle for a person. */
    thumbnail?: 'square' | 'circle';
}>(), { details: 1 });
</script>

<style scoped lang="scss">
.thumbnail {
    --st-skeleton-width: 36px;
    --st-skeleton-height: 36px;
    display: block;
    border-radius: 9px;

    &[data-shape='circle'] {
        border-radius: 50%;
    }
}

// Lines as high as the text of STTableRowTitle and STSecondaryText, with the bar in the middle
.title-line, .detail-line {
    display: flex;
    align-items: center;
    height: 1lh;
}

.title-line {
    justify-content: space-between;
    gap: 12px;
    font-size: 14px;
    line-height: 20px;

    .heading {
        --st-skeleton-width: min(65%, 180px);
    }

    .value {
        --st-skeleton-width: min(25%, 64px);
    }
}

.detail-line {
    font-size: 13px;
    line-height: 1.5;

    .detail {
        --st-skeleton-width: min(90%, 360px);
        --st-skeleton-height: 12px;
    }

    &:last-child .detail {
        --st-skeleton-width: min(65%, 240px);
    }
}
</style>
