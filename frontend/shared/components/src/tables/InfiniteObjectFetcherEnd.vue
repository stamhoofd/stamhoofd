<template>
    <div ref="el" class="infinite-object-fetcher-end">
        <template v-if="!fetcher.hasMoreObjects && fetcher.objects.length === 0">
            <slot name="empty">
                <p v-if="filterCount > 0" class="info-box with-button">
                    {{ filterCount === 1 ? $t('Geen resultaten met deze filter') : $t('Geen resultaten met deze filters') }}

                    <button class="button text" type="button" @click="emit('clearFilter')">
                        {{ filterCount === 1 ? $t('Filter wissen') : $t('Filters wissen') }}
                    </button>
                </p>
                <p v-else class="info-box">
                    {{ emptyMessage }}
                </p>
            </slot>
        </template>

        <div v-if="fetcher.hasMoreObjects" class="spinner-container center">
            <Spinner />
        </div>
    </div>
</template>

<script setup lang="ts" generic="ObjectType extends {id: string}">
import { onMounted, onUnmounted, ref } from 'vue';
import Spinner from '../Spinner.vue';
import type { InfiniteObjectFetcher } from '#tables/classes/InfiniteObjectFetcher.ts';

const props = withDefaults(defineProps<{
    fetcher: InfiniteObjectFetcher<ObjectType>;
    emptyMessage?: string;
    /** `activeFilterCount` of useListFilter: above 0, the empty state says a filter is active instead of `emptyMessage`, and offers to clear the filters. */
    filterCount?: number;
}>(), {
    emptyMessage: $t('%1XB'),
    filterCount: 0,
});

const emit = defineEmits<{
    /** “Filter wissen” or “Filters wissen” was clicked. */
    clearFilter: [];
}>();

const el = ref<HTMLElement | null>(null);

// Keep track whether the ref stays in view
const observer = new IntersectionObserver((entries) => {
    props.fetcher.setReachedEnd(entries[0].isIntersecting);
}, {
    root: null,
    rootMargin: '0px',
    threshold: 0.1,
});

onMounted(() => {
    observer.observe(el.value!);
});

onUnmounted(() => {
    props.fetcher.setReachedEnd(false);
    observer.disconnect();
});
</script>

<style lang="scss">
.infinite-object-fetcher-end {
    // Reduced animation glitches
    min-height: 60px;

    &:empty {
        min-height: 0;
    }
}

.infinite-object-fetcher-end > .spinner-container {
    margin-top: 20px;
}

</style>
