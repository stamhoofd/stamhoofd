<template>
    <div class="st-metric-tabs">
        <div ref="list" class="list" role="tablist" :aria-label="label">
            <slot />
        </div>
        <div v-if="indicator && !loading" class="indicator" :class="{ animated }" :style="{ transform: `translate(${indicator.x}px, ${indicator.y}px)`, width: `${indicator.width}px`, height: `${indicator.height}px` }" />
    </div>
</template>

<script lang="ts" setup generic="T">
import type { Ref } from 'vue';
import { computed, nextTick, onMounted, onUpdated, ref, shallowReactive, shallowRef, toRef, useTemplateRef, watch } from 'vue';
import { useResizeObserver } from '../hooks/useResizeObserver.ts';
import type { MetricTab } from './useMetricTabs.ts';
import { getTextWidth, provideMetricTabs } from './useMetricTabs.ts';
import { useTabIndicator } from './useTabIndicator.ts';
import { useTabKeyboard } from './useTabKeyboard.ts';

/** The `value` of the selected STMetricTab. */
const model = defineModel<T>({ required: true });

const props = withDefaults(defineProps<{
    /** What the tabs are, for screen readers. */
    label: string;
    /** Shows a placeholder for the amounts, in the same place. */
    loading?: boolean;
}>(), {
    loading: false,
});

defineSlots<{
    /** The STMetricTab components. */
    default?(): unknown;
}>();

const list = useTemplateRef<HTMLElement>('list');
const tabs = shallowReactive(new Set<Readonly<Ref<MetricTab>>>());
const allTabs = computed(() => [...tabs].map(tab => tab.value));
const selectedTab = computed(() => allTabs.value.find(tab => tab.value === model.value));

const getTab = (index: number) => list.value?.children[index] as HTMLElement | undefined;

// The surface behind the selected tab
const { indicator, updateIndicator } = useTabIndicator(() => selectedTab.value?.element ?? undefined);
const animated = ref(false);

function moveIndicator(animate: boolean) {
    if (updateIndicator()) {
        animated.value = animate;
    }
}

// Follows the tabs at once when they get another size or place
const elements = computed(() => allTabs.value.flatMap(tab => tab.element ?? []));
useResizeObserver(elements, () => moveIndicator(false));
let lastSelected = model.value;
watch(model, async (selected) => {
    await nextTick();
    lastSelected = selected;
    moveIndicator(true);
});

// The first tab on the page: the tabs can get another order
const firstElement = shallowRef<HTMLElement>();
onMounted(() => firstElement.value = getTab(0));
onUpdated(() => {
    firstElement.value = getTab(0);
    // Another selected tab slides, see above
    if (model.value === lastSelected) {
        moveIndicator(false);
    }
});

const handleKeydown = useTabKeyboard({
    getCount: () => list.value?.children.length ?? 0,
    getTab,
    select: (index) => {
        const next = allTabs.value.find(tab => tab.element === getTab(index));
        if (next) {
            model.value = next.value as T;
        }
    },
});

provideMetricTabs({
    selected: model,
    // Only one tab is a tab stop: the arrow keys move between the tabs
    tabStop: computed(() => (selectedTab.value ?? allTabs.value.find(tab => tab.element === firstElement.value))?.value),
    loading: toRef(props, 'loading'),
    // The largest size at which every amount still fits in its tab, together with what is next to it
    amountSize: computed(() => allTabs.value.length ? `min(${allTabs.value.map(tab => `(100cqi - ${Math.ceil(tab.suffixWidth)}px) / ${Math.max(0.1, getTextWidth(tab.amount)).toFixed(2)}`).join(', ')})` : '100cqi'),
    select: value => model.value = value as T,
    onKeydown: event => handleKeydown(event, [...list.value!.children].indexOf(event.currentTarget as HTMLElement)),
    register: (tab) => {
        tabs.add(tab);
        return () => tabs.delete(tab);
    },
});
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.st-metric-tabs {
    container-type: inline-size;
    position: relative;
    // Keeps the surface behind the text of the tabs
    z-index: 0;
}

.list {
    display: grid;
    grid-auto-columns: minmax(0, 1fr);
    grid-auto-flow: column;
    gap: 4px;

    @container (max-width: 650px) {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        grid-auto-flow: row;
    }

    // Five amounts with a change need more room next to each other
    &:has(> :nth-child(5)) {
        @container (max-width: 760px) {
            grid-template-columns: repeat(2, minmax(0, 1fr));
            grid-auto-flow: row;
        }
    }
}

.indicator {
    position: absolute;
    z-index: -1;
    top: 0;
    left: 0;
    border-radius: $border-radius;
    background: $color-background-shade-darker;
    pointer-events: none;

    &.animated {
        transition: transform 0.25s ease, width 0.25s ease, height 0.25s ease;

        @media (prefers-reduced-motion: reduce) {
            transition: none;
        }
    }
}
</style>
