import type { Ref } from 'vue';
import { computed, onBeforeUnmount, ref, watch } from 'vue';

/** From this distance the lens follows the finger, instead of staying on the touched tab. */
const dragThreshold = 6;

/** Lifting the finger this far above or below the bar selects nothing. */
const cancelDistance = 70;

/** How long the lens stays lifted after it starts to move to a tab: about the time it needs to get there. */
const liftDuration = 300;

/** How fast the lens catches up with the finger: after this time, about a third of the distance is left. */
const followDuration = 40;

/**
 * The lens of the iOS tab bar: it lifts off the selected tab while a finger is on the bar, moves to the touched tab,
 * follows the finger to other tabs, and settles on the tab where the finger lifts.
 */
export function useTabBarLens(options: {
    /** Whether the bar has a lens. */
    enabled: boolean;
    /** The element with the tabs as its first children. All tabs have the same width. */
    container: Ref<HTMLElement | null>;
    lens: Ref<HTMLElement | null>;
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
    /** Where the drag started, in tabs from the left. */
    let startPosition = 0;
    /** The largest distance between the finger and `startPosition`. */
    let draggedDistance = 0;
    let leftStartTab = false;
    let dragPosition = 0;
    let animationFrame: number | null = null;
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

    /** Keeps the lens inside the bar. A position below 0 means that there is no lens. */
    function clamp(position: number) {
        return Math.min(options.count() - 1, Math.max(0, position));
    }

    function getPosition(x: number) {
        const { left, width } = options.container.value!.firstElementChild!.getBoundingClientRect();
        return clamp((x - left) / width - 0.5);
    }

    /** Where the lens is on the screen, also while a transition still moves it. */
    function getLensPosition() {
        if (!options.lens.value) {
            return startIndex;
        }
        const { transform, width } = getComputedStyle(options.lens.value);
        return clamp(new DOMMatrixReadOnly(transform).m41 / parseFloat(width));
    }

    /** Moves the lens to `dragPosition`, a part of the distance in every frame. */
    function follow() {
        if (animationFrame !== null) {
            return;
        }
        let previousTime = performance.now();
        const step = (time: number) => {
            const distance = dragPosition - heldPosition.value!;
            const isClose = Math.abs(distance) < 0.001;
            // The time of the first frame can be before the event that started it
            const part = 1 - Math.exp(-Math.max(0, time - previousTime) / followDuration);
            heldPosition.value = isClose ? dragPosition : heldPosition.value! + distance * part;
            previousTime = time;
            animationFrame = isClose ? null : requestAnimationFrame(step);
        };
        animationFrame = requestAnimationFrame(step);
    }

    /**
     * A finger rarely touches the center of a tab. The lens starts where it is and gets below the finger during the first
     * half tab of a drag, instead of jumping there.
     */
    function getDragPosition(fingerPosition: number) {
        return clamp(fingerPosition + (startIndex - startPosition) * Math.max(0, 1 - draggedDistance * 2));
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
        startIndex = Math.round(getPosition(event.clientX));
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
        const distance = event.clientX - startX;
        if (!dragging.value && Math.abs(distance) > dragThreshold) {
            startPosition = getPosition(startX + Math.sign(distance) * dragThreshold);
            draggedDistance = 0;
            heldPosition.value = getLensPosition();
            dragging.value = true;
        }
        if (dragging.value) {
            const fingerPosition = getPosition(event.clientX);
            draggedDistance = Math.max(draggedDistance, Math.abs(fingerPosition - startPosition));
            dragPosition = getDragPosition(fingerPosition);
            leftStartTab ||= Math.round(fingerPosition) !== startIndex;
            follow();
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
            // The tab below the finger, also when the lens is not there yet
            const index = Math.round(getPosition(event.clientX));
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
        if (animationFrame !== null) {
            cancelAnimationFrame(animationFrame);
            animationFrame = null;
        }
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
