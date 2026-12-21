<template>
    <component
        :is="surface"
        ref="sheet"
        class="bottom-sheet"
        :label="label"
        :viewport="viewport"
        :inert="closing || (modalStack?.activeModal != null && modalStack.activeModal !== component)"
        @close="onBackdropClose"
        @touchstart.passive="onTouchStart"
        @touchmove="onTouchMove"
        @touchend.passive="onTouchEnd"
        @touchcancel.passive="onTouchCancel"
        @scroll.capture.passive="onScroll"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerCancel"
        @lostpointercapture="onPointerCancel"
    >
        <ComponentWithPropertiesInstance :key="root.key" :component="root" />
    </component>
</template>

<script setup lang="ts">
import { inject, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, onUnmounted, provide, ref, shallowRef, useTemplateRef } from 'vue';

import { BottomSheetGesture } from './BottomSheetGesture.js';
import { bottomSheetSurfaceKey, type BottomSheetSurface, type BottomSheetSurfaceInstance } from './BottomSheetSurface.js';
import { KeyboardFollowSpring } from './KeyboardFollowSpring.js';
import { getKeyboardViewport, getOverlaidKeyboardHeight, getVirtualKeyboard, NativeKeyboard, type KeyboardViewport } from './KeyboardViewport.js';
import { type ComponentWithProperties, useCurrentComponent } from './ComponentWithProperties';
import ComponentWithPropertiesInstance from './ComponentWithPropertiesInstance.js';
import { navigationSizeAnimatorKey, type NavigationSizeAnimator } from './NavigationSizeAnimator.js';
import type { PopOptions } from './PopOptions';
import { useFocused, usePop } from './utils/navigationHooks';
import { reportNavigationException } from './utils/reportNavigationException.js';
import { useModalStackComponent } from './utils/useModalStackComponent.js';

const props = defineProps<{
    /** The presented view, wrapped in a NavigationController so it animates height changes. */
    root: ComponentWithProperties;
    label?: string | undefined;
    /** Focused control before the modal stack makes the page inert. */
    opener?: HTMLElement | null;
}>();

const surface = inject(bottomSheetSurfaceKey, null) as BottomSheetSurface | null;
if (!surface) {
    throw new Error('BottomSheet needs a surface component, provided with app.provide(\'' + bottomSheetSurfaceKey + '\', ...)');
}

const sheet = useTemplateRef<BottomSheetSurfaceInstance>('sheet');
const component = useCurrentComponent();
const modalStack = useModalStackComponent();
const pop = usePop();
const isFocused = useFocused();
const modalSelector = window.CSS?.supports?.('selector(:modal)') ? ':modal' : 'dialog[open]';
const reducedMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const animated = props.root.animated && !reducedMotion;

const closing = ref(false);
/** The view is asked whether it may close, e.g. with a dialog about unsaved changes. */
let asking = false;
/** Where the virtual keyboard is. The surface pads its content for it. */
const viewport = ref<KeyboardViewport>(readViewport());
let viewportFrameRequest: number | null = null;
/** Moves the sheet to where the keyboard puts it, as a Web Animation of `translate` that adds to the others. */
const keyboardSpring = new KeyboardFollowSpring();
let keyboardAnimation: Animation | null = null;

const gesture = new BottomSheetGesture({ reducedMotion });
let frameRequest: number | null = null;
let openRequest: number | null = null;
let closeAnimationDone: (() => void) | null = null;
/** Keyframes every 1/120 s, so the animations stay smooth on displays up to 120 Hz. */
const animationStep = 1000 / 120;
/** Web Animations of the surface and the backdrop, for the animation of the gesture with this id. */
let animations: Animation[] = [];
let animationId: number | null = null;

// State of the current touch. Everything here is measured when the touch starts, never while it moves.
let touchId: number | null = null;
let scroller: HTMLElement | null = null;
let scrollerOverscroll = '';
let scrollerOverflow: string | null = null;
let ownsScroll = false;
/** A mouse or pen that drags the handle. Touches use the touch events, which can also scroll the content. */
let pointerId: number | null = null;

