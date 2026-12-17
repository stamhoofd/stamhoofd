<template>
    <ModernTableView
        class="preview-table"
        :class="{listing, 'hidden-sort': !sortVisible}"
        :title="$t('Bestellingen')"
        :column-configuration-id="configurationId"
        :table-object-fetcher="fetcher"
        :filter-builders="filters"
        :all-columns="columns"
        :default-sort-column="columns.find(column => column.id === settings.sort) ?? columns[0]"
        :default-sort-direction="settings.ascending ? SortItemDirection.ASC : SortItemDirection.DESC"
        :default-filter="newOnly ? { status: { $in: [statuses[0].name] } } : null"
        @change.capture="readColumnSelection"
        @click.capture="readColumnSelection"
    >
        <Teleport v-if="toolbar && !original" :to="toolbar">
            <div>
                <button type="button" class="button text" data-testid="display" @click="display">
                    <span class="icon sliders" />
                    <span class="hide-small">{{ $t('Weergave') }}</span>
                    <span v-if="settings.group && listing" class="icon dot primary" />
                </button>
            </div>
        </Teleport>
        <div v-if="listing" class="rows" :class="{'automatic-list': automatic, selecting: showChecks}">
            <template v-for="group of groups" :key="group.name">
                <GroupHeading v-if="group.name" v-model="collapsed[group.name]" :name="group.name" :status-style="group.style" :count="loading ? null : group.count ?? group.rows.length" />
                <template v-if="!collapsed[group.name]">
                    <div v-for="order of group.rows" :key="order.id" :data-id="order.id" class="preview-row" :class="{selected: selected[order.id]}" @click="clickRow($event, order)" @contextmenu.prevent="context($event, order)">
                        <Checkbox v-if="showChecks" :model-value="selected[order.id]" class="check" @update:model-value="select(order, $event)" />
                        <div v-if="loading" class="skeleton">
                            <span v-for="width of [160, 220, 100]" :key="width" class="placeholder-skeleton" :style="{width: width+'px'}" />
                        </div>
                        <TableDefaultListRow v-else-if="automatic" :columns="automaticColumns" :order="order" />
                        <OrderListRow v-else :order="order" :show="settings.list" />
                    </div>
                </template>
            </template>
        </div>
    </ModernTableView>
</template>

