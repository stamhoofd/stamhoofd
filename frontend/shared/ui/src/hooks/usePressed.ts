import { onBeforeUnmount, ref } from 'vue';

/** A finger or element that moves further than this is scrolling or dragging, not tapping. */
const moveTolerance = 10;

/**
 * Whether a finger, pen or mouse button is down on an element, like `:active`, but without relying on the touch listener of
 * an app that iOS Safari needs for `:active`. A row can also pass it to its checkbox. The state ends when the pointer
 * lifts, when the browser cancels it to scroll, or when the pointer or a scroll moves the element away.
 *
 * Bind `onPointerdown` to the element. `canPress` decides per event, e.g. to skip a disabled row or controls in a slot.
 */
export function usePressed(canPress: (event: PointerEvent) => boolean = () => true) {
    const pressed = ref(false);
    let startX = 0;
    let startY = 0;
    let element: Element | null = null;
    let elementTop = 0;
    let elementLeft = 0;

    function onPointermove(event: PointerEvent) {
        if (event.isPrimary && Math.hypot(event.clientX - startX, event.clientY - startY) > moveTolerance) {
            release();
        }
    }

    // A scroll of 1 px, like the iOS fix in ViewportHelper on touchstart, does not end it
    function onScroll() {
        const rect = element?.getBoundingClientRect();
        if (!rect || Math.hypot(rect.left - elementLeft, rect.top - elementTop) > moveTolerance) {
            release();
        }
    }

    function release() {
        pressed.value = false;
        window.removeEventListener('pointerup', release, true);
        window.removeEventListener('pointercancel', release, true);
        window.removeEventListener('pointermove', onPointermove, true);
        window.removeEventListener('scroll', onScroll, true);
        element = null;
    }

    function onPointerdown(event: PointerEvent) {
        if (!event.isPrimary || event.button !== 0 || !canPress(event)) {
            return;
        }
        release();
        startX = event.clientX;
        startY = event.clientY;
        element = event.currentTarget as Element;
        const rect = element.getBoundingClientRect();
        elementTop = rect.top;
        elementLeft = rect.left;
        pressed.value = true;
        window.addEventListener('pointerup', release, true);
        window.addEventListener('pointercancel', release, true);
        window.addEventListener('pointermove', onPointermove, true);
        // Scroll events do not bubble, but the capture phase sees the scroll of every element
        window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    }

    onBeforeUnmount(release);

    return { pressed, onPointerdown };
}