provide('reactive_navigation_dismiss', async (options?: PopOptions) => {
    return await dismiss(options);
});

provide('reactive_navigation_pop', async (options?: PopOptions) => {
    console.warn('Using .pop() inside a BottomSheet without a NavigationController dismisses the BottomSheet. It is recommended to use .dismiss() instead.');
    return await dismiss(options);
});

provide('reactive_navigation_can_pop', false);
provide('reactive_navigation_can_dismiss', true);

/** Height changes of the views take as long and follow the same curve as in a sheet on desktop. */
const sizeAnimationDuration = 250;
const sizeAnimationEasing = 'cubic-bezier(0.4, 0, 0.2, 1)';

/**
 * Animates height changes of the navigation controller in the sheet (a push, a pop, or content that loads) by moving the
 * sheet instead of animating its height, which would lay out the page in every frame. The sheet sits at the bottom of
 * the screen, so this looks the same. Taller: the controller gets its new height at once, and the sheet slides up from
 * where its top was. Shorter: the sheet slides down with its old height, and gets the new height when it arrives. In
 * between only the `translate` of the surface changes, as a Web Animation that the browser runs off the main thread. The
 * gestures move the sheet with `transform`, which adds to it.
 */
const sizeAnimator: NavigationSizeAnimator = {
    animate({ element, to, apply, done }) {
        const surfaceElement = getSurfaceElement();
        if (!surfaceElement || !surfaceElement.contains(element)) {
            return null;
        }
        const fromHeight = element.offsetHeight;
        const fromSheetHeight = surfaceElement.offsetHeight;
        apply(to);
        // The sheet can be shorter than its content, e.g. at its maximum height
        const toSheetHeight = surfaceElement.offsetHeight;
        const distance = toSheetHeight - fromSheetHeight;
        if (Math.abs(distance) < 0.5) {
            done();
            return () => {};
        }
        const sheetHeightWhileAnimating = Math.max(fromSheetHeight, toSheetHeight);
        // What the sheet adds to the height of the controller, e.g. padding. Measured at the shorter end, where the
        // maximum height of the sheet does not cut it off.
        const extraHeight = distance > 0 ? fromSheetHeight - fromHeight : toSheetHeight - to.height;
        if (distance < 0) {
            apply({ width: to.width, height: fromHeight });
        }
        const animation = surfaceElement.animate(
            distance > 0
                ? [{ translate: `0 ${distance}px` }, { translate: '0 0' }]
                : [{ translate: '0 0' }, { translate: `0 ${-distance}px` }],
            { duration: sizeAnimationDuration, easing: sizeAnimationEasing, fill: 'forwards' },
        );
        // This animation replaces the translate of earlier ones: the keyboard animation starts again on top, to add to it
        if (keyboardAnimation) {
            playKeyboardAnimation(surfaceElement, timelineTime());
        }
        let running = true;
        animation.onfinish = () => {
            if (!running) {
                return;
            }
            running = false;
            if (distance < 0) {
                // In the same frame as the end of the animation, so the sheet does not move
                apply(to);
            }
            animation.cancel();
            done();
        };
        return () => {
            if (!running) {
                return;
            }
            running = false;
            // The sheet gets the height it is drawn with, so it stays where it is
            const visibleSheetHeight = sheetHeightWhileAnimating - (translateYOf(surfaceElement) - keyboardSpring.at(timelineTime()).position);
            apply({ width: to.width, height: visibleSheetHeight - extraHeight });
            animation.cancel();
        };
    },
};
provide(navigationSizeAnimatorKey, sizeAnimator);

/** The time of the current frame, which Web Animations use. */
function timelineTime() {
    const time = document.timeline.currentTime;
    return typeof time === 'number' ? time : performance.now();
}

function translateYOf(element: HTMLElement) {
    const [, y] = getComputedStyle(element).translate.split(' ');
    return y ? Number.parseFloat(y) || 0 : 0;
}

function getSurfaceElement() {
    return sheet.value?.surface ?? null;
}

