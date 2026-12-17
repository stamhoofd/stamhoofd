<template>
    <ModernTableView
        class="preview-table"
        :class="{listing}"
        :title="$t('Bestellingen')"
        column-configuration-id="preview-orders"
        :table-object-fetcher="fetcher"
        :filter-builders="filters"
        :all-columns="columns"
        :default-sort-column="columns[0]"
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
        <div v-if="listing" class="rows">
            <template v-for="group of groups" :key="group.name">
                <GroupHeading v-if="group.name" v-model="collapsed[group.name]" :name="group.name" :status-style="group.style" :count="loading ? null : group.count ?? group.rows.length" />
                <template v-if="!collapsed[group.name]">
                    <div v-for="order of group.rows" :key="order.id" class="preview-row" :class="{selected: selected[order.id]}" @contextmenu.prevent="context($event, order)">
                        <Checkbox v-model="selected[order.id]" class="check" />
                        <div v-if="loading" class="skeleton">
                            <span v-for="width of [160, 220, 100]" :key="width" class="placeholder-skeleton" :style="{width: width+'px'}" />
                        </div>
                        <TableDefaultListRow v-else-if="automatic" :columns="columns" :order="order" />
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
import { FilterWrapperMarker, OrderStatusHelper } from '@stamhoofd/structures';
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import TableDefaultListRow from './TableDefaultListRow.vue';
import OrderListRow from './OrderListRow.vue';
import { orders, statuses } from './orders';
import type { PreviewOptions, PreviewOrder, Settings, Visibility } from './orders';

import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import { useDeviceWidth } from '#hooks/useDeviceWidth.ts';
import { ContextMenu, ContextMenuItem } from '#overlays/ContextMenu.ts';
import { usePositionableSheet } from '#tables/usePositionableSheet.ts';
import DisplaySheet from './DisplaySheet.vue';
import GroupHeading from './GroupHeading.vue';

const props = defineProps<PreviewOptions>();
const all: Visibility = { id: true, due: true, amount: true, items: true, note: true, status: true, time: true, place: true };
const settings = reactive<Settings>({
    layout: 'list',
    group: props.neutral ? 'place' : props.grouped ? 'status' : '',
    reverse: false,
    sort: 'id',
    ascending: false,
    columns: { ...all },
    list: { ...all },
});
const width = useDeviceWidth();
const listing = computed(() => !props.original && (width.value < 600 || settings.layout === 'list'));
const collapsed = ref<Record<string, boolean>>({});
const { presentPositionableSheet } = usePositionableSheet();
async function display(event: MouseEvent) {
    await presentPositionableSheet(event, {
        components: [new ComponentWithProperties(NavigationController, {
            root: new ComponentWithProperties(DisplaySheet, { settings, mobile: width.value < 600 }),
        })],
    });
}
async function context(event: MouseEvent, order: PreviewOrder) {
    const menu = new ContextMenu([[
        new ContextMenuItem({
            name: selected.value[order.id] ? $t('Deselecteren') : $t('Selecteren'),
            action: () => { selected.value[order.id] = !selected.value[order.id]; },
        }),
    ]]);
    await menu.show({ clickEvent: event });
}

function selectionMenu(event: MouseEvent) {
    if (!listing.value) {
        return;
    }
    event.stopImmediatePropagation();
    const menu = new ContextMenu([[
        new ContextMenuItem({
            name: $t('Alles selecteren'),
            action: () => {
                for (const order of findOrders(fetcher.searchQuery)) {
                    selected.value[order.id] = true;
                }
            },
        }),
        new ContextMenuItem({
            name: $t('Alles deselecteren'),
            action: () => { selected.value = {}; },
        }),
    ]]);
    void menu.show({ button: event.currentTarget as HTMLElement, xPlacement: 'left' });
}

let more: HTMLElement | null = null;
onBeforeUnmount(() => more?.removeEventListener('click', selectionMenu, true));
const toolbar = ref<HTMLElement | null>(null);
onMounted(() => {
    more = document.querySelector('.preview-table [data-testid="more-button"]');
    more?.addEventListener('click', selectionMenu, true);
    toolbar.value = document.querySelector('.preview-table .input-with-buttons');
});
const selected = ref<Record<string, boolean>>({});
const filters: UIFilterBuilders = [
    new MultipleChoiceFilterBuilder({
        name: $t('Status'),
        options: statuses.map(s => new MultipleChoiceUIFilterOption(s.name, s.name)),
        wrapper: { status: { $in: FilterWrapperMarker } },
    }),
];
filters.unshift(new GroupUIFilterBuilder({ builders: filters }));
const columns = [
    new Column<PreviewOrder, string>({ name: $t('Naam'), getValue: row => row.name, grow: true }),
    new Column<PreviewOrder, string>({ name: $t('Status'), getValue: row => OrderStatusHelper.getName(row.status.status) }),
    new Column<PreviewOrder, string>({ name: $t('Tijdstip'), getValue: row => row.time }),
    new Column<PreviewOrder, string>({ name: $t('Methode'), getValue: row => row.place }),
];
function findOrders(search = '') {
    return (props.data ?? orders).filter(order => order.name.toLowerCase().includes(search.toLowerCase()));
}
const fetcher = useTableObjectFetcher<PreviewOrder>({
    fetch: async request => ({ results: findOrders(request.search ?? '') }),
    fetchCount: async request => props.counts?.reduce((total, count) => total + count, 0) ?? findOrders(request.search ?? '').length,
});
const groups = computed(() => {
    const rows = findOrders(fetcher.searchQuery).sort((a, b) => (Number(a[settings.sort]) - Number(b[settings.sort])) * (settings.ascending ? 1 : -1));
    const key = settings.group;
    const names = key === 'status' ? statuses.map(status => status.name) : key === 'place' ? [...new Set(rows.map(order => order.place))].sort() : [''];
    return (settings.reverse ? names.reverse() : names).map(name => ({
        name,
        style: statuses.find(status => status.name === name),
        count: props.counts?.[names.indexOf(name)],
        rows: rows.filter(order => !key || (key === 'status' ? order.status.name : order.place) === name),
    })).filter(group => group.rows.length);
});
</script>

<style lang="scss">
@use '@stamhoofd/scss/base/variables' as *;

@use '@stamhoofd/scss/base/text-styles' as *;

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

    .table-with-columns {
        display: none;
    }

    > main > .container {
        display: flex;
        flex-direction: column;
    }

    .rows {
        order: 1;
        margin-top: 12px;
    }

    .preview-row {
        display: grid;
        grid-template-columns: 32px minmax(0, 1fr);
        border-radius: 8px;
        padding: 10px 8px;

        &:hover {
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
