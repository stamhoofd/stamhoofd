import type { Ref } from 'vue';
import { computed, onBeforeUnmount, ref, watch } from 'vue';

/** From this distance the lens follows the finger, instead of staying on the touched tab. */
const dragThreshold = 6;

/** Lifting the finger this far above or below the bar selects nothing. */
const cancelDistance = 70;

/** How long the lens stays lifted after it starts to move to a tab: about the time it needs to get there. */
const liftDuration = 300;

/**
 * The lens of the iOS tab bar: it lifts off the selected tab while a finger is on the bar, moves to the touched tab,
 * follows the finger to other tabs, and settles on the tab where the finger lifts.
 */
export function useTabBarLens(options: {
    /** Whether the bar has a lens. */
    enabled: boolean;
    /** The element with the tabs as its first children. All tabs have the same width. */
    container: Ref<HTMLElement | null>;
    count: () => number;
    /** The index of the selected tab, or -1. */
    selectedIndex: () => number;
    /** Called for a tap with a finger or pen, and when a drag ends on another tab. A mouse clicks the tab itself. */
    onSelect: (index: number) => void;
}) {
    // Where the finger holds the lens, in tabs from the left. Stays set for a moment after the finger lifts, because the
    // selected tab only changes once the app has switched.
    const heldPosition = ref<number | null>(null);
    const dragging = ref(false);
    const lifted = ref(false);
    /** In tabs from the left, or -1 without a lens. */
    const position = computed(() => heldPosition.value ?? options.selectedIndex());

    let pointerId: number | null = null;
    let startX = 0;
    let startIndex = 0;
    let leftStartTab = false;
    let ignoreClick = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function lift() {
        lifted.value = true;
        clearTimeout(timer);
        if (pointerId === null) {
            timer = setTimeout(() => {
                ignoreClick = false;
                heldPosition.value = null;
                lifted.value = false;
            }, liftDuration);
        }
    }

    // Also lifts when the app selects another tab, or when the pressed tab was not selected and the lens moves back. Not
    // when the lens appears, or when the selected tab gets another place because the number of tabs changes.
    watch([position, options.count], ([value, count], [previousValue, previousCount]) => {
        if (options.enabled && value !== previousValue && value >= 0 && previousValue >= 0 && count === previousCount) {
            lift();
        }
    });

    function getPosition(event: PointerEvent) {
        const { left, width } = options.container.value!.firstElementChild!.getBoundingClientRect();
        const value = (event.clientX - left) / width - 0.5;
        return Math.min(options.count() - 1, Math.max(0, value));
    }

    function isOutsideBar(event: PointerEvent) {
        const { top, bottom } = options.container.value!.getBoundingClientRect();
        return event.clientY < top - cancelDistance || event.clientY > bottom + cancelDistance;
    }

    function onPointerdown(event: PointerEvent) {
        if (!options.enabled || !event.isPrimary || event.button !== 0 || options.count() === 0) {
            return;
        }
        // The end of an earlier press gets lost when the pressed tab is removed
        release();
        pointerId = event.pointerId;
        ignoreClick = false;
        startX = event.clientX;
        startIndex = Math.round(getPosition(event));
        leftStartTab = false;
        heldPosition.value = startIndex;
        lift();
        window.addEventListener('pointermove', onPointermove);
        window.addEventListener('pointerup', onPointerup);
        window.addEventListener('pointercancel', onPointercancel);
    }

    function onPointermove(event: PointerEvent) {
        if (event.pointerId !== pointerId) {
            return;
        }
        if (Math.abs(event.clientX - startX) > dragThreshold) {
            dragging.value = true;
        }
        if (dragging.value) {
            heldPosition.value = getPosition(event);
            leftStartTab ||= Math.round(heldPosition.value) !== startIndex;
        }
    }

    function onPointerup(event: PointerEvent) {
        if (event.pointerId !== pointerId) {
            return;
        }
        release();
        if (isOutsideBar(event)) {
            heldPosition.value = null;
        } else {
            const index = Math.round(getPosition(event));
            heldPosition.value = index;
            // A finger that moves a little inside one tab still taps it
            if (leftStartTab ? index !== options.selectedIndex() : event.pointerType !== 'mouse') {
                select(index);
            }
        }
        // The browser can still send a click to the tab where a drag started
        ignoreClick = leftStartTab;
        lift();
    }

    function select(index: number) {
        // Like a click does: an input can save its value when it loses the focus
        if (document.activeElement instanceof HTMLElement) {
            document.activeElement.blur();
        }
        options.onSelect(index);
    }

    function onPointercancel(event: PointerEvent) {
        if (event.pointerId !== pointerId) {
            return;
        }
        release();
        heldPosition.value = null;
        lift();
    }

    function release() {
        pointerId = null;
        dragging.value = false;
        window.removeEventListener('pointermove', onPointermove);
        window.removeEventListener('pointerup', onPointerup);
        window.removeEventListener('pointercancel', onPointercancel);
    }

    /**
     * Without this, iOS selects the text behind the bar while a finger holds the lens. It also stops the click after a
     * touch, so onPointerup selects the tab instead.
     */
    function onTouchstart(event: TouchEvent) {
        event.preventDefault();
    }

    /** Bind in the capture phase, so the buttons do not get the click that ends a drag. */
    function onClickCapture(event: MouseEvent) {
        if (ignoreClick) {
            ignoreClick = false;
            event.stopPropagation();
        }
    }

    onBeforeUnmount(() => {
        release();
        clearTimeout(timer);
    });

    return { position, dragging, lifted, onPointerdown, onTouchstart, onClickCapture };
}