function getBackdropElement() {
    return sheet.value?.backdrop ?? null;
}

function transformAt(position: number) {
    return `translate3d(0, ${position}px, 0)`;
}

/** The backdrop fades out while the sheet moves down. */
function opacityAt(position: number, sheetHeight: number) {
    return String(1 - BottomSheetGesture.progressAt(position, sheetHeight));
}

/** Writes the position of the gesture to the surface and the backdrop, without rendering the surface again. */
function writePosition() {
    const position = gesture.offset - gesture.stretch;
    const surfaceElement = getSurfaceElement();
    const backdrop = getBackdropElement();
    if (surfaceElement) {
        surfaceElement.style.transform = transformAt(position);
    }
    if (backdrop) {
        backdrop.style.opacity = String(1 - gesture.progress);
    }
}

/**
 * Shows the state of the gesture: once per animation frame while a finger drags the sheet, and as a Web Animation while
 * it springs back, opens or closes, so the browser runs it off the main thread at the rate of the display.
 */
function update() {
    if (gesture.isAnimating) {
        playAnimation();
        return;
    }
    // The inline style takes over from a running animation, where a finger caught it or where it ended
    writePosition();
    cancelAnimations();
    if (gesture.isTouching) {
        requestFrame();
        return;
    }
    if (closeAnimationDone && gesture.isClosed) {
        closeAnimationDone();
        closeAnimationDone = null;
    }
}

function playAnimation() {
    if (gesture.animationId === null || gesture.animationId === animationId) {
        return;
    }
    // A release handled late, e.g. on a busy main thread, starts from where the sheet is drawn instead of jumping ahead
    gesture.startAnimationNoEarlierThan(performance.now());
    const path = gesture.animationPath(animationStep);
    const surfaceElement = getSurfaceElement();
    const backdrop = getBackdropElement();
    if (!path || !surfaceElement) {
        return;
    }
    const duration = (path.positions.length - 1) * path.step;
    const options: KeyframeAnimationOptions = { duration: Math.max(1, duration), easing: 'linear', fill: 'both' };
    const next = [surfaceElement.animate(path.positions.map(position => ({ transform: transformAt(position) })), options)];
    if (backdrop) {
        next.push(backdrop.animate(path.positions.map(position => ({ opacity: opacityAt(position, path.sheetHeight) })), options));
    }
    for (const animation of next) {
        animation.startTime = path.startTime;
    }
    // The new animations cover the old ones from this frame on
    cancelAnimations();
    animations = next;
    animationId = path.id;
    next[0].onfinish = () => {
        if (animationId !== path.id) {
            return;
        }
        gesture.frame(path.startTime + duration);
        update();
    };
}

function cancelAnimations() {
    for (const animation of animations) {
        animation.onfinish = null;
        animation.cancel();
    }
    animations = [];
    animationId = null;
}

function requestFrame() {
    if (frameRequest === null) {
        frameRequest = requestAnimationFrame(renderFrame);
    }
}

/** The only place that writes to the DOM while a finger moves the sheet: once per animation frame. */
function renderFrame() {
    frameRequest = null;
    if (!gesture.isTouching) {
        return;
    }
    // Read before anything is written in this frame, so the read does not force a style update
    const scrollTop = ownsScroll && scroller ? scroller.scrollTop : null;
    writePosition();
    if (scroller && scrollTop !== null && scrollTop !== gesture.scrollTop) {
        scroller.scrollTop = gesture.scrollTop;
    }
}

function readViewport() {
    return getKeyboardViewport(window.innerHeight, window.visualViewport ?? null, getOverlaidKeyboardHeight(), NativeKeyboard.height);
}

/**
 * The keyboard opened, closed or changed height, or iOS moved the visible part of the page. Handled once per animation
 * frame, whichever way the browser or the app reports it.
 */
function onViewportChange() {
    if (viewportFrameRequest === null) {
        viewportFrameRequest = requestAnimationFrame(updateViewport);
    }
}