<script lang="ts" setup>
import { GroupUIFilterBuilder } from '#filters/GroupUIFilter.ts';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from '#filters/MultipleChoiceUIFilter.ts';
import type { UIFilterBuilders } from '#filters/UIFilter.ts';
import Checkbox from '#inputs/Checkbox.vue';
import { Column } from '#tables/classes/Column.ts';
import { useTableObjectFetcher } from '#tables/classes/TableObjectFetcher.ts';
import ModernTableView from '#tables/ModernTableView.vue';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import { Formatter } from '@stamhoofd/utility';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { baseInMemoryFilterCompilers, compileToInMemoryFilter, createInMemoryFilterCompiler, FilterWrapperMarker, OrderStatusHelper, SortItemDirection } from '@stamhoofd/structures';
import { computed, nextTick, onBeforeUnmount, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import TableDefaultListRow from './TableDefaultListRow.vue';
import OrderListRow from './OrderListRow.vue';
import { automaticFields, fields, orders, statuses as orderStatuses } from './orders';
import type { PreviewOptions, PreviewOrder, Settings, Visibility } from './orders';

import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import { useDeviceWidth } from '#hooks/useDeviceWidth.ts';
import { ContextMenu, ContextMenuItem } from '#overlays/ContextMenu.ts';
import { usePositionableSheet } from '#tables/usePositionableSheet.ts';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import GroupHeading from './GroupHeading.vue';

const props = defineProps<PreviewOptions>();
const statuses = orderStatuses.map(status => props.automatic || props.original ? { ...status, name: OrderStatusHelper.getName(status.status) } : status);
const fixtures = computed(() => (props.data ?? orders).map(order => ({
    ...order,
    status: statuses.find(status => status.status === order.status.status)!,
})));
// Keep saved column widths and sort order local to each preview run.
const configurationId = 'preview-orders-' + crypto.randomUUID();
onUnmounted(async () => {
    await Storage.keyValue.removeItem('column-configuration-' + configurationId);
});
const all: Visibility = { id: true, due: true, amount: true, items: true, note: true, status: true, time: true, place: true };
const settings = reactive<Settings>({
    layout: 'list',
    group: props.neutral ? 'place' : props.grouped ? 'status' : '',
    reverse: props.reverse,
    sort: props.automatic || props.original ? 'name' : 'id',
    ascending: props.automatic || props.original,
    columns: { ...all },
    list: { ...all },
});
const width = useDeviceWidth();
const listing = computed(() => !props.original && (width.value < 600 || (!props.automatic && settings.layout === 'list')));
const collapsed = ref<Record<string, boolean>>(Object.fromEntries(statuses.map(status => [status.name, !!props.counts])));

// Keep the first fully visible example anchored while the fixture changes above it.
watch(() => props.data, async () => {
    const main = toolbar.value?.closest('main');
    if (!main?.scrollTop) {
        return;
    }
    const anchor = Array.from(main.querySelectorAll('.preview-row')).find(row => row.getBoundingClientRect().top >= main.getBoundingClientRect().top);
    if (anchor) {
        const y = anchor.getBoundingClientRect().top;
        await nextTick();
        main.scrollTop += anchor.getBoundingClientRect().top - y;
    }
}, { deep: true });
const { presentPositionableSheet } = usePositionableSheet();
async function display(event: MouseEvent) {
    await presentPositionableSheet(event, {
        components: [new ComponentWithProperties(NavigationController, {
            root: AsyncComponent(() => import('./DisplaySheet.vue'), { settings, automatic: props.automatic }),
        })],
    });
}
async function context(event: MouseEvent, order: PreviewOrder) {
    const menu = new ContextMenu([[
        new ContextMenuItem({
            name: selected.value[order.id] ? $t('Deselecteren') : $t('Selecteren'),
            action: () => select(order, !selected.value[order.id]),
        }),
    ]]);
    await menu.show({ clickEvent: event });
}

function selectionMenu(event: MouseEvent) {
    if (props.original) {
        return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    const menu = new ContextMenu([[
        new ContextMenuItem({
            name: $t('Alles selecteren'),
            action: () => {
                resetRange();
                for (const order of matching.value) {
                    selected.value[order.id] = true;
                }
            },
        }),
        new ContextMenuItem({
            name: $t('Alles deselecteren'),
            action: () => {
                resetRange();
                selected.value = {};
            },
        }),
    ]]);
    void menu.show({ button: event.currentTarget as HTMLElement, xPlacement: 'left' });
}

let more: HTMLElement | null = null;
onBeforeUnmount(() => {
    more?.removeEventListener('click', selectionMenu, true);
    more?.removeEventListener('contextmenu', selectionMenu, true);
});
const toolbar = ref<HTMLElement | null>(null);
onMounted(() => {
    more = document.querySelector('.preview-table [data-testid="more-button"]');
    more?.addEventListener('click', selectionMenu, true);
    more?.addEventListener('contextmenu', selectionMenu, true);
    toolbar.value = document.querySelector('.preview-table .input-with-buttons');
});
const selected = ref<Record<string, boolean>>({});
const showChecks = computed(() => !props.automatic || Object.values(selected.value).some(Boolean));
const filters: UIFilterBuilders = [
    new MultipleChoiceFilterBuilder({
        name: $t('Status'),
        options: statuses.map(s => new MultipleChoiceUIFilterOption(s.name, s.name)),
        wrapper: { status: { $in: FilterWrapperMarker } },
    }),
];
filters.unshift(new GroupUIFilterBuilder({ builders: filters }));
const availableFields = props.automatic || props.original ? automaticFields : fields;
const values: Record<keyof Visibility, (order: PreviewOrder) => string> = {
    id: row => '#' + row.id,
    due: row => row.due ? Formatter.price(row.due, { removeZeroDecimals: false }) : $t('Betaald'),
    amount: row => Formatter.price(row.amount, { removeZeroDecimals: false }),
    items: row => row.items.join(', '),
    note: row => row.note ?? '',
    status: row => row.status.name,
    time: row => row.time,
    place: row => row.place,
};
const columns = [
    new Column<PreviewOrder, string>({ id: 'name', name: $t('Naam'), getValue: row => row.name, grow: true, minimumWidth: 160 }),
    ...availableFields.map(field => new Column<PreviewOrder, string>({
        id: field.key,
        name: field.title,
        index: props.amountFirst && field.key === 'amount' ? 0 : 100,
        allowSorting: field.key === 'id' || field.key === 'amount',
        getValue: values[field.key],
        getStyleForObject: field.key === 'status' && !props.original ? row => row.status.color : undefined,
        minimumWidth: 130,
    })),
];
for (const [index, field] of availableFields.entries()) {
    const column = reactive(columns[index + 1]);
    watch(() => column.enabled, enabled => settings.columns[field.key] = enabled, { flush: 'sync' });
    watch(() => settings.columns[field.key], enabled => column.enabled = enabled, { flush: 'sync' });
}
const automaticColumns = computed(() => columns.filter((_, index) => !index || settings.list[availableFields[index - 1].key]));

const compilers = new Map([...baseInMemoryFilterCompilers, ['status', createInMemoryFilterCompiler('status.name')] as const]);
function findOrders(search: string | null, filter: StamhoofdFilter | null) {
    const matches = filter ? compileToInMemoryFilter(filter, compilers) : () => true;
    const query = search?.toLowerCase() ?? '';
    return fixtures.value
        .filter(order => order.name.toLowerCase().includes(query) && matches(order))
        .sort((a, b) => {
            if (props.automatic || props.original) {
                return settings.ascending ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name);
            }
            const result = settings.sort === 'name' ? a.name.localeCompare(b.name) : Number(a[settings.sort]) - Number(b[settings.sort]);
            return result * (settings.ascending ? 1 : -1) || Number(b.id) - Number(a.id);
        });
}
const fetcher = useTableObjectFetcher<PreviewOrder>({
    fetch: async (request) => {
        const rows = findOrders(request.search, request.filter);
        if (!props.counts || !rows.length) {
            return { results: rows };
        }
        // The large, collapsed groups only need the first page in the underlying table.
        return { results: Array.from({ length: request.limit }, (_, index) => ({ ...rows[index % rows.length], id: String(index) })) };
    },
    fetchCount: async request => props.counts?.reduce((total, count) => total + count, 0) ?? findOrders(request.search, request.filter).length,
});
watch(() => fetcher.sort[0], (sort) => {
    if (sort && (sort.key === 'name' || sort.key === 'id' || sort.key === 'amount')) {
        settings.sort = sort.key;
        settings.ascending = sort.order === SortItemDirection.ASC;
    }
}, { flush: 'sync' });

// The existing table exposes sorting through its headers, not through a v-model.
const sortVisible = computed(() => settings.sort === 'name' || settings.columns[settings.sort]);
watch([() => settings.sort, () => settings.ascending, listing, sortVisible], ([key, ascending]) => {
    const current = fetcher.sort[0];
    const title = columns.find(column => column.id === key)?.name;
    const buttons = toolbar.value?.closest('main')?.querySelectorAll<HTMLButtonElement>('.table-head .columns > div > button:first-child');
    const button = Array.from(buttons ?? []).find(element => element.textContent?.trim() === title);
    if (!button || !current) {
        fetcher.reset();
        return;
    }
    const clicks = Number(key !== current.key) + Number(ascending !== (current.order === SortItemDirection.ASC));
    for (let i = 0; i < clicks; i++) {
        button.dispatchEvent(new MouseEvent('mouseup', { button: 0 }));
    }
}, { flush: 'post' });
const matching = computed(() => findOrders(fetcher.searchQuery, fetcher.filter));
const groups = computed(() => {
    const rows = matching.value;
    const key = settings.group;
    const names = key === 'status' ? statuses.map(status => status.name) : key === 'place' ? [...new Set(rows.map(order => order.place))].sort() : [''];
    return (settings.reverse ? names.reverse() : names).map(name => ({
        name,
        style: statuses.find(status => status.name === name),
        count: key === 'status' ? props.counts?.[statuses.findIndex(status => status.name === name)] : undefined,
        rows: rows.filter(order => !key || (key === 'status' ? order.status.name : order.place) === name),
    })).filter(group => group.rows.length);
});

let lastId: string | undefined;
let beforeRange: Record<string, boolean> | undefined;
function resetRange() {
    lastId = undefined;
    beforeRange = undefined;
}
watch([matching, listing, collapsed], resetRange, { deep: true });
function select(order: PreviewOrder, value: boolean) {
    selected.value[order.id] = value;
    lastId = order.id;
    beforeRange = undefined;
}

function clickRow(event: MouseEvent, order: PreviewOrder) {
    if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        select(order, !selected.value[order.id]);
    } else if (event.shiftKey) {
        event.preventDefault();
        selectRange(order);
    } else if (!(event.target instanceof Element && event.target.closest('.checkbox'))) {
        select(order, !selected.value[order.id]);
    }
}

