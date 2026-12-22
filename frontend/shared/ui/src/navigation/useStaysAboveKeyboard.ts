import type { Ref } from 'vue';
import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { useResizeObserver } from '#hooks/useResizeObserver.ts';

/**
 * Whether the toolbar of a view stays above the virtual keyboard: only when the main element before it does not need
 * to scroll with the keyboard open. A longer form gets that space for its fields, and Enter in its last field submits it.
 *
 * The toolbar moves with a transform (st-view.scss), so the result never changes the size of main it is based on.
 *
 * @param keyboardProbe An element as high as `--keyboard-height`: it follows the keyboard, however it is reported.
 */
export function useStaysAboveKeyboard(toolbar: Ref<HTMLElement | null>, keyboardProbe: Ref<HTMLElement | null>): Ref<boolean> {
    const staysAboveKeyboard = ref(true);
    const observed = shallowRef<HTMLElement[]>([]);
    const contentObserver = new MutationObserver(update);

    function observe(elements: HTMLElement[]) {
        const unchanged = elements.length === observed.value.length && elements.every((element, index) => element === observed.value[index]);
        if (!unchanged) {
            observed.value = elements;
        }
    }

    function update() {
        contentObserver.disconnect();
        const probe = keyboardProbe.value;
        if (!probe) {
            return;
        }

        if (probe.offsetHeight === 0) {
            // Keyboard closed: only wait for it to open
            observe([probe]);
            staysAboveKeyboard.value = true;
            return;
        }

        const previous = toolbar.value?.previousElementSibling;
        const main = previous instanceof HTMLElement && previous.tagName === 'MAIN' ? previous : null;

        // The content of main changes height when a child resizes, is added or is removed. A view can also replace main.
        const parent = toolbar.value?.parentElement;
        if (parent) {
            contentObserver.observe(parent, { childList: true });
        }
        if (main) {
            contentObserver.observe(main, { childList: true });
        }
        observe(main ? [probe, main, ...main.children] as HTMLElement[] : [probe]);

        staysAboveKeyboard.value = !main || main.scrollHeight <= main.clientHeight;
    }

    useResizeObserver(observed, update);
    onMounted(update);

    onBeforeUnmount(() => {
        contentObserver.disconnect();
    });

    return staysAboveKeyboard;
}
