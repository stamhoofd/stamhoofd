<template>
    <component
        :is="surface"
        ref="sheet"
        class="bottom-sheet"
        :offset="offset"
        :inert="closing"
        @close="onBackdropClose"
        @touchstart.passive="onTouchStart"
        @touchmove="onTouchMove"
        @touchend.passive="onTouchEnd"
        @touchcancel.passive="onTouchCancel"
    >
        <ComponentWithPropertiesInstance :key="root.key" :component="root" />
    </component>
</template>

<script setup lang="ts">
import { inject, onActivated, onBeforeUnmount, onDeactivated, onMounted, provide, ref, shallowRef, useTemplateRef } from 'vue';

import { BottomSheetGesture } from './BottomSheetGesture.js';
import { bottomSheetSurfaceKey, type BottomSheetSurface, type BottomSheetSurfaceInstance } from './BottomSheetSurface.js';
import { type ComponentWithProperties, useCurrentComponent } from './ComponentWithProperties';
import ComponentWithPropertiesInstance from './ComponentWithPropertiesInstance.js';
import type { PopOptions } from './PopOptions';
import { useFocused, usePop } from './utils/navigationHooks';
import { reportNavigationException } from './utils/reportNavigationException.js';

const props = defineProps<{
    /** The presented view, wrapped in a NavigationController so it animates height changes. */
    root: ComponentWithProperties;
}>();

const surface = inject(bottomSheetSurfaceKey, null) as BottomSheetSurface | null;
if (!surface) {
    throw new Error('BottomSheet needs a surface component, provided with app.provide(\'' + bottomSheetSurfaceKey + '\', ...)');
}

const sheet = useTemplateRef<BottomSheetSurfaceInstance>('sheet');
const component = useCurrentComponent();
const pop = usePop();
const isFocused = useFocused();
const reducedMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const animated = props.root.animated && !reducedMotion;

/** Off screen until the sheet is measured for the enter animation. */
const offset = ref(animated ? window.innerHeight : 0);
const closing = ref(false);

const gesture = new BottomSheetGesture();
let frameRequest: number | null = null;
let closeAnimationDone: (() => void) | null = null;

// State of the current touch. Everything here is measured when the touch starts, never while it moves.
let touchId: number | null = null;
let scroller: HTMLElement | null = null;
let scrollerOverscroll = '';
let scrollerOverflow: string | null = null;
let ownsScroll = false;

provide('reactive_navigation_dismiss', async (options?: PopOptions) => {
    return await dismiss(options);
});

provide('reactive_navigation_pop', async (options?: PopOptions) => {
    console.warn('Using .pop() inside a BottomSheet without a NavigationController dismisses the BottomSheet. It is recommended to use .dismiss() instead.');
    return await dismiss(options);
});

provide('reactive_navigation_can_pop', false);
provide('reactive_navigation_can_dismiss', true);

function getSurfaceElement() {
    return sheet.value?.surface ?? null;
}

function requestFrame() {
    if (frameRequest === null) {
        frameRequest = requestAnimationFrame(renderFrame);
    }
}

/** The only place that writes to the DOM while the sheet moves: once per animation frame. */
function renderFrame(time: number) {
    frameRequest = null;
    const needsFrame = gesture.frame(time);
    offset.value = gesture.offset - gesture.stretch;
    if (ownsScroll && scroller && gesture.isTouching && scroller.scrollTop !== gesture.scrollTop) {
        scroller.scrollTop = gesture.scrollTop;
    }

    if (needsFrame) {
        requestFrame();
        return;
    }
    if (gesture.isClosed && !gesture.isTouching) {
        if (closeAnimationDone) {
            closeAnimationDone();
            closeAnimationDone = null;
        } else if (!closing.value) {
            closeAfterSwipe().catch(reportFailure);
        }
    }
}

onMounted(() => {
    if (!animated) {
        return;
    }
    frameRequest = requestAnimationFrame((time) => {
        frameRequest = null;
        const height = getSurfaceElement()?.offsetHeight ?? 0;
        if (!closing.value && height > 0) {
            gesture.open(time, height);
        }
        renderFrame(time);
    });
});

function findTouch(list: TouchList) {
    for (let i = 0; i < list.length; i++) {
        if (list[i].identifier === touchId) {
            return list[i];
        }
    }
    return null;
}

/** The nearest element between the target and the sheet that scrolls vertically. */
function findScroller(target: Element | null, surfaceElement: HTMLElement) {
    for (let element = target; element && element !== surfaceElement; element = element.parentElement) {
        if (element instanceof HTMLElement && element.scrollHeight > element.clientHeight) {
            const overflow = getComputedStyle(element).overflowY;
            if (overflow === 'auto' || overflow === 'scroll') {
                return element;
            }
        }
    }
    return null;
}

