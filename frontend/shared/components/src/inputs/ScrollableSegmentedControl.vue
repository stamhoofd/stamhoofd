<template>
    <STTabs v-model="model" class="scrollable-segmented-control" :items="items" :labels="labels" :icons="icons">
        <template v-if="$slots.suffix" #suffix="slotProps">
            <slot name="suffix" v-bind="slotProps" />
        </template>
        <template v-if="$slots.right" #right>
            <slot name="right" />
        </template>
    </STTabs>
</template>

<script lang="ts" setup generic="T">
import STTabs from '@stamhoofd/ui/navigation/STTabs.vue';

/**
 * @deprecated Use `@stamhoofd/ui/navigation/STTabs.vue` in new views. This wrapper adds the margins that legacy views
 * rely on: STTabs has no vertical margin.
 */
defineOptions({ name: 'ScrollableSegmentedControl' });

withDefaults(
    defineProps<{ items: T[]; labels?: string[] | null; icons?: (string | null)[] | null }>(),
    { labels: null, icons: null },
);
const model = defineModel<T>({ required: true });

defineSlots<{
    suffix?: (props: { item: T; index: number }) => unknown;
    right?: () => unknown;
}>();
</script>

<style lang="scss">
.scrollable-segmented-control {
    margin-top: var(--st-hr-margin, 30px);
    margin-bottom: var(--st-hr-margin, 30px);

    .input-with-buttons + & {
        margin-top: 15px;
    }

    h1 + & {
        margin-top: 0px;
    }

    .st-navigation-bar & {
        margin-top: -5px;
    }
}
</style>
