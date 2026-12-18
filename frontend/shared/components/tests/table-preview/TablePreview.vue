<template>
    <ModernTableView
        class="preview-table"
        :actions="actions"
        :class="{listing, spaghetti: spaghetti || members, members, 'hidden-sort': !sortVisible}"
        :title="members ? $t('Leden') : $t('Bestellingen')"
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
        <Teleport v-if="left && (spaghetti || members)" :to="left">
            <BackButton><span class="hide-small">Spaghettiavond</span></BackButton>
        </Teleport>
        <Teleport v-if="toolbar && !original" :to="toolbar">
            <div>
                <button type="button" class="button text" data-testid="display" @click="display">
                    <span class="icon sliders" />
                    <span class="hide-small">{{ $t('Weergave') }}</span>
                    <span v-if="settings.group && listing && width >= 600" class="icon dot primary" />
                </button>
            </div>
        </Teleport>
        <div v-if="listing" class="rows" :class="{'automatic-list': automatic, selecting: showChecks}">
            <template v-for="group of groups" :key="group.name">
                <GroupHeading v-if="group.name" v-model="collapsed[group.name]" :name="group.name" :status-style="group.style" :count="loading ? null : group.count ?? group.rows.length" />
                <template v-if="!collapsed[group.name]">
                    <div v-for="order of group.rows" :key="order.id" :data-id="order.id" class="preview-row" v-long-press="() => startTouchSelection(order)" @touchend="endTouch" :class="{selected: selected[order.id]}" @click="clickRow($event, order)" @contextmenu.prevent="width < 600 && !showChecks ? select(order, true) : context($event, order)">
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
import BackButton from '#navigation/BackButton.vue';
import { AsyncTableAction } from '#tables/classes/TableAction.ts';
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
import { automaticFields, fields, memberFields, memberRows, orders, paymentMethod, statuses as orderStatuses } from './orders';
import type { PreviewOptions, PreviewOrder, Settings, Visibility } from './orders';

import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import { useDeviceWidth } from '#hooks/useDeviceWidth.ts';
import { ContextMenu, ContextMenuItem } from '#overlays/ContextMenu.ts';
import { usePositionableSheet } from '#tables/usePositionableSheet.ts';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import GroupHeading from './GroupHeading.vue';