function updateViewport() {
    viewportFrameRequest = null;
    const next = readViewport();
    const current = viewport.value;
    if (next.height === current.height && next.top === current.top && next.bottom === current.bottom) {
        return;
    }
    // Read before anything is written in this frame
    const heightBefore = getSurfaceElement()?.offsetHeight ?? 0;
    viewport.value = next;
    nextTick(() => {
        // Keep the field the user is typing in visible, then move the sheet to its new height from where it is drawn
        keepFocusVisible();
        followKeyboard(heightBefore);
    }).catch(console.error);
}

/**
 * The padding for the keyboard changed the height of a sheet shorter than the screen, so its top moved at once. The
 * sheet keeps being drawn where it was, and a spring moves it to its new place from there. A change that arrives
 * halfway moves it on from where it is drawn: the sheet never jumps, and moves the same way as the keyboard.
 */
function followKeyboard(heightBefore: number) {
    const surfaceElement = getSurfaceElement();
    if (!surfaceElement || heightBefore <= 0) {
        return;
    }
    const delta = surfaceElement.offsetHeight - heightBefore;
    if (Math.abs(delta) < 0.5 || reducedMotion) {
        return;
    }
    const time = timelineTime();
    keyboardSpring.shift(delta, time);
    playKeyboardAnimation(surfaceElement, time);
}

/** Plays the keyboard spring from `time` on as a Web Animation, which the browser runs off the main thread. */
function playKeyboardAnimation(surfaceElement: HTMLElement, time: number) {
    const positions = keyboardSpring.pathFrom(time, animationStep);
    const animation = surfaceElement.animate(
        positions.map(position => ({ translate: `0 ${position}px` })),
        // Adds to the animation of a push or pop, which also moves the sheet with translate
        { duration: Math.max(1, (positions.length - 1) * animationStep), easing: 'linear', composite: 'add' },
    );
    animation.startTime = time;
    // The new animation covers the old one from this frame on
    keyboardAnimation?.cancel();
    keyboardAnimation = animation;
    animation.onfinish = () => {
        if (keyboardAnimation === animation) {
            keyboardAnimation = null;
        }
        animation.cancel();
    };
}

/**
 * Scrolls the content so the focused field lies above the keyboard again. The sheet runs on below the keyboard, and its
 * content pads the part the keyboard covers, so it can scroll far enough. Only when no finger is on the sheet.
 */
function keepFocusVisible() {
    const surfaceElement = getSurfaceElement();
    const field = document.activeElement;
    if (touchId !== null || !surfaceElement || !(field instanceof HTMLElement) || !surfaceElement.contains(field)) {
        return;
    }
    const container = findScroller(field.parentElement, surfaceElement);
    if (!container) {
        return;
    }
    // Where they are once the sheet rests, not where they are drawn now: the sheet can be halfway an animation that
    // follows the keyboard, opens it or changes its height. At rest, it lies at the bottom of the surface element's parent.
    const parent = surfaceElement.parentElement;
    const drawnOffset = parent ? surfaceElement.getBoundingClientRect().bottom - parent.getBoundingClientRect().bottom : 0;
    const fieldRect = field.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();
    const fieldTop = fieldRect.top - drawnOffset;
    const fieldBottom = fieldRect.bottom - drawnOffset;
    const { height, top, bottom } = viewport.value;
    const visibleTop = Math.max(containerRect.top - drawnOffset, top);
    // The keyboard covers `bottom` of the screen, which starts `top` down the page
    const visibleBottom = height > 0 ? Math.min(containerRect.bottom - drawnOffset, top + height - bottom) : containerRect.bottom - drawnOffset;
    const margin = 16;
    if (fieldBottom + margin > visibleBottom) {
        container.scrollTop += Math.min(fieldBottom + margin - visibleBottom, fieldTop - visibleTop);
    } else if (fieldTop < visibleTop) {
        container.scrollTop -= visibleTop - fieldTop + margin;
    }
}

