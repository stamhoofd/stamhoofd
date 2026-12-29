<template>
    <div ref="rootElement" class="st-tabs">
        <div
            ref="listElement"
            class="list"
            :role="items.length ? 'tablist' : undefined"
            :aria-label="items.length ? label : undefined"
        >
            <button
                v-for="(item, index) in items"
                :key="index"
                ref="tabElements"
                class="item"
                :class="{ selected: index === selectedIndex }"
                type="button"
                role="tab"
                :aria-selected="index === selectedIndex"
                :tabindex="index === tabIndex ? 0 : -1"
                @click="index === selectedIndex ? emit('reselect', item) : selectItem(index)"
                @keydown="onKeydown($event, index)"
            >
                <STIcon v-if="icons?.[index]" :name="icons[index]!" size="small" />
                <span class="text">{{ names[index] }}</span>
                <slot name="suffix" :item="item" :index="index" />
            </button>
        </div>

        <div v-if="$slots.right" class="right">
            <slot name="right" />
        </div>

        <div v-if="indicator" class="indicator" :style="{ width: indicator.width + 'px', transform: 'translateX(' + indicator.x + 'px)' }" />
    </div>
</template>

<script setup lang="ts" generic="T">
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue';
import { useResizeObserver } from '../hooks/useResizeObserver.ts';
import STIcon from '../typography/STIcon.vue';

/** The selected value: one of the items. No tab is selected for another value. */
const model = defineModel<T>({ required: true });

const emit = defineEmits<{
    /** A click on the tab that is already selected, for example to go back to where it starts */
    reselect: [value: T];
}>();

const props = withDefaults(defineProps<{
    /** The value of every tab, in order. */
    items: T[];
    /** Translated text of every tab. Without labels, the items themselves are shown. */
    labels?: string[] | null;
    /** Icon name from the Stamhoofd icon set for every tab, shown before the text. Use null for a tab without icon. */
    icons?: (string | null)[] | null;
    /** Accessible name of the list of tabs, for when the surrounding title does not make clear what the tabs switch. */
    label?: string;
}>(), {
    labels: null,
    icons: null,
    label: undefined,
});

defineSlots<{
    /** Shown after the text inside a tab, such as an STIcon that marks a tab without content. */
    suffix?: (props: { item: T; index: number }) => unknown;
    /** At the end of the bar, after the tabs, and scrolls along with them. For an action such as an icon STButton that adds a tab. */
    right?: () => unknown;
}>();

const rootElement = useTemplateRef<HTMLElement>('rootElement');
const listElement = useTemplateRef<HTMLElement>('listElement');
const tabElements = ref<HTMLElement[]>([]);

const names = computed(() => props.items.map((item, index) => props.labels?.[index] ?? String(item)));
const selectedIndex = computed(() => props.items.indexOf(model.value));
// Only one tab is a tab stop: the arrow keys move between the tabs
const tabIndex = computed(() => Math.max(0, selectedIndex.value));

/** The tabs in the order of the page. The elements of a ref in v-for are not guaranteed to be in that order. */
function getTab(index: number) {
    return listElement.value?.children[index] as HTMLElement | undefined;
}

// The line below the selected tab, which slides to the next selected tab
const indicator = ref<{ x: number; width: number } | null>(null);

function updateIndicator() {
    const tab = getTab(selectedIndex.value);
    const next = tab && tab.offsetWidth ? { x: tab.offsetLeft, width: tab.offsetWidth } : null;
    if (next?.x !== indicator.value?.x || next?.width !== indicator.value?.width) {
        indicator.value = next;
    }
}

onMounted(updateIndicator);
useResizeObserver(tabElements, updateIndicator);

// A selected tab outside the visible part is shown right away, once the bar has a size
let hasScrolled = false;
useResizeObserver(rootElement, () => {
    updateIndicator();
    if (!hasScrolled && rootElement.value?.clientWidth) {
        hasScrolled = true;
        scrollToTab(selectedIndex.value, 'auto');
    }
});

watch([selectedIndex, names], async ([index], [previousIndex]) => {
    // Wait until the tabs are rendered
    await nextTick();
    updateIndicator();
    if (index !== previousIndex) {
        scrollToTab(index);
    }
});