function selectRange(order: PreviewOrder) {
    const rows = groups.value.flatMap(group => collapsed.value[group.name] ? [] : group.rows);
    const start = rows.findIndex(row => row.id === lastId);
    const end = rows.findIndex(row => row.id === order.id);
    if (start < 0) {
        select(order, !selected.value[order.id]);
        return;
    }
    beforeRange ??= { ...selected.value };
    selected.value = { ...beforeRange };
    for (const row of rows.slice(Math.min(start, end), Math.max(start, end) + 1)) {
        selected.value[row.id] = selected.value[rows[start].id];
    }
}

// ModernTableView owns its checkboxes and has no public selection model.
// Bridge the six visible fixture rows through their existing controls.
function columnChecks() {
    return toolbar.value?.closest('main')?.querySelectorAll<HTMLInputElement>('.table-row .selection-column input');
}

function readColumnSelection() {
    if (listing.value || props.original) {
        return;
    }
    void nextTick(() => {
        columnChecks()?.forEach((input, index) => {
            const row = fetcher.objects[index];
            if (row) {
                selected.value[row.id] = input.checked;
            }
        });
    });
}

watch([listing, selected, () => fetcher.objects.length], () => {
    if (listing.value || props.original) {
        return;
    }
    columnChecks()?.forEach((input, index) => {
        const row = fetcher.objects[index];
        if (row && input.checked !== !!selected.value[row.id]) {
            input.click();
        }
    });
}, { deep: true, flush: 'post' });
</script>