function onTouchStart(event: TouchEvent) {
    if (touchId !== null) {
        // A second finger: give the sheet back its resting position
        onTouchCancel(event);
        return;
    }
    const surfaceElement = getSurfaceElement();
    const touch = event.changedTouches[0];
    if (closing.value || !touch || !surfaceElement || !surfaceElement.contains(event.target as Node)) {
        return;
    }

    scroller = findScroller(event.target as Element, surfaceElement);
    const scrollTop = scroller?.scrollTop ?? 0;
    gesture.start({
        x: touch.clientX,
        y: touch.clientY,
        time: event.timeStamp,
        sheetHeight: surfaceElement.offsetHeight,
        scrollTop,
        maxScrollTop: scroller ? Math.max(0, scroller.scrollHeight - scroller.clientHeight) : 0,
    });
    touchId = touch.identifier;
    ownsScroll = false;

    if (scroller) {
        // Once native scrolling started, the browser no longer lets us cancel the touch. When the content reaches its
        // top and the sheet takes over, this stops the content from bouncing while the sheet moves.
        scrollerOverscroll = scroller.style.overscrollBehaviorY;
        scroller.style.overscrollBehaviorY = 'none';
    }
}

function onTouchMove(event: TouchEvent) {
    const touch = findTouch(event.changedTouches);
    if (!touch) {
        return;
    }
    const action = gesture.move({ x: touch.clientX, y: touch.clientY, time: event.timeStamp });
    if (action === 'drag') {
        ownsScroll = true;
        if (event.cancelable) {
            event.preventDefault();
        } else if (scroller && scrollerOverflow === null) {
            // Native scrolling already started, so the browser would keep scrolling the content when the finger
            // turns back. Lock it until the finger lifts: one style change when the sheet takes over.
            scrollerOverflow = scroller.style.overflowY;
            scroller.style.overflowY = 'hidden';
        }
        requestFrame();
    }
}

function onTouchEnd(event: TouchEvent) {
    const touch = findTouch(event.changedTouches);
    if (!touch) {
        return;
    }
    gesture.end({ x: touch.clientX, y: touch.clientY, time: event.timeStamp });
    endTouch();
}

function onTouchCancel(event: TouchEvent) {
    if (touchId === null) {
        return;
    }
    gesture.cancel(event.timeStamp);
    endTouch();
}

/** The sheet closes while a finger is still on it: forget the touch. */
function cancelTouch() {
    if (touchId !== null) {
        touchId = null;
        if (scroller) {
            scroller.style.overscrollBehaviorY = scrollerOverscroll;
            if (scrollerOverflow !== null) {
                scroller.style.overflowY = scrollerOverflow;
            }
        }
        scrollerOverflow = null;
    }
}

function endTouch() {
    cancelTouch();
    requestFrame();
}

async function closeAfterSwipe() {
    const dismissed = await dismiss({ animated: false });
    if (dismissed === false) {
        // The view refused to close (e.g. unsaved changes): bring the sheet back
        gesture.reopen(performance.now());
        requestFrame();
    }
}

function reportFailure(error: unknown) {
    reportNavigationException('browser.navigation.dismiss_bottom_sheet', error);
    console.error(error);
}

function onBackdropClose() {
    dismiss().catch(reportFailure);
}

/** Returns false when the view refused to close. */
async function dismiss(options?: PopOptions) {
    if (closing.value) {
        return;
    }

    if (!options?.force) {
        const allowed = await props.root.shouldNavigateAway();
        if (!allowed) {
            return false;
        }
    }

    closing.value = true;
    component!.isDismissing.value = true;
    const height = getSurfaceElement()?.offsetHeight ?? 0;
    if (options?.animated !== false && !reducedMotion && height > 0 && gesture.close(performance.now(), height)) {
        cancelTouch();
        await new Promise<void>((resolve) => {
            closeAnimationDone = resolve;
            requestFrame();
        });
    }
    await pop(options);
}

function onKey(event: KeyboardEvent) {
    if (event.defaultPrevented || event.repeat || !isFocused.value) {
        return;
    }
    if (event.key === 'Escape' || event.key === 'Esc') {
        dismiss().catch(reportFailure);
        event.preventDefault();
    }
}

onActivated(() => {
    document.addEventListener('keydown', onKey);
});

onDeactivated(() => {
    document.removeEventListener('keydown', onKey);
});

onBeforeUnmount(() => {
    document.removeEventListener('keydown', onKey);
    if (frameRequest !== null) {
        cancelAnimationFrame(frameRequest);
        frameRequest = null;
    }
    closeAnimationDone?.();
    closeAnimationDone = null;
});

defineExpose({
    dismiss: shallowRef(dismiss),
    pop: shallowRef(dismiss),
});
</script>

<style lang="scss" scoped>
// The look of the sheet comes from the surface component. This only stacks it like other modals and animates
// height changes of the views inside it, as in a sheet on desktop.
.bottom-sheet {
    z-index: 10000;

    // The sheet animates its own close. A close without animation hides it at once instead of after the leave
    // duration of the stack.
    &.show-leave-active {
        visibility: hidden;
    }

    :deep(.navigation-controller) {
        transition:
            height 0.25s cubic-bezier(0.4, 0, 0.2, 1),
            width 0.25s cubic-bezier(0.4, 0, 0.2, 1);
    }
}
</style>