function listenToViewport(listen: boolean) {
    const method = listen ? 'addEventListener' : 'removeEventListener';
    window.visualViewport?.[method]('resize', onViewportChange, { passive: true });
    window.visualViewport?.[method]('scroll', onViewportChange, { passive: true });
    getVirtualKeyboard()?.[method]('geometrychange', onViewportChange, { passive: true });
    NativeKeyboard.events[method]('change', onViewportChange);
}

function keepFocusInside() {
    const element = getSurfaceElement();
    const active = document.activeElement;
    // An overlay outside the modal stack (e.g. a toast) can still receive Tab.
    if (isFocused.value && !closing.value && element && !element.contains(active) && !active?.closest(modalSelector)) {
        element.focus({ preventScroll: true });
    }
}

onUnmounted(() => {
    const opener = props.opener;
    if (opener?.isConnected && document.activeElement === document.body) {
        opener.focus({ preventScroll: true });
    }
});

onMounted(() => {
    keepFocusInside();
    listenToViewport(true);
    if (!animated) {
        return;
    }
    // Off screen until the next frame measures the sheet for the enter animation
    const surfaceElement = getSurfaceElement();
    const backdrop = getBackdropElement();
    if (surfaceElement) {
        surfaceElement.style.transform = transformAt(window.innerHeight);
    }
    if (backdrop) {
        backdrop.style.opacity = '0';
    }
    openRequest = requestAnimationFrame((time) => {
        openRequest = null;
        const height = getSurfaceElement()?.offsetHeight ?? 0;
        if (!closing.value && height > 0) {
            gesture.open(time, height);
        }
        update();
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
    if (pointerId !== null) {
        return;
    }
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
    update();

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
    const release = gesture.end({ x: touch.clientX, y: touch.clientY, time: event.timeStamp });
    endTouch();
    if (release.decision === 'close') {
        closeAfterSwipe().catch(reportFailure);
    }
}

function onTouchCancel(event: TouchEvent) {
    if (touchId === null) {
        return;
    }
    gesture.cancel(event.timeStamp);
    endTouch();
}

/** Scrolling of the content, also momentum after the finger lifted: a swipe right after it only bounces the sheet. */
function onScroll(event: Event) {
    gesture.contentScrolled(event.timeStamp);
}

/** A mouse or pen drags the sheet by its handle, with the same rules as a finger. Wheel scrolling is left alone. */
function onPointerDown(event: PointerEvent) {
    const handle = sheet.value?.handle;
    const surfaceElement = getSurfaceElement();
    if (event.pointerType === 'touch' || event.button !== 0 || touchId !== null || pointerId !== null || closing.value) {
        return;
    }
    if (!handle || !surfaceElement || !handle.contains(event.target as Node)) {
        return;
    }
    // No text selection or focus change while dragging
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    pointerId = event.pointerId;
    // The handle never scrolls the content: forget the scroller of an earlier touch
    scroller = null;
    ownsScroll = false;
    gesture.start({
        x: event.clientX,
        y: event.clientY,
        time: event.timeStamp,
        sheetHeight: surfaceElement.offsetHeight,
        scrollTop: 0,
        maxScrollTop: 0,
    });
    update();
}

function onPointerMove(event: PointerEvent) {
    if (event.pointerId !== pointerId) {
        return;
    }
    if ((event.buttons & 1) === 0) {
        // The button was released where we did not hear it, e.g. outside the window
        onPointerUp(event);
        return;
    }
    if (gesture.move({ x: event.clientX, y: event.clientY, time: event.timeStamp }) === 'drag') {
        requestFrame();
    }
}

function onPointerUp(event: PointerEvent) {
    if (event.pointerId !== pointerId) {
        return;
    }
    pointerId = null;
    const release = gesture.end({ x: event.clientX, y: event.clientY, time: event.timeStamp });
    update();
    if (release.decision === 'close') {
        closeAfterSwipe().catch(reportFailure);
    }
}

function onPointerCancel(event: PointerEvent) {
    if (event.pointerId !== pointerId) {
        return;
    }
    pointerId = null;
    gesture.cancel(event.timeStamp);
    update();
}

/** The sheet closes while a finger is still on it: forget the touch. */
function cancelTouch() {
    pointerId = null;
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
    update();
}

/**
 * The swipe already started the close animation. A view that asks for confirmation first shows a dialog: the sheet
 * comes back up while it is open, and only closes once the user confirms.
 */
async function closeAfterSwipe() {
    if (closing.value || asking) {
        return;
    }
    asking = true;
    let answered = false;
    let allowed: boolean;
    try {
        const question = props.root.shouldNavigateAway().finally(() => {
            answered = true;
        });
        // Views without a confirmation answer at once, so they keep the speed of the swipe
        await new Promise(resolve => requestAnimationFrame(resolve));
        if (!answered) {
            gesture.reopen(performance.now());
            update();
        }
        allowed = await question;
    } finally {
        asking = false;
    }

    if (!allowed) {
        gesture.reopen(performance.now());
        update();
        return;
    }
    if (gesture.isClosed) {
        await finishClose();
        await pop({ animated: false });
        return;
    }
    await dismiss({ force: true });
}

/** Marks the sheet as closing and waits for the close animation that is already running. */
async function finishClose() {
    closing.value = true;
    component!.isDismissing.value = true;
    cancelTouch();
    update();
    if (!gesture.isAnimating) {
        return;
    }
    await new Promise<void>((resolve) => {
        closeAnimationDone = resolve;
    });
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
    if (closing.value || asking) {
        return;
    }

    if (!options?.force) {
        // The sheet stays open while the view asks, e.g. with a dialog. A second tap or Escape does not ask again.
        asking = true;
        try {
            const allowed = await props.root.shouldNavigateAway();
            if (!allowed) {
                return false;
            }
        } finally {
            asking = false;
        }
    }

    const height = getSurfaceElement()?.offsetHeight ?? 0;
    if (options?.animated !== false && !reducedMotion && height > 0 && gesture.close(performance.now(), height)) {
        await finishClose();
    } else {
        closing.value = true;
        component!.isDismissing.value = true;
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
    document.addEventListener('focusin', keepFocusInside);
});

function stopListening() {
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('focusin', keepFocusInside);
}

onDeactivated(stopListening);

onBeforeUnmount(() => {
    stopListening();
    listenToViewport(false);
    if (viewportFrameRequest !== null) {
        cancelAnimationFrame(viewportFrameRequest);
        viewportFrameRequest = null;
    }
    if (frameRequest !== null) {
        cancelAnimationFrame(frameRequest);
        frameRequest = null;
    }
    if (openRequest !== null) {
        cancelAnimationFrame(openRequest);
        openRequest = null;
    }
    if (animations.length > 0) {
        // Views unmount when their leave transition starts: keep the sheet where it is drawn until then
        gesture.frame(performance.now());
        writePosition();
    }
    cancelAnimations();
    closeAnimationDone?.();
    closeAnimationDone = null;
});

defineExpose({
    dismiss: shallowRef(dismiss),
    pop: shallowRef(dismiss),
});
</script>

<style lang="scss" scoped>
// The look of the sheet comes from the surface component. This only stacks it like other modals. Height changes of the
// views inside it are animated by sizeAnimator.
.bottom-sheet {
    z-index: 10000;

    // The sheet animates its own close. A close without animation hides it at once instead of after the leave
    // duration of the stack.
    &.show-leave-active {
        visibility: hidden;
    }

    :deep(.navigation-controller) {
        // During a push or pop the views slide sideways and the leaving view keeps its height while the controller
        // animates to the new one. Without clipping they overflow into the scrolling content of the sheet, which then
        // shows scrollbars and can change its scroll position halfway through the animation.
        overflow: hidden;
        overflow: clip;
    }

    // Navigation controllers inside the views of the sheet animate their size like in a sheet on desktop
    :deep(.navigation-controller .navigation-controller) {
        transition:
            height 0.25s cubic-bezier(0.4, 0, 0.2, 1),
            width 0.25s cubic-bezier(0.4, 0, 0.2, 1);
    }
}
</style>