<style lang="scss">
@use '@stamhoofd/scss/base/variables' as *;

@use '@stamhoofd/scss/base/text-styles' as *;

.preview-table.hidden-sort .sort-arrow {
    visibility: hidden;
}

.preview-table.listing {
    .placeholder-skeleton {
        @extend %style-placeholder-skeleton;
    }

    .skeleton {
        display: grid;
        gap: 8px;
    }

    .preview-row.open-context-menu {
        background: $color-primary-background;
        outline: 1px solid $color-primary;
    }

    .preview-row.selected:has(+ .selected) {
        border-bottom-left-radius: 0;
        border-bottom-right-radius: 0;
    }

    .selected + .preview-row.selected {
        border-top-left-radius: 0;
        border-top-right-radius: 0;
    }

    // ModernTableView measures its column widths even when the preview opens as a list.
    .table-with-columns {
        position: absolute;
        inset: 0;
        height: 0;
        overflow: hidden;
        visibility: hidden;
    }

    > main > .container {
        display: flex;
        flex-direction: column;
    }

    .rows {
        order: 1;
        margin-top: 12px;
    }

    .rows.automatic-list {
        margin-top: 10px;
        margin-right: calc(-1 * var(--st-horizontal-padding, 40px));

        .preview-row {
            padding-inline: 0;
            border-block: $border-width-thin solid transparent;
            border-top-color: $color-border;
            border-radius: 0;
            grid-template-columns: minmax(0, 1fr);
        }

        &.selecting .preview-row {
            grid-template-columns: 40px minmax(0, 1fr);
        }
    }

    .preview-row {
        display: grid;
        grid-template-columns: 32px minmax(0, 1fr);
        border-radius: 8px;
        padding: 10px 8px;

        &:hover:not(.open-context-menu, .selected) {
            background: $color-background-shade;
        }

        &.selected {
            background: $color-primary-background;
        }
    }

    .check {
        zoom: 0.8;
    }
}
</style>
