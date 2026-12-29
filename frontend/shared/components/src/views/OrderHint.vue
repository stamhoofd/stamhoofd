<template>
    <div class="order-hint" :class="{ visible: belowScreen }">
        <div ref="bar" class="bar" @mousedown.prevent>
            <!-- Not focusable: the keyboard goes straight to the order button itself -->
            <STButton v-bind="{ tabindex: -1 }" variant="outline" size="medium" data-testid="order-hint-button" @click="scrollToTarget">
                {{ text }}
                <template #suffix>
                    <STIcon name="arrow-down" size="medium" />
                </template>
            </STButton>
        </div>
    </div>
</template>

<script lang="ts" setup>
import { getScrollArea } from '#helpers/getScrollArea.ts';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import { useResizeObserver } from '@stamhoofd/ui/hooks/useResizeObserver.ts';
import type { Ref } from 'vue';
import { onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue';

/**
 * Placed at the end of the page of a webshop or product: while a long description pushes the target (the ordering part, or
 * the button of the form) below the screen, a button floats at the bottom of the screen and scrolls to it
 */
const props = defineProps<{
    text: string;
    target: HTMLElement | null;
    /**
     * Only hidden once the whole target is above the bottom spacing of the hint, e.g. for a button: it then replaces the
     * hint at the same place instead of appearing against the bottom of the screen
     */
    wholeTarget?: boolean;
    /**
     * Where the form of the target button starts: the hint scrolls there first, so none of the choices are skipped
     */
    getFormStart?: () => HTMLElement | null;
}>();

const belowScreen = ref(false);
const bar = useTemplateRef<HTMLElement>('bar');
let observer: IntersectionObserver | null = null;
let scrollArea: HTMLElement | null = null;
let spaceBelow = 0;
// Set when mounted, because useResizeObserver only starts when its elements change
const observedElements = shallowRef<HTMLElement[]>([]);

/** The space below the button of the hint, including the safe area. Unknown (so 0) while the view is hidden behind a next step. */
function getSpaceBelow() {
    return bar.value?.isConnected ? parseFloat(getComputedStyle(bar.value).paddingBottom) : 0;
}

function disconnect() {
    observer?.disconnect();
    observer = null;
}

function connect(target: HTMLElement) {
    disconnect();
    const wholeTarget = props.wholeTarget;
    scrollArea = getScrollArea(target);
    spaceBelow = getSpaceBelow();
    observedElements.value = scrollArea ? [target, scrollArea] : [target];
    // Relative to the scroll area instead of the screen: a sheet that slides in starts below the screen. With its parent,
    // which is as high: Safari leaves the padding out of the bounds of a scroll area, so the target would never be whole.
    // The bottom margin is the space below the button of the hint. The hint covers the target until then, so it never
    // shows next to the button it points to.
    observer = new IntersectionObserver((entries) => {
        // Several changes can arrive at once, oldest first
        const entry = entries[entries.length - 1];
        const onScreen = wholeTarget ? entry.intersectionRatio >= 0.99 : entry.isIntersecting;
        belowScreen.value = !onScreen && entry.boundingClientRect.top > (entry.rootBounds?.top ?? 0);
    }, { root: scrollArea?.parentElement ?? null, rootMargin: `0px 0px -${spaceBelow}px 0px`, threshold: wholeTarget ? 0.99 : 0 });
    observer.observe(target);
}

function updateTarget() {
    disconnect();
    belowScreen.value = false;
    observedElements.value = [];
    if (props.target) {
        connect(props.target);
    }
}

onMounted(updateTarget);
watch([() => props.target, () => props.wholeTarget], updateTarget, { flush: 'post' });

// The target can move to another scroll area, e.g. between the page and the column next to it. Its size changes with it.
// The space below changes when the phone is turned: then the scroll area gets another size.
useResizeObserver(observedElements as Ref<HTMLElement[]>, () => {
    // Not part of the page while the view is hidden behind a next step: there is nothing to measure then
    if (!props.target?.isConnected) {
        return;
    }
    if (getScrollArea(props.target) !== scrollArea || getSpaceBelow() !== spaceBelow) {
        connect(props.target);
    }
});

onBeforeUnmount(disconnect);

/**
 * Whether the element is still below the place where scrollIntoView would align it at the top
 */
function canScrollToTop(element: HTMLElement) {
    const top = getScrollArea(element)?.getBoundingClientRect().top ?? 0;
    return element.getBoundingClientRect().top - top - parseFloat(getComputedStyle(element).scrollMarginTop) > 5;
}

function scrollToTarget() {
    const formStart = props.getFormStart?.();
    if (formStart && canScrollToTop(formStart)) {
        formStart.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
    }
    // As little as needed: the button of a form ends up at the bottom of the screen, with the form above it
    props.target?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;

// Below the ordering part, so it floats at the bottom of the screen until the end of the page. It takes no space in the
// page: the bar hangs above the bottom of the screen and nothing moves when it appears or disappears.
// It does not look like an order button (centered, an outline button), so it reads as "there is more
// below" and the order button itself stays recognizable when it replaces the hint.
.order-hint {
    // The part of the page that is covered at the bottom of the screen
    --order-hint-inset: max(var(--st-safe-area-bottom, 0px), var(--bottom-padding, 0px));

    position: sticky;
    bottom: 0;
    z-index: 2;
    height: 0;

    > .bar {
        position: absolute;
        // Also cover the lines and list items that are wider than the text
        left: calc(-1 * var(--st-horizontal-padding, 40px));
        right: calc(-1 * var(--st-horizontal-padding, 40px));
        bottom: 0;
        display: flex;
        justify-content: center;
        padding: 45px 0 calc(15px + var(--order-hint-inset));
        background: $color-current-background;
        // The content fades out above the button (like the navigation bar on iOS) instead of stopping at a hard edge
        -webkit-mask-image: linear-gradient(to bottom, transparent, #000 45px);
        mask-image: linear-gradient(to bottom, transparent, #000 45px);
        // Only the button: the faded content above it can still be clicked
        pointer-events: none;
        opacity: 0;
        visibility: hidden;
        transition: opacity 0.2s, visibility 0.2s;

        > .button {
            pointer-events: auto;
            max-width: 100%;
            // Always on the screen, although it is in the scroll padding below
            scroll-margin-bottom: calc(-1 * var(--order-hint-height, 0px));
        }
    }

    // The button disappears at once: the order button it leads to is often right below it, and only the background
    // fades out above that button
    &:not(.visible) > .bar > .button {
        opacity: 0;
        transition: none;
    }

    &.visible > .bar {
        opacity: 1;
        visibility: visible;
    }
}

// The browser (and ViewportHelper) scrolls a field with the focus to above the hint, instead of behind it
main:has(> .order-hint.visible), .preview-panel-column:has(.order-hint.visible) {
    --order-hint-height: calc(65px + max(var(--st-safe-area-bottom, 0px), var(--bottom-padding, 0px)));
    scroll-padding-bottom: var(--order-hint-height);
}
</style>
