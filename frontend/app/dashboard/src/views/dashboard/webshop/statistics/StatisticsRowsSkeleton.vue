<template>
    <STTitle :level="2" aria-hidden="true">
        <STSkeleton class="title" />
    </STTitle>
    <STList aria-hidden="true">
        <STListItem v-for="width of [150, 110, 180]" :key="width" left-align="top" right-align="top">
            <template #left>
                <STSkeleton class="thumbnail" />
            </template>
            <STSkeleton :style="{ '--st-skeleton-width': `${width}px` }" />
            <STSkeleton class="description" />
            <template #right>
                <STSkeleton />
            </template>
        </STListItem>
    </STList>
</template>

<script lang="ts" setup>
import STSkeleton from '@stamhoofd/ui/feedback/STSkeleton.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';

/** Takes the place of the first list of the statistics while they load. */
</script>

<style lang="scss" scoped>
.title {
    --st-skeleton-width: 130px;
}

.thumbnail {
    --st-skeleton-width: 36px;
    --st-skeleton-height: 36px;

    border-radius: 7px;
}

.description {
    --st-skeleton-width: 90px;
    --st-skeleton-height: 12px;

    display: block;
    margin-top: 6px;
}
</style>
