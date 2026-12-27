import { SortItemDirection } from '@stamhoofd/structures';
import { useWebEnvironment } from '@stamhoofd/web-environment/WebEnvironment';
import { computed, nextTick, onBeforeUnmount, onMounted, type Ref, shallowRef, watch } from 'vue';
import type { TableObjectFetcher } from '../classes/TableObjectFetcher';
import type { TableGrouping } from './useTableViewPreferences';
import { TableScroll, type TableScrollItem } from '../classes/TableScroll';
import type { TableListable } from '../useTableSelection';
import { useTableGroupCounts } from './useTableGroupCounts';

const headingHeight = 34;
// Rows have their own space around them, but the headings of collapsed groups would touch each other.
const collapsedGroupGap = 6;
const overscan = 3;
/** Rows are never lower than a heading, so this many always fill the viewport. */
const rowsToFill = (viewportHeight: number) => Math.ceil(viewportHeight / headingHeight);
const maxRecoveryPages = 5;

type VirtualKeyboard = EventTarget & { boundingRect: DOMRectReadOnly };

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

type ListItem<Value> = TableScrollItem & {
    objectIndex: number;
    /** A row from before the last toggle, while the page that replaces it loads. */
    previous?: Value;
    header?: {
        groupKey: unknown;
        /** Space below the heading. Part of the height of the item, so the scroll positions include it. */
        gap: number;
        props: { label: string; icon?: string; variant: ReturnType<typeof headerVariant> };
    };
};

