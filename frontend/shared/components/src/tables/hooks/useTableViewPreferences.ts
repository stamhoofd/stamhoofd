import { useAppContext } from '#context/appContext';
import { reportCaughtException } from '#errors/reportCaughtException';
import { useFeatureFlagComputed } from '#hooks/useFeatureFlag';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import { SortItemDirection } from '@stamhoofd/structures';
import type { Ref, VNode } from 'vue';
import { computed, shallowRef, watch } from 'vue';
import type { Column } from '#tables/classes/Column';

export interface TableSlots<T> {
    'default'?: () => VNode[];
    'empty'?: () => VNode[];
    /** Before the content of a row in the list view, such as the avatar of a person. */
    'list-row-left'?: (props: { row: T }) => VNode[];
}

export type TableViewMode = 'columns' | 'list';

export interface TableGrouping<T> {
    readonly column: Column<T, any>;
    readonly direction: SortItemDirection;
}

interface Preferences {
    mode: TableViewMode;
    listColumnIds?: string[];
}

// Multiple mounted instances may save the same preference through an asynchronous adapter.
const pendingWrites = new Map<string, Promise<void>>();

async function readPreference(key: string): Promise<unknown> {
    while (pendingWrites.has(key)) {
        await pendingWrites.get(key);
    }
    const json = await Storage.keyValue.getItem(key);
    return json ? JSON.parse(json) : undefined;
}

/**
 * Call before restoring column widths, order and visibility, with the original column definitions.
 */
export function useTableViewPreferences<T>(configurationId: string, columns: readonly Column<T, any>[], isMobile: Ref<boolean>, hasListRow: boolean, listConfigurationId = configurationId, isDefaultListField: (column: Column<T, any>) => boolean = column => column.enabled, defaultMode: TableViewMode = 'list', { defaultGroupColumn = null, isListAlwaysAvailable = false }: { defaultGroupColumn?: Column<T, any> | null; isListAlwaysAvailable?: boolean } = {}) {
    const hasFeatureFlag = useFeatureFlagComputed('table-list-view');
    // The admin app of Stamhoofd always has the list view. Organizations and other platforms still need the feature flag.
    const isStamhoofdAdmin = useAppContext() === 'admin' && STAMHOOFD.platformName.toLowerCase() === 'stamhoofd';
    const enabled = computed(() => isStamhoofdAdmin || isListAlwaysAvailable || hasFeatureFlag.value);
    // Separate keys prevent another open table instance from overwriting unrelated choices.
    const keys = {
        mode: 'table-view-mode-' + configurationId,
        listColumnIds: 'table-list-columns-' + listConfigurationId,
    };
    const collapsedKey = (columnId: string) => 'table-collapsed-' + JSON.stringify([configurationId, columnId]);
    const collapsed = shallowRef(new Map<string, readonly unknown[]>());
    const defaults = shallowRef(columns.filter(isDefaultListField));
    const preferences = shallowRef<Preferences>();
    const selectedGroup = shallowRef<TableGrouping<T> | null>(defaultGroupColumn ? Object.freeze({ column: defaultGroupColumn, direction: SortItemDirection.ASC }) : null);
    const report = reportCaughtException('browser.components.table_view_preferences');

    // Replacement field definitions can change grouping support. Visibility edits to
    // existing table columns must not change the default fields of the list.
    watch(() => [...columns], (fields) => {
        defaults.value = fields.filter(isDefaultListField);
        const current = selectedGroup.value;
        if (current) {
            const column = fields.find(field => field.id === current.column.id && field.group);
            selectedGroup.value = column ? Object.freeze({ column, direction: current.direction }) : null;
        }
    });

    watch([enabled, () => [...columns]], async ([active, fields], _, onCleanup) => {
        if (!active) {
            return;
        }
        const missing = fields.filter(column => hasListRow && column.group?.isValidKey && !collapsed.value.has(column.id));
        if (preferences.value && !missing.length) {
            return;
        }
        let cancelled = false;
        onCleanup(() => cancelled = true);
        const [desktopMode, ids, groups] = await Promise.all([
            preferences.value ? undefined : readPreference(keys.mode).catch(report),
            preferences.value ? undefined : readPreference(keys.listColumnIds).catch(report),
            Promise.all(missing.map(async (column) => {
                const saved = await readPreference(collapsedKey(column.id)).catch(report);
                const valid = Array.isArray(saved) ? saved.filter(key => column.group?.isValidKey?.(key)) : [];
                return [column.id, [...new Set(valid)]] as const;
            })),
        ]);
        if (!cancelled) {
            // A user may already have toggled a newly available group while storage was loading.
            collapsed.value = new Map([...groups, ...collapsed.value]);
            preferences.value ??= {
                mode: desktopMode === 'columns' || desktopMode === 'list' ? desktopMode : defaultMode,
                listColumnIds: Array.isArray(ids) && ids.every(id => typeof id === 'string') ? ids : undefined,
            };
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
        return hasListRow ? preferences.value.mode : 'columns';
    });
    const listColumns = computed<readonly Column<T, any>[]>(() => {
        const ids = preferences.value?.listColumnIds;
        if (!ids) {
            return defaults.value;
        }
        const selected = columns.filter(column => ids.includes(column.id));
        return ids.length && !selected.length ? defaults.value : selected;
    });
    const grouping = computed(() => mode.value === 'list' ? selectedGroup.value : null);
    const isDefaultGrouping = computed(() => mode.value !== 'list' || (grouping.value?.column.id ?? null) === (defaultGroupColumn?.id ?? null));

    const collapsedKeys = computed(() => grouping.value ? collapsed.value.get(grouping.value.column.id) ?? [] : []);

    function save(key: string, value: TableViewMode | readonly unknown[]) {
        const previous = pendingWrites.get(key) ?? Promise.resolve();
        const write = previous.then(() => Storage.keyValue.setItem(key, JSON.stringify(value))).catch(report);
        pendingWrites.set(key, write);
        void write.then(() => {
            if (pendingWrites.get(key) === write) {
                pendingWrites.delete(key);
            }
        });
    }

    function setMode(value: TableViewMode) {
        if (mode.value && !isMobile.value && hasListRow) {
            preferences.value = { ...preferences.value, mode: value };
            save(keys.mode, value);
        }
    }

    /** Only visibility is configurable. The row layout determines the order. */
    function setListColumns(value: readonly Column<T, any>[]) {
        if (mode.value === 'list' && preferences.value) {
            const listColumnIds = value.map(column => column.id);
            preferences.value = { mode: preferences.value.mode, listColumnIds };
            save(keys.listColumnIds, listColumnIds);
        }
    }

    function setGrouping(value: TableGrouping<T> | null) {
        if (mode.value !== 'list') {
            return;
        }
        if (!value) {
            selectedGroup.value = null;
            return;
        }
        const { column, direction } = value;
        if (column.group && columns.includes(column)) {
            selectedGroup.value = Object.freeze({ column, direction });
        }
    }

    function setCollapsed(key: unknown, closed: boolean) {
        const column = grouping.value?.column;
        if (!column || !column.group || (column.group.isValidKey && !column.group.isValidKey(key))) {
            return;
        }
        const current = collapsedKeys.value;
        if (current.includes(key) === closed) {
            return;
        }
        const next = closed ? [...current, key] : current.filter(value => value !== key);
        collapsed.value = new Map(collapsed.value).set(column.id, next);
        if (column.group.isValidKey) {
            save(collapsedKey(column.id), next);
        }
    }

    return { mode, setMode, listColumns, setListColumns, grouping, isDefaultGrouping, setGrouping, collapsedKeys, setCollapsed };
}
