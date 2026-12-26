import { onBeforeUnmount, ref, watch } from 'vue';
import { usePressed } from '../hooks/usePressed.ts';

/** Android keeps the ripple of a short tap visible until it has grown to its full size. */
const minimumDuration = 225;

/**
 * The ripples of the Android tab bar: which tabs show one, from the moment a finger touches the tab. Every tab has one
 * ripple, so a second tap on the same tab within the minimum duration makes it last longer instead of starting another.
 */
export function useTabBarRipple() {
    const rippleIds = ref(new Set<string>());
    const { pressed, onPointerdown: onPress } = usePressed();
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    let touchedId = '';
    let pressedId = '';
    let startedAt = 0;

    // Sync, because a tap can end before the next render. Only a press that usePressed accepts gets here, so not the one
    // of a second finger.
    watch(pressed, (value) => {
        if (value) {
            pressedId = touchedId;
            startedAt = performance.now();
            clearTimeout(timers.get(pressedId));
            rippleIds.value.add(pressedId);
            return;
        }
        const id = pressedId;
        timers.set(id, setTimeout(() => {
            rippleIds.value.delete(id);
        }, Math.max(0, minimumDuration - (performance.now() - startedAt))));
    }, { flush: 'sync' });

    function onPointerdown(event: PointerEvent, id: string) {
        touchedId = id;
        onPress(event);
    }

    onBeforeUnmount(() => {
        for (const timer of timers.values()) {
            clearTimeout(timer);
        }
    });

    return { rippleIds, onPointerdown };
}
