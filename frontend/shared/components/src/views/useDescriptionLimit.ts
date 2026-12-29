import { getScrollArea } from '#helpers/getScrollArea.ts';
import { useResizeObserver } from '@stamhoofd/ui/hooks/useResizeObserver.ts';
import type { Ref } from 'vue';
import { onActivated, onBeforeUnmount, onMounted, onUpdated, ref, shallowRef } from 'vue';

/** The description is never made smaller than this part of the height of the window */
const minimumWindowFraction = 0.25;

/**
 * Limits the height of a description, so the form and the button below it fit on the screen without scrolling.
 * When that leaves too little of the description, it is shown completely.
 */
export function useDescriptionLimit(options: {
    /** The element with the text, that gets the limited height */
    description: Readonly<Ref<HTMLElement | null>>;
    /** The element that contains the description, the form and its button */
    content: Readonly<Ref<HTMLElement | null>>;
    /** Whether there is a form below the description */
    hasForm: Readonly<Ref<boolean>>;
    /** Whether `content` is a part of a page, instead of the scroll area itself. Its scroll-margin-bottom is the space to keep below it. */
    embedded: () => boolean;
}) {
    /** In pixels, null when the whole description is shown */
    const limit = ref<number | null>(null);
    let expanded = false;
    // From then on, a long description is not shown or hidden anymore: the form would move far away while the visitor uses it.
    // Only the limit still follows the size of the form and the page. Android makes the page shorter for the keyboard: the
    // form and its button then fit above it.
    let interacted = false;

    function calculateLimit(full: number, overflow: number) {
        if (overflow <= 1) {
            return null;
        }
        const minimum = window.innerHeight * minimumWindowFraction;
        // One pixel less, because the browser rounds the heights
        const fitting = full - overflow - 1;
        if (interacted) {
            if (limit.value === null) {
                return null;
            }
            const next = Math.min(full, Math.max(minimum, fitting));
            // ViewportHelper adds a pixel to the scroll area during a touch
            return Math.abs(next - limit.value) <= 2 ? limit.value : next;
        }
        return fitting >= minimum ? fitting : null;
    }

    function update() {
        const description = options.description.value;
        const content = options.content.value;
        if (!description || !content || expanded) {
            return;
        }
        if (!options.hasForm.value) {
            limit.value = null;
            return;
        }
        const scrollArea = options.embedded() ? getScrollArea(content) : content;
        const keyboardOpen = document.documentElement.style.getPropertyValue('--keyboard-open') === '1';
        // No height: the view is hidden behind a next step
        if (!scrollArea || scrollArea.clientHeight === 0 || keyboardOpen) {
            return;
        }
        if (scrollArea.scrollTop > 0) {
            interacted = true;
        }

        // Measure with the whole description: a sheet is only as high as its content, up to a maximum
        const previous = description.style.maxHeight;
        description.style.maxHeight = 'none';
        const full = description.offsetHeight;
        const contentHeight = options.embedded()
            ? content.getBoundingClientRect().bottom - scrollArea.getBoundingClientRect().top + scrollArea.scrollTop + parseFloat(getComputedStyle(content).scrollMarginBottom)
            : scrollArea.scrollHeight;
        const overflow = contentHeight - scrollArea.clientHeight;
        description.style.maxHeight = previous;

        limit.value = calculateLimit(full, overflow);
        // The form can move to another scroll area, e.g. between the page and the column next to it
        observe();
    }

    function expand() {
        expanded = true;
        limit.value = null;
    }

    const observed = shallowRef<HTMLElement[]>([]);
    function observe() {
        const content = options.content.value;
        const scrollArea = content && options.embedded() ? getScrollArea(content) : content;
        const elements = content && scrollArea ? [...new Set([scrollArea, ...scrollArea.children, ...content.children])] as HTMLElement[] : [];
        if (elements.length !== observed.value.length || elements.some((e, i) => e !== observed.value[i])) {
            observed.value = elements;
        }
    }
    useResizeObserver(observed as Ref<HTMLElement[]>, update);

    const onInteract = () => {
        interacted = true;
    };
    let listeningTo: HTMLElement | null = null;

    onMounted(() => {
        update();
        observe();
        listeningTo = options.content.value;
        listeningTo?.addEventListener('pointerdown', onInteract);
        listeningTo?.addEventListener('keydown', onInteract);
    });
    onUpdated(observe);
    // The form can be created while the page is hidden, e.g. when the webshop reloads behind the order
    onActivated(() => {
        update();
        observe();
    });
    onBeforeUnmount(() => {
        listeningTo?.removeEventListener('pointerdown', onInteract);
        listeningTo?.removeEventListener('keydown', onInteract);
    });

    return { limit, expand };
}
