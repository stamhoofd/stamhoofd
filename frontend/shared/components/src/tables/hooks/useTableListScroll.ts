import { computed, nextTick, onBeforeUnmount, onMounted, type Ref, shallowRef, watch } from 'vue';
import type { TableObjectFetcher } from '../classes/TableObjectFetcher';
import { TableScroll } from '../classes/TableScroll';
import type { TableListable } from '../useTableSelection';

const estimate = 100;
const overscan = 3;

export function useTableListScroll<Value extends TableListable>(list: Readonly<Ref<{ $el: HTMLElement } | null>>, fetcher: () => TableObjectFetcher<Value>) {
    const scroll = new TableScroll([], 0);
    const heights = new Map<string, number>();
    const layout = shallowRef({
        indices: [] as { index: number; key: string }[],
        style: { height: '0px', paddingTop: '0px' },
    });
    let nextKey = 0;
    const items = computed(() => {
        const { objects, totalFilteredCount, errorState } = fetcher();
        const loaded = objects.length;
        const count = errorState ? loaded : totalFilteredCount ?? loaded + 20;
        // Pages can overlap. Keep the first occurrence stable as later pages arrive.
        const occurrences = new Map<string, number>();
        return Array.from({ length: count }, (_, index) => {
            if (index >= loaded) {
                return { id: 'loading:' + index, estimatedHeight: estimate };
            }
            const id = objects[index].id;
            const occurrence = occurrences.get(id) ?? 0;
            occurrences.set(id, occurrence + 1);
            return { id: 'row:' + occurrence + ':' + id, estimatedHeight: estimate };
        });
    });

    let viewport: HTMLElement;
    let viewportHeight = 0;
    let observer: ResizeObserver;
    let observed = new Set<Element>();
    let apply = scroll.beginFrame();

    // The header and the retry button share the viewport with the list.
    function listOffset(root: HTMLElement) {
        const offset = viewport.getBoundingClientRect().top + viewport.clientTop - root.getBoundingClientRect().top;
        return Math.max(0, Math.min(offset, scroll.totalHeight - viewport.clientHeight));
    }

    function renderWindow() {
        const visible = scroll.visible;
        const first = visible[0];
        const last = visible.at(-1);
        const start = first ? Math.max(0, first.index - overscan) : 0;
        const end = last ? Math.min(items.value.length, last.index + overscan + 1) : 0;
        let padding = first?.top ?? 0;
        for (let i = start; first && i < first.index; i++) {
            padding -= heights.get(items.value[i].id) ?? estimate;
        }

        // Keep overlapping nodes in place and recycle the ones leaving the window.
        const previous = layout.value.indices;
        const spare = previous.filter(({ index }) => index < start || index >= end);
        const indices = Array.from({ length: end - start }, (_, offset) => {
            const index = start + offset;
            const key = previous.find(row => row.index === index)?.key ?? spare.pop()?.key ?? String(nextKey++);
            return { index, key };
        });
        layout.value = { indices, style: { height: scroll.totalHeight + 'px', paddingTop: Math.max(0, padding) + 'px' } };
        if (end > start && !fetcher().errorState) {
            fetcher().setVisible(start, end - 1);
        }
        void nextTick(() => {
            const root = list.value?.$el;
            if (!root || indices !== layout.value.indices) {
                return;
            }
            const elements = new Set(root.querySelectorAll(':scope > [data-index]'));
            for (const element of observed) {
                if (!elements.has(element)) {
                    observer.unobserve(element);
                }
            }
            for (const element of elements) {
                if (!observed.has(element)) {
                    observer.observe(element, { box: 'border-box' });
                }
            }
            observed = elements;
            const correction = scroll.scrollTop - listOffset(root);
            if (Math.abs(correction) > 0.5) {
                viewport.scrollTop += correction;
            }
            measure();
        });
    }

    function measure() {
        const measurements = new Map<string, number>();
        for (const element of observed) {
            const index = Number(element.getAttribute('data-index'));
            const id = items.value[index]?.id;
            const height = element.getBoundingClientRect().height;
            if (id && height > 0 && heights.get(id) !== height) {
                measurements.set(id, height);
                heights.set(id, height);
            }
        }
        if (measurements.size) {
            apply({ measurements });
            renderWindow();
        }
    }

    function onScroll() {
        const root = list.value?.$el;
        if (!root) {
            return;
        }
        const offset = listOffset(root);
        if (Math.abs(offset - scroll.scrollTop) > 0.5) {
            apply = scroll.beginFrame(offset);
            renderWindow();
        }
    }

    function reload() {
        const atStart = scroll.scrollTop === 0;
        // Keep the frame's original anchor while a reset temporarily shows skeletons.
        if (!atStart && scroll.visible[0]?.id.startsWith('row:')) {
            apply = scroll.beginFrame();
        }
        if (fetcher().objects.length >= items.value.length) {
            const ids = new Set(items.value.map(item => item.id));
            for (const id of heights.keys()) {
                if (!ids.has(id)) {
                    heights.delete(id);
                }
            }
        }
        viewportHeight = viewport.clientHeight || window.innerHeight;
        apply({ items: items.value, viewportHeight, measurements: heights });
        if (atStart) {
            apply = scroll.beginFrame(0);
        }
        renderWindow();
    }

    onMounted(() => {
        const root = list.value!.$el;
        viewport = root.parentElement!;
        observer = new ResizeObserver((entries) => {
            if (entries.some(entry => entry.target === viewport) && viewport.clientHeight !== viewportHeight) {
                viewportHeight = viewport.clientHeight;
                apply({ viewportHeight });
                renderWindow();
            } else {
                measure();
            }
        });
        observer.observe(viewport);
        viewport.addEventListener('scroll', onScroll, { passive: true });
        watch(items, reload, { immediate: true });
    });

    onBeforeUnmount(() => {
        observer.disconnect();
        viewport.removeEventListener('scroll', onScroll);
    });

    return { layout, estimate };
}