/** Centers a tab that is (partly) outside the visible part of the bar. */
function scrollToTab(index: number, behavior: ScrollBehavior = 'smooth') {
    const root = rootElement.value;
    const tab = getTab(index);
    if (!root || !tab) {
        return;
    }
    const margin = 20;
    const start = tab.offsetLeft - root.scrollLeft;
    const end = start + tab.offsetWidth;
    if (start >= margin && end <= root.clientWidth - margin) {
        return;
    }
    root.scrollTo({
        left: tab.offsetLeft - (root.clientWidth - tab.offsetWidth) / 2,
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : behavior,
    });
}

function selectItem(index: number) {
    model.value = props.items[index];
}

function onKeydown(event: KeyboardEvent, index: number) {
    // Leave shortcuts such as Alt + arrow left (back) to the browser
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
        return;
    }
    const count = props.items.length;
    let next: number;
    switch (event.key) {
        case 'ArrowLeft':
            next = (index - 1 + count) % count;
            break;
        case 'ArrowRight':
            next = (index + 1) % count;
            break;
        case 'Home':
            next = 0;
            break;
        case 'End':
            next = count - 1;
            break;
        default:
            return;
    }
    event.preventDefault();
    getTab(next)?.focus();
    selectItem(next);
}
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

$height: 50px;
$gap: 30px;

// Same look as the legacy ScrollableSegmentedControl of @stamhoofd/components
.st-tabs {
    display: flex;
    flex-direction: row;
    position: relative;
    overflow-x: auto;
    overflow-y: hidden;

    // The bar and its line span the full width of the view, like STList, so the tabs scroll up to the edge
    margin-inline: calc(-1 * var(--st-horizontal-padding, 40px));
    padding: 0 var(--st-horizontal-padding, 40px);

    // The line below all tabs. A background stays in place while the tabs scroll.
    background: linear-gradient($color-border, $color-border) bottom / 100% $border-width-thin no-repeat;

    @media (pointer: coarse) {
        scrollbar-width: none;

        &::-webkit-scrollbar {
            display: none;
        }
    }

    > .list {
        display: flex;
        flex-direction: row;
        flex-shrink: 0;
        gap: $gap;

        // Room after the last tab, also at the end of the scroll area
        padding-right: calc($gap / 2);
    }

    > .right {
        display: flex;
        align-items: center;
        height: $height;
        margin-left: auto;
    }

    > .indicator {
        position: absolute;
        left: 0;
        bottom: 0;
        height: 3px;
        border-radius: 1.5px;
        // The color of the selected tab
        @include color-on-background($color-primary);
        background: currentcolor;
        transition: width 0.2s, transform 0.2s, opacity 0.2s;
        contain: style paint;
        pointer-events: none;

        @media (prefers-reduced-motion: reduce) {
            transition: none;
        }
    }

    @media (pointer: fine) {
        > .list:has(> .item.selected:hover) ~ .indicator {
            opacity: 0.4;
        }
    }
}

.item {
    display: flex;
    flex-direction: row;
    flex-shrink: 0;
    align-items: center;
    gap: 7px;
    position: relative;
    box-sizing: border-box;
    height: $height;
    min-width: 0;
    max-width: max(200px, 30vw);
    border-bottom: 3px solid transparent;
    color: $color-gray-text;
    font-size: 14px;
    font-weight: $font-weight-semibold;
    line-height: $height;
    white-space: nowrap;
    cursor: pointer;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    touch-action: manipulation;
    -webkit-tap-highlight-color: rgba(0, 0, 0, 0);
    transition: color 0.2s, opacity 0.2s;

    @media (max-width: 400px) {
        font-size: 13px;
    }

    > .text {
        overflow: hidden;
        text-overflow: ellipsis;
    }

    &.selected {
        @include color-on-background($color-primary);
    }

    &:active {
        opacity: 0.4;
    }

    @media (pointer: fine) {
        &:hover {
            opacity: 0.4;
        }
    }

    // The bar clips what is outside it, so the focus ring is drawn inside the height of the tab
    &:focus-visible::after {
        content: '';
        position: absolute;
        inset: 6px -8px 9px;
        border-radius: 8px;
        @include focus-outline;
        outline-offset: -2px;
        pointer-events: none;
    }
}
</style>