export function useTableListScroll<Value extends TableListable>(
    list: Readonly<Ref<{ $el: HTMLElement } | null>>,
    fetcher: () => TableObjectFetcher<Value>,
    grouping: () => TableGrouping<Value> | null | undefined,
    collapsedKeys: () => readonly unknown[] | undefined,
    /** The height of a row until it is measured. */
    estimate: number,
) {
    const scroll = new TableScroll([], 0);
    const { isNative } = useWebEnvironment();
    const { groupCounts, emptyGroups, requestGroupCount, clearGroupCounts } = useTableGroupCounts(fetcher, grouping);
    const heights = new Map<string, number>();
    const layout = shallowRef({
        indices: [] as { index: number; key: string; item: ListItem<Value> }[],
        style: { height: '0px', paddingTop: '0px' },
    });
    let nextKey = 0;
    const items = computed(() => {
        const { objects, visibleCount, errorState, pendingGroup } = fetcher();
        const column = grouping()?.column;
        const group = column?.group;
        const pending = errorState ? null : pendingGroup;
        const isCollapsed = (key: unknown) => !!collapsedKeys()?.includes(key);
        let previous = pending?.previous ?? [];
        if (pending && group) {
            const remaining = previous.filter(row => !isCollapsed(group.getKey(row)));
            // Without enough rows to fill the viewport, keep the collapsed rows a little longer instead of showing skeletons.
            if (pending.isComplete || remaining.length >= rowsToFill(viewportHeight)) {
                previous = remaining;
            }
        }
        const rows = previous.length ? [...objects, ...previous] : objects;
        const loaded = rows.length;
        let count = loaded;
        if (!errorState && !pending?.isComplete) {
            count = Math.max(loaded, visibleCount ?? loaded + 20);
        }
        const result: ListItem<Value>[] = [];
        // Pages can overlap. Keep the first occurrence stable as later pages arrive.
        const occurrences = new Map<string, number>();
        function uniqueId(id: string) {
            const occurrence = occurrences.get(id) ?? 0;
            occurrences.set(id, occurrence + 1);
            return occurrence + ':' + id;
        }

        // Collapsed groups have no rows, and opened groups have none until they are loaded.
        const withoutRows = (collapsedKeys() ?? []).filter(key => !emptyGroups.has(key));
        if (pending) {
            withoutRows.push(...pending.keys.filter(key => !isCollapsed(key)));
        }
        const direction = grouping()?.direction === SortItemDirection.DESC ? -1 : 1;
        const compare = (a: unknown, b: unknown) => direction * (column?.compare?.(a, b) ?? 0);
        withoutRows.sort(compare);
        let cursor = 0;

        function addHeading(key: unknown, objectIndex: number) {
            if (!column || !group) {
                return;
            }
            const style = group.getStyle?.(key);
            const gap = isCollapsed(key) ? collapsedGroupGap : 0;
            result.push({
                id: uniqueId('header:' + JSON.stringify([column.id, key])),
                objectIndex,
                estimatedHeight: headingHeight + gap,
                header: {
                    groupKey: key,
                    gap,
                    props: { label: group.getName(key), icon: style?.icon, variant: headerVariant(style?.color) },
                },
            });
        }

        function addGroup(key: unknown, objectIndex: number) {
            while (cursor < withoutRows.length && compare(withoutRows[cursor], key) < 0) {
                addHeading(withoutRows[cursor++], objectIndex);
            }
            if (cursor < withoutRows.length && withoutRows[cursor] === key) {
                cursor++;
            }
            addHeading(key, objectIndex);
        }

        for (let objectIndex = 0; objectIndex < count; objectIndex++) {
            if (objectIndex >= loaded) {
                // The clicked group still starts here while its replacement page loads.
                if (pending && objectIndex === loaded && withoutRows.indexOf(pending.key) >= cursor) {
                    addGroup(pending.key, objectIndex);
                }
                result.push({ id: 'loading:' + objectIndex, objectIndex, estimatedHeight: estimate });
                continue;
            }

            const object = rows[objectIndex];
            if (column && group && (objectIndex === 0 || column.doCompare(rows[objectIndex - 1], object) !== 0)) {
                addGroup(group.getKey(object), objectIndex);
            }
            result.push({
                id: uniqueId('row:' + object.id),
                objectIndex,
                estimatedHeight: estimate,
                previous: objectIndex >= objects.length ? object : undefined,
            });
        }
        // Only the final page can establish which collapsed groups follow all rows.
        if (loaded >= count && !errorState) {
            while (cursor < withoutRows.length) {
                addHeading(withoutRows[cursor++], Math.max(0, loaded - 1));
            }
        }
        return result;
    });

    let viewport: HTMLElement;
    const headers: Element[] = [];
    let tabBar: Element | null = null;
    let keyboard: VirtualKeyboard | undefined;
    let viewportHeight = 0;
    let observer: ResizeObserver;
    let intersections: IntersectionObserver | undefined;
    let observed = new Set<Element>();
    let apply = scroll.beginFrame();
    const query = computed(() => {
        const { sort, baseFilter, searchQuery, objectFetcher } = fetcher();
        return { sort, baseFilter, searchQuery, requiredFilter: objectFetcher.requiredFilter };
    });
    let previousQuery = query.value;
    let previousCount = fetcher().visibleCount;
    let pendingAnchor: { id: string; objectIndex: number; count: number | null } | undefined;
    let destination: { objectIndex: number; offset: number } | undefined;
    let keepBottom = false;

    // The header and the retry button share the viewport with the list.
    function listOffset(root: HTMLElement) {
        return Math.max(0, Math.min(viewportOffset(root), scroll.totalHeight - viewport.clientHeight));
    }

    /** Goes past the end of the list if the viewport shows the space below it, such as the one behind the tab bar. */
    function viewportOffset(root: HTMLElement) {
        return viewport.getBoundingClientRect().top + viewport.clientTop - root.getBoundingClientRect().top;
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
        let height = scroll.totalHeight;
        // The viewport can have scrolled part of the table header away even
        // when the first row is still at list offset zero.
        if (scroll.hasPinnedItem && viewport.scrollTop > 0 && height < viewportHeight) {
            const listTop = list.value!.$el.getBoundingClientRect().top - viewport.getBoundingClientRect().top - viewport.clientTop;
            height = Math.max(height, viewportHeight - listTop);
        }
        layout.value = { indices, style: { height: height + 'px', paddingTop: Math.max(0, padding) + 'px' } };
        if (end > start && !fetcher().errorState) {
            const { objects, visibleCount, limit, pendingGroup } = fetcher();
            let lastIndex = items.value[end - 1].objectIndex;
            if (pendingGroup) {
                // The rows of an opened group aren't in the list yet. Load enough of them to fill the viewport at once.
                lastIndex = Math.max(lastIndex, pendingGroup.start + rowsToFill(viewportHeight));
            }
            if (pendingAnchor && visibleCount !== null) {
                // Allow for inserts and one page of churn, but never scan an entire
                // large result for a deleted row. Request only one more page at a time.
                const growth = Math.max(0, visibleCount - (pendingAnchor.count ?? visibleCount));
                const budget = Math.min(growth + limit, maxRecoveryPages * limit);
                const stop = Math.min(visibleCount - 1, pendingAnchor.objectIndex + budget);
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

    function groupViewport() {
        const visual = window.visualViewport;
        const tab = tabBar?.getBoundingClientRect();
        const overlay = keyboard?.boundingRect;
        // Use the native height only when the keyboard's position is unknown.
        const nativeHeight = isNative && !overlay?.height ? parseFloat(document.documentElement.style.getPropertyValue('--keyboard-height')) || 0 : 0;
        return {
            left: visual?.offsetLeft ?? 0,
            right: visual ? visual.offsetLeft + visual.width : window.innerWidth,
            top: Math.max(visual?.offsetTop ?? 0, ...headers.map(header => header.getBoundingClientRect().bottom)),
            bottom: Math.min(
                window.innerHeight - nativeHeight,
                visual ? visual.offsetTop + visual.height : Infinity,
                tab?.height ? tab.top : Infinity,
            ),
            overlay,
        };
    }

    function isGroupVisible(rect: DOMRectReadOnly, bounds: ReturnType<typeof groupViewport>) {
        const left = Math.max(rect.left, bounds.left);
        const right = Math.min(rect.right, bounds.right);
        const top = Math.max(rect.top, bounds.top);
        const bottom = Math.min(rect.bottom, bounds.bottom);
        if (left >= right || top >= bottom) {
            return false;
        }
        // A floating keyboard can cover just part of the visible heading.
        const { overlay } = bounds;
        return !overlay || left < overlay.left || right > overlay.right || top < overlay.top || bottom > overlay.bottom;
    }

    function heading(element: Element) {
        return items.value[Number(element.getAttribute('data-scroll-index'))]?.header;
    }

    function measureGroups() {
        if (!intersections) {
            return;
        }
        // A recycled element can represent a different group at the same position.
        // Discard queued entries and request fresh intersections for outstanding headings.
        intersections.disconnect();
        intersections.takeRecords();
        for (const element of observed) {
            const header = heading(element);
            if (header && !groupCounts.has(header.groupKey)) {
                intersections.observe(element);
            }
        }
    }

    function observeGroupViewport(onCleanup: (cleanup: () => void) => void) {
        intersections = new IntersectionObserver((entries, source) => {
            if (source !== intersections) {
                return;
            }
            const bounds = groupViewport();
            for (const { target, intersectionRect } of entries) {
                if (!target.isConnected || !isGroupVisible(intersectionRect, bounds)) {
                    continue;
                }
                const header = heading(target);
                if (header) {
                    source.unobserve(target);
                    void requestGroupCount(header.groupKey);
                }
            }
        }, {
            root: document,
            // Touching the clipping edge can already be reported as intersecting.
            threshold: [Number.EPSILON, 1],
        });
        onCleanup(() => {
            intersections?.disconnect();
            intersections = undefined;
        });

        const controller = new AbortController();
        const options = { signal: controller.signal, passive: true };
        onCleanup(() => controller.abort());
        // An ancestor can move a heading past a fixed overlay without changing its intersection ratio.
        for (let ancestor = viewport.parentElement; ancestor; ancestor = ancestor.parentElement) {
            ancestor.addEventListener('scroll', measureGroups, options);
        }
        window.addEventListener('resize', measureGroups, options);
        window.visualViewport?.addEventListener('resize', measureGroups, options);
        window.visualViewport?.addEventListener('scroll', measureGroups, options);
        keyboard = (navigator as Navigator & { virtualKeyboard?: VirtualKeyboard }).virtualKeyboard;
        keyboard?.addEventListener('geometrychange', measureGroups, options);
        if (isNative) {
            const style = new MutationObserver(measureGroups);
            style.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
            onCleanup(() => style.disconnect());
        }

        // TabBarController mounts a fixed footer on small screens and slides it out
        // when a view takes over the bottom of the screen with its own toolbar.
        const tabs = viewport.closest('.tab-bar-controller');
        if (tabs) {
            function setTabBar(next: Element | null) {
                if (tabBar === next) {
                    return;
                }
                if (tabBar) {
                    observer.unobserve(tabBar);
                    tabBar.removeEventListener('transitionend', measureGroups);
                }
                tabBar = next;
                if (tabBar) {
                    observer.observe(tabBar, { box: 'border-box' });
                    tabBar.addEventListener('transitionend', measureGroups, options);
                }
            }
            setTabBar(tabs.querySelector(':scope > footer'));
            const children = new MutationObserver(() => {
                setTabBar(tabs.querySelector(':scope > footer'));
                measureGroups();
            });
            children.observe(tabs, { childList: true });
            onCleanup(() => {
                children.disconnect();
                setTabBar(null);
            });
        }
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
            return;
        }
        measureGroups();
    }

    function onScroll() {
        const root = list.value?.$el;
        if (!root) {
            return;
        }
        const offset = listOffset(root);
        const distance = Math.abs(offset - scroll.scrollTop);
        const isLoadingCount = fetcher().visibleCount === null;
        if (pendingAnchor && isLoadingCount && scroll.isTooShort && distance > 0.5 && distance < viewportHeight) {
            // The list is only a few loading rows high now. Scroll from the row the user was looking at once it is back.
            scroll.moveFrame(offset);
            renderWindow();
        } else if (distance > 0.5) {
            apply = scroll.beginFrame(offset);
            pendingAnchor = undefined;
            const visible = scroll.visible;
            const first = visible[0];
            destination = first?.id.startsWith('loading:')
                ? { objectIndex: items.value[first.index].objectIndex, offset: scroll.scrollTop - first.top }
                : undefined;
            // A temporary clamp during refresh is not a request to follow the end.
            keepBottom = fetcher().visibleCount !== null
                && scroll.totalHeight - viewportHeight - scroll.scrollTop <= 0.5
                && visible.some(item => item.id.startsWith('loading:'));
            renderWindow();
        } else if (scroll.hasPinnedItem && scroll.totalHeight < viewportHeight) {
            renderWindow();
        } else if (grouping()) {
            // While the table header scrolls out, listOffset can still be clamped to zero.
            measureGroups();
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
        const { objects, visibleCount } = fetcher();
        const visible = scroll.visible;
        const first = visible[0];
        keepBottom = keepBottom && visibleCount !== null && visible.some(item => item.id.startsWith('loading:'));
        // Intermediate pages can put a different row at the anchor's old position.
        // Keep applying the same frame until its original ID is available again.
        if (!atStart && !pendingAnchor && !keepBottom && first && !first.id.startsWith('loading:')) {
            const anchor = layout.value.indices.find(row => row.index === first.index);
            if (anchor && !queryChanged) {
                pendingAnchor = { id: first.id, objectIndex: anchor.item.objectIndex, count: previousCount };
            }
            apply = scroll.beginFrame();
        }
        previousCount = visibleCount;
        if (visibleCount !== null && objects.length >= visibleCount) {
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
        // The search controls are inside main. STNavigationBar overlays it from a zero-height sibling.
        const bar = viewport.previousElementSibling?.querySelector(':scope > .st-navigation-bar');
        if (bar) {
            headers.push(bar);
        }
        if (root.previousElementSibling) {
            headers.push(root.previousElementSibling);
        }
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
        watch(grouping, (group, _, onCleanup) => {
            if (!group) {
                return;
            }
            observeGroupViewport(onCleanup);
            for (const header of headers) {
                observer.observe(header, { box: 'border-box' });
                onCleanup(() => observer.unobserve(header));
            }
            // A required filter can change without a reset or any new rows to measure.
            const stop = watch(() => fetcher().objectFetcher.requiredFilter, () => {
                clearGroupCounts();
                void nextTick(() => {
                    if (list.value) {
                        measureGroups();
                    }
                });
            }, { deep: true, flush: 'sync' });
            onCleanup(stop);
        }, { immediate: true });
        viewport.addEventListener('scroll', onScroll, { passive: true });
        watch(items, reload, { immediate: true });
    });

    onBeforeUnmount(() => {
        observer.disconnect();
        viewport.removeEventListener('scroll', onScroll);
    });

    function anchorGroup(id: string) {
        const root = list.value?.$el;
        const row = layout.value.indices.find(row => row.item.id === id);
        if (!root || !row) {
            return;
        }
        pendingAnchor = { id, objectIndex: row.item.objectIndex, count: null };
        destination = undefined;
        keepBottom = false;
        apply = scroll.beginFrame(Math.max(0, viewportOffset(root)), id);
    }

    return { layout, groupCounts, anchorGroup };
}