const props = defineProps<PreviewOptions>();
const statuses = orderStatuses.map(status => props.automatic || props.original ? { ...status, name: OrderStatusHelper.getName(status.status) } : status);
const fixtures = computed(() => (props.members ? memberRows : props.data ?? orders).map(order => ({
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
    sort: !props.members && (props.automatic || props.original) ? 'name' : 'id',
    ascending: props.automatic || props.original,
    columns: { ...all },
    list: { ...all, payment: false, email: false, phone: false, date: false, ...props.visible },
});
const width = useDeviceWidth();
const actions = computed(() => {
    if (!props.spaghetti && !props.members) {
        return [];
    }
    const items = [
        { name: $t('Exporteren'), icon: 'download' },
        { name: $t('E-mailen'), icon: 'email' },
        { name: $t('Toevoegen'), icon: 'add' },
    ];
    // These controls provide navigation context without performing external actions.
    return items.slice(width.value < 600 ? 2 : 0).map(action => new AsyncTableAction<PreviewOrder>({
        ...action,
        needsSelection: false,
        handler: () => {},
    }));
});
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
            root: AsyncComponent(() => import('./DisplaySheet.vue'), { settings, automatic: props.automatic, spaghetti: props.spaghetti, members: props.members }),
        })],
    });
}
async function context(event: MouseEvent, order: PreviewOrder) {
    if (props.spaghetti) {
        const statusMenu = new ContextMenu([statuses.map(status => new ContextMenuItem({
            name: status.name,
            selected: status.status === order.status.status,
        }))]);
        const actions = new ContextMenu([[
            new ContextMenuItem({ name: $t('Bekijken'), icon: 'eye' }),
            new ContextMenuItem({ name: $t('Status wijzigen'), icon: 'flag', childMenu: statusMenu }),
            new ContextMenuItem({ name: $t('E-mailen'), icon: 'email' }),
            new ContextMenuItem({ name: $t('Exporteren'), icon: 'download' }),
        ], [
            new ContextMenuItem({ name: $t('Verwijderen'), icon: 'trash', destructive: true }),
        ]]);
        await actions.show({ clickEvent: event });
        return;
    }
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
    const startSelection = new ContextMenuItem({
        name: $t('Selecteren'),
        action: () => {
            selecting.value = true;
        },
    });
    const menu = new ContextMenu([[
        ...(showChecks.value ? [] : [startSelection]),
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
                selecting.value = false;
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
const left = ref<HTMLElement | null>(null);
const toolbar = ref<HTMLElement | null>(null);
onMounted(() => {
    left.value = document.querySelector('.preview-table .header .left');
    more = document.querySelector('.preview-table [data-testid="more-button"]');
    more?.addEventListener('click', selectionMenu, true);
    more?.addEventListener('contextmenu', selectionMenu, true);
    toolbar.value = document.querySelector('.preview-table .input-with-buttons');
});
const selected = ref<Record<string, boolean>>({});
const selecting = ref(false);
const showChecks = computed(() => width.value >= 600 || selecting.value || Object.values(selected.value).some(Boolean));
const filters: UIFilterBuilders = [
    new MultipleChoiceFilterBuilder({
        name: props.members ? $t('Afdeling') : $t('Status'),
        options: (props.members ? [...new Set(memberRows.map(row => row.place))] : statuses.map(s => s.name)).map(name => new MultipleChoiceUIFilterOption(name, name)),
        wrapper: { status: { $in: FilterWrapperMarker } },
    }),
];
filters.unshift(new GroupUIFilterBuilder({ builders: filters }));
const availableFields = props.members ? memberFields : props.automatic || props.original ? automaticFields : fields;
const values: Record<keyof Visibility, (order: PreviewOrder) => string> = {
    id: row => props.spaghetti ? row.id : '#' + row.id,
    due: row => row.due ? Formatter.price(row.due, { removeZeroDecimals: false }) : $t('Betaald'),
    amount: row => Formatter.price(row.amount, { removeZeroDecimals: false }),
    items: row => row.items.join(', '),
    note: row => row.note ?? '',
    status: row => row.status.name,
    time: row => row.time,
    place: row => props.spaghetti ? row.place.split(' · ')[0] : row.place,
};
const dinnerWidths: Partial<Record<keyof Visibility, number>> = { id: 56, status: 136, place: 110, time: 190, due: 90 };
const dinnerOrder = ['id', 'status', 'name', 'place', 'time', 'due', 'items', 'note', 'amount'];
const columns = [
    new Column<PreviewOrder, string>({ id: 'name', name: $t('Naam'), index: props.spaghetti ? dinnerOrder.indexOf('name') : 100, getValue: row => row.name, grow: true, minimumWidth: props.spaghetti ? 110 : 160 }),
    ...availableFields.map(field => new Column<PreviewOrder, string>({
        id: field.key,
        name: props.spaghetti && field.key === 'id' ? '#' : props.spaghetti && field.key === 'due' ? $t('Te betalen') : field.title,
        index: props.spaghetti ? dinnerOrder.indexOf(field.key) : props.amountFirst && field.key === 'amount' ? 0 : 100,
        allowSorting: field.key === 'id' || field.key === 'amount',
        getValue: values[field.key],
        getStyleForObject: field.key === 'status' && !props.original ? row => row.status.color : undefined,
        minimumWidth: props.spaghetti ? dinnerWidths[field.key] ?? 130 : 130,
        recommendedWidth: props.spaghetti ? dinnerWidths[field.key] : undefined,
        enabled: !props.spaghetti || !!dinnerWidths[field.key],
    })),
];
for (const [index, field] of availableFields.entries()) {
    const column = reactive(columns[index + 1]);
    settings.columns[field.key] = column.enabled;
    watch(() => column.enabled, enabled => settings.columns[field.key] = enabled, { flush: 'sync' });
    watch(() => settings.columns[field.key], enabled => column.enabled = enabled, { flush: 'sync' });
}
const automaticColumns = computed(() => columns.filter((_, index) => !index || settings.list[availableFields[index - 1].key]));

const compilers = new Map([...baseInMemoryFilterCompilers, ['status', createInMemoryFilterCompiler(props.members ? 'place' : 'status.name')] as const]);
function findOrders(search: string | null, filter: StamhoofdFilter | null) {
    const matches = filter ? compileToInMemoryFilter(filter, compilers) : () => true;
    const query = search?.toLowerCase() ?? '';
    return fixtures.value
        .filter(order => order.name.toLowerCase().includes(query) && matches(order))
        .sort((a, b) => {
            if (props.members && settings.sort === 'id') {
                return (Number(a.id) - Number(b.id)) * (settings.ascending ? 1 : -1);
            }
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
    if (props.members && listing.value) {
        return;
    }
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
    const groupName = (order: PreviewOrder) => !key ? '' : key === 'status' ? order.status.name : key === 'payment' ? paymentMethod(order) : order[key];
    const names = key === 'status' ? statuses.map(status => status.name) : [...new Set(rows.map(groupName))].sort();
    return (settings.reverse ? names.reverse() : names).map(name => ({
        name,
        style: statuses.find(status => status.name === name),
        count: key === 'status' ? props.counts?.[statuses.findIndex(status => status.name === name)] : undefined,
        rows: rows.filter(order => groupName(order) === name),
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

let held = false;
function startTouchSelection(order: PreviewOrder) {
    held = true;
    select(order, true);
}

function endTouch(event: TouchEvent) {
    if (held) {
        event.preventDefault();
        held = false;
    }
}

function clickRow(event: MouseEvent, order: PreviewOrder) {
    if (!showChecks.value) {
        return;
    }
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
        background: color-mix(in srgb, $color-primary-light 45%, $color-primary-background);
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
        margin-inline: 0;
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

    .rows:not(.automatic-list) {
        .preview-row:has(.skeleton) {
            padding-block: 12px;
        }

        margin: 10px -10px 0;

        &:not(.selecting) .preview-row {
            grid-template-columns: minmax(0, 1fr);
        }

        .preview-row {
            padding: 0 10px;
            &:not(.selected) {
                border-radius: 9px;
            }
        }

        .check {
            margin-top: 17.5px;
        }

        .preview-row + .preview-row .order {
            border-top-color: $color-border-lighter;
        }

        .preview-row:is(.selected, :hover, .open-context-menu) {
            .order, + .preview-row .order {
                border-top-color: transparent;
            }
        }
    }

    &.members .rows.automatic-list:not(:has(.group-heading)) {
        margin-top: 14px;
        margin-right: 0;
    }

    .rows.automatic-list:has(.group-heading) {
        .preview-row {
            padding-left: 30px;
            grid-template-columns: minmax(0, 1fr);
        }

        &.selecting .preview-row {
            padding-left: 0;
            grid-template-columns: 30px minmax(0, 1fr);
        }
    }

    .rows.automatic-list:not(:has(.group-heading)) {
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
            background: color-mix(in srgb, $color-primary-light 45%, $color-primary-background);
        }
    }

    .check {
        zoom: 0.8;
    }
}

.preview-table.spaghetti {
    --st-horizontal-padding: 40px;

    @media (max-width: 599px) {
        --st-horizontal-padding: 20px;
        .rows {
            margin-top: 6px;
        }
    }

    @media (max-width: 599px) {
        &.listing .rows:not(.automatic-list) {
            margin-top: 6px;
        }
    }

    .style-navigation-title {
        padding-top: 6px;
        gap: 10px;

        .title-suffix {
            color: $color-gray-5;
            font-size: 15px;
            font-weight: 500;
        }

        @media (max-width: 599px) {
            font-size: 24px;
            padding-top: 6px;
        }
    }

    .input-with-buttons > div:first-child {
        margin-right: 12px;
    }

    .input-with-buttons input.input {
        height: 38px;
        box-shadow: none;
        border: 0;
        background: $color-background-shade-darker;
        border-radius: 9px;
    }
}
</style>
