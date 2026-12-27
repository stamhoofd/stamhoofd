/**
 * Pointer listeners for an element where the user picks a position by pressing or dragging, such as an area with colors.
 * `onDrag` gets the position in the element, from 0 (left, top) to 1 (right, bottom). It stays at the edge while the
 * pointer is further away.
 *
 * Bind the result with `v-on`, and give the element `touch-action: none`. Its touches do not reach the elements around it:
 * a bottom sheet would move with the finger.
 */
export function useDragPosition(onDrag: (position: { x: number; y: number }) => void) {
    // A second finger does nothing
    let activePointer: number | null = null;

    function drag(event: PointerEvent) {
        const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
        onDrag({
            x: Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width)),
            y: Math.min(1, Math.max(0, (event.clientY - bounds.top) / bounds.height)),
        });
    }

    function end(event: PointerEvent) {
        if (event.pointerId === activePointer) {
            activePointer = null;
        }
    }

    return {
        touchstart: (event: TouchEvent) => event.stopPropagation(),
        pointerdown: (event: PointerEvent) => {
            if (event.button !== 0 || activePointer !== null) {
                return;
            }
            activePointer = event.pointerId;
            (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
            drag(event);
        },
        pointermove: (event: PointerEvent) => {
            if (event.pointerId === activePointer) {
                drag(event);
            }
        },
        pointerup: end,
        pointercancel: end,
        lostpointercapture: end,
    };
}
