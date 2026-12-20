import { computed, nextTick, onBeforeUnmount, onMounted, type Ref, shallowRef, watch } from 'vue';
import type { TableObjectFetcher } from '../classes/TableObjectFetcher';
import type { TableGrouping } from './useTableViewPreferences';
import { TableScroll, type TableScrollItem } from '../classes/TableScroll';
import type { TableListable } from '../useTableSelection';

const estimate = 100;
const overscan = 3;
const maxRecoveryPages = 5;

function headerVariant(color?: string) {
    switch (color) {
        case 'primary':
        case 'secondary':
        case 'tertiary':
        case 'success':
        case 'error':
            return color;
    }
}

type ListItem = TableScrollItem & {
    objectIndex: number;
    header?: { label: string; icon?: string; variant: ReturnType<typeof headerVariant> };
};

export function useTableListScroll<Value extends TableListable>(
    list: Readonly<Ref<{ $el: HTMLElement } | null>>,
    fetcher: () => TableObjectFetcher<Value>,
    grouping: () => TableGrouping<Value> | null | undefined,
) {
    const scroll = new TableScroll([], 0);
    const heights = new Map<string, number>();
    const layout = shallowRef({
        indices: [] as { index: number; key: string; item: ListItem }[],
        style: { height: '0px', paddingTop: '0px' },
    });
    let nextKey = 0;
    const items = computed(() => {
        const { objects, totalFilteredCount, errorState } = fetcher();
        const loaded = objects.length;
        const count = errorState ? loaded : totalFilteredCount ?? loaded + 20;
        const column = grouping()?.column;
        const group = column?.group;
        const result: ListItem[] = [];
        // Pages can overlap. Keep the first occurrence stable as later pages arrive.
        const occurrences = new Map<string, number>();
        function uniqueId(id: string) {
            const occurrence = occurrences.get(id) ?? 0;
            occurrences.set(id, occurrence + 1);
            return occurrence + ':' + id;
        }

        for (let objectIndex = 0; objectIndex < count; objectIndex++) {
            if (objectIndex >= loaded) {
                result.push({ id: 'loading:' + objectIndex, objectIndex, estimatedHeight: estimate });
                continue;
            }

            const object = objects[objectIndex];
            if (column && group && (objectIndex === 0 || column.doCompare(objects[objectIndex - 1], object) !== 0)) {
                const key = group.getKey(object);
                const style = group.getStyle?.(key);
                result.push({
                    id: uniqueId('header:' + JSON.stringify([column.id, key])),
                    objectIndex,
                    estimatedHeight: 34,
                    header: { label: group.getName(key), icon: style?.icon, variant: headerVariant(style?.color) },
                });
            }
            result.push({ id: uniqueId('row:' + object.id), objectIndex, estimatedHeight: estimate });
        }
        return result;
    });

    let viewport: HTMLElement;
    let viewportHeight = 0;
    let observer: ResizeObserver;
    let observed = new Set<Element>();
    let apply = scroll.beginFrame();
    const query = computed(() => {
        const { sort, baseFilter, searchQuery, objectFetcher } = fetcher();
        return { sort, baseFilter, searchQuery, requiredFilter: objectFetcher.requiredFilter };
    });
    let previousQuery = query.value;
    let previousCount = fetcher().totalFilteredCount;
    let pendingAnchor: { id: string; objectIndex: number; count: number | null } | undefined;
    let destination: { objectIndex: number; offset: number } | undefined;
    let keepBottom = false;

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
            padding -= heights.get(items.value[i].id) ?? items.value[i].estimatedHeight;
        }

        // Keep overlapping nodes in place and recycle the ones leaving the window.
        const previous = layout.value.indices;
        const spare = previous.filter(({ index }) => index < start || index >= end);
        const indices = Array.from({ length: end - start }, (_, offset) => {
            const index = start + offset;
            const key = previous.find(row => row.index === index)?.key ?? spare.pop()?.key ?? String(nextKey++);
            return { index, key, item: items.value[index] };
        });
        layout.value = { indices, style: { height: scroll.totalHeight + 'px', paddingTop: Math.max(0, padding) + 'px' } };
        if (end > start && !fetcher().errorState) {
            const { objects, totalFilteredCount, limit } = fetcher();
            let lastIndex = items.value[end - 1].objectIndex;
            if (pendingAnchor && totalFilteredCount !== null) {
                // Allow for inserts and one page of churn, but never scan an entire
                // large result for a deleted row. Request only one more page at a time.
                const growth = Math.max(0, totalFilteredCount - (pendingAnchor.count ?? totalFilteredCount));
                const budget = Math.min(growth + limit, maxRecoveryPages * limit);
                const stop = Math.min(totalFilteredCount - 1, pendingAnchor.objectIndex + budget);
                if (objects.length > stop) {
                    pendingAnchor = undefined;
                } else {
                    lastIndex = Math.max(lastIndex, Math.min(stop, objects.length + limit - 1));
                }
            }
            fetcher().setVisible(items.value[start].objectIndex, lastIndex);
        }
        void nextTick(() => {
            const root = list.value?.$el;
            if (!root || indices !== layout.value.indices) {
                return;
            }
            const elements = new Set(root.querySelectorAll(':scope > [data-scroll-index]'));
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
            const index = Number(element.getAttribute('data-scroll-index'));
            const id = items.value[index]?.id;
            const height = element.getBoundingClientRect().height;
            if (id && height > 0 && heights.get(id) !== height) {
                measurements.set(id, height);
                heights.set(id, height);
            }
        }
        if (measurements.size) {
            apply({ measurements });
            if (keepBottom) {
                apply = scroll.beginFrame(scroll.totalHeight);
            }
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
            pendingAnchor = undefined;
            const visible = scroll.visible;
            const first = visible[0];
            destination = first?.id.startsWith('loading:')
                ? { objectIndex: items.value[first.index].objectIndex, offset: scroll.scrollTop - first.top }
                : undefined;
            // A temporary clamp during refresh is not a request to follow the end.
            keepBottom = fetcher().totalFilteredCount !== null
                && scroll.totalHeight - viewportHeight - scroll.scrollTop <= 0.5
                && visible.some(item => item.id.startsWith('loading:'));
            renderWindow();
        }
    }

    function reload() {
        const queryChanged = query.value !== previousQuery;
        previousQuery = query.value;
        if (queryChanged) {
            pendingAnchor = undefined;
            destination = undefined;
            keepBottom = false;
        }
        const atStart = !pendingAnchor && scroll.scrollTop === 0;
        const { objects, totalFilteredCount } = fetcher();
        const visible = scroll.visible;
        const first = visible[0];
        keepBottom = keepBottom && totalFilteredCount !== null && visible.some(item => item.id.startsWith('loading:'));
        // Intermediate pages can put a different row at the anchor's old position.
        // Keep applying the same frame until its original ID is available again.
        if (!atStart && !pendingAnchor && !keepBottom && first && !first.id.startsWith('loading:')) {
            const anchor = layout.value.indices.find(row => row.index === first.index);
            if (anchor && !queryChanged) {
                pendingAnchor = { id: first.id, objectIndex: anchor.item.objectIndex, count: previousCount };
            }
            apply = scroll.beginFrame();
        }
        previousCount = totalFilteredCount;
        if (totalFilteredCount !== null && objects.length >= totalFilteredCount) {
            pendingAnchor = undefined;
            const ids = new Set(items.value.map(item => item.id));
            for (const id of heights.keys()) {
                if (!ids.has(id)) {
                    heights.delete(id);
                }
            }
        } else if (pendingAnchor && items.value.some(item => item.id === pendingAnchor?.id)) {
            pendingAnchor = undefined;
        }
        viewportHeight = viewport.clientHeight || window.innerHeight;
        apply({ items: items.value, viewportHeight, measurements: heights });
        if (atStart) {
            apply = scroll.beginFrame(0);
            destination = undefined;
        } else if (keepBottom) {
            apply = scroll.beginFrame(scroll.totalHeight);
            destination = undefined;
        } else if (destination && destination.objectIndex < objects.length) {
            // A skeleton and its replacement have different IDs. New headings also
            // shift the row's layout index, so locate it by its object index once.
            let top = 0;
            for (const item of items.value) {
                if (!item.header && item.objectIndex === destination.objectIndex) {
                    apply = scroll.beginFrame(top + destination.offset);
                    break;
                }
                top += heights.get(item.id) ?? item.estimatedHeight;
            }
            destination = undefined;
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
