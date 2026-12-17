import { reportCaughtException } from '#errors/reportCaughtException';
import { useFeatureFlagComputed } from '#hooks/useFeatureFlag';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import type { SortItemDirection } from '@stamhoofd/structures';
import type { Ref, VNode } from 'vue';
import { computed, shallowRef, watch } from 'vue';
import type { Column } from '#tables/classes/Column';

export interface TableSlots<T> {
    'default'?: () => VNode[];
    'empty'?: () => VNode[];
    'list-row'?: (props: { row: T; columns: readonly Column<T, any>[] }) => VNode[];
}

export type TableViewMode = 'columns' | 'list';

export interface TableGrouping<T> {
    column: Column<T, any>;
    direction: SortItemDirection;
}

interface Preferences {
    mode?: TableViewMode;
    listColumnIds?: string[];
}

async function loadPreferences(key: string): Promise<Preferences> {
    const json = await Storage.keyValue.getItem(key);
    if (!json) {
        return {};
    }
    const data = JSON.parse(json);
    return {
        mode: data?.mode === 'columns' ? 'columns' : 'list',
        listColumnIds: Array.isArray(data?.listColumnIds) && data.listColumnIds.every((id: unknown) => typeof id === 'string') ? data.listColumnIds : undefined,
    };
}

/** Call before restoring column widths, order and visibility, with the original column definitions. */
export function useTableViewPreferences<T>(configurationId: string, columns: readonly Column<T, any>[], isMobile: Ref<boolean>, slots: TableSlots<T>) {
    const enabled = useFeatureFlagComputed('table-list-view');
    const key = 'table-view-preferences-' + configurationId;
    const defaults = columns.filter(column => column.enabled);
    const preferences = shallowRef<Preferences>();
    const selectedGroup = shallowRef<TableGrouping<T> | null>(null);
    const report = reportCaughtException('browser.components.table_view_preferences');

    watch(enabled, async (active, _, onCleanup) => {
        if (!active || preferences.value) {
            return;
        }
        let cancelled = false;
        onCleanup(() => cancelled = true);
        const loaded = await loadPreferences(key).catch((error: unknown) => {
            report(error);
            return {};
        });
        if (!cancelled) {
            preferences.value = loaded;
        }
    }, { immediate: true, flush: 'sync' });

    // null keeps the legacy mobile and desktop paths untouched.
    const mode = computed<TableViewMode | null>(() => {
        if (!enabled.value || !preferences.value) {
            return null;
        }
        if (isMobile.value) {
            return 'list';
        }
        return slots['list-row'] ? preferences.value.mode ?? 'list' : 'columns';
    });
    const listColumns = computed(() => {
        const ids = preferences.value?.listColumnIds;
        if (!ids) {
            return defaults;
        }
        const selected = columns.filter(column => ids.includes(column.id));
        return ids.length && !selected.length ? defaults : selected;
    });
    const grouping = computed(() => mode.value === 'list' ? selectedGroup.value : null);

    async function save(change: Preferences) {
        preferences.value = { ...preferences.value, ...change };
        try {
            await Storage.keyValue.setItem(key, JSON.stringify(preferences.value));
        } catch (error) {
            report(error);
        }
    }

    function setMode(value: TableViewMode) {
        if (mode.value && !isMobile.value && slots['list-row']) {
            void save({ mode: value });
        }
    }

    /** Only visibility is configurable. The row layout determines the order. */
    function setListColumns(value: readonly Column<T, any>[]) {
        if (mode.value === 'list') {
            void save({ listColumnIds: value.map(column => column.id) });
        }
    }

    function setGrouping(value: TableGrouping<T> | null) {
        if (mode.value === 'list' && (!value || value.column.group)) {
            selectedGroup.value = value;
        }
    }

    return { mode, setMode, listColumns, setListColumns, grouping, setGrouping };
}
