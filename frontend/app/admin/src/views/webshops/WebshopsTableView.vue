<template>
    <ModernTableView
        ref="modernTableView"
        :table-object-fetcher="tableObjectFetcher"
        :filter-builders="filterBuilders"
        :title="title"
        :column-configuration-id="configurationId"
        :default-filter="defaultFilter"
        :actions="actions"
        :all-columns="allColumns"
        :list-fields="listFields"
        :list-row="webshopListRow"
        default-view="columns"
        :default-sort-column="allColumns.find(c => c.id === 'createdAt')"
        :prefix-column="allColumns[0]"
        :estimated-rows="estimatedRows"
        :route
    >
        <template #empty>
            {{ $t('%1OP') }}
        </template>
    </ModernTableView>
</template>

<script lang="ts" setup>
import type { ComponentExposed } from '@stamhoofd/components/VueGlobalHelper.ts';
import { useWebshopsObjectFetcher } from '@stamhoofd/components/fetchers/useWebshopsObjectFetcher.ts';
import { useGetWebshopUIFilterBuilders } from '@stamhoofd/components/filters/filter-builders/webshops.ts';
import ModernTableView from '@stamhoofd/components/tables/ModernTableView.vue';
import { Column } from '@stamhoofd/components/tables/classes/Column.ts';
import type { TableAction } from '@stamhoofd/components/tables/classes/TableAction.ts';
import { InMemoryTableAction } from '@stamhoofd/components/tables/classes/TableAction.ts';
import { useTableObjectFetcher } from '@stamhoofd/components/tables/classes/TableObjectFetcher.ts';
import type { StamhoofdFilter, WebshopType, WebshopWithOrganization } from '@stamhoofd/structures';
import { WebshopStatus, getWebshopStatusName, getWebshopTypeName } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, ref } from 'vue';
import { webshopListRow } from './webshopListRow';

type ObjectType = WebshopWithOrganization;

const title = $t('%1Pd');
const estimatedRows = 30;
const configurationId = 'webshops';

const { getWebshopUIFilterBuilders } = useGetWebshopUIFilterBuilders();
const filterBuilders = computed(() => getWebshopUIFilterBuilders());

const modernTableView = ref(null) as Ref<null | ComponentExposed<typeof ModernTableView>>;

const objectFetcher = useWebshopsObjectFetcher();
const tableObjectFetcher = useTableObjectFetcher<ObjectType>(objectFetcher);

// Default filter: show Open webshops only.
// We pass {status: {$eq: 'Open'}} which the MultipleChoiceFilterBuilder can parse.
// The wrapFilter on the builder emits the correct $or filter to the backend
// (since Open is stored as null in the DB).
const defaultFilter: StamhoofdFilter = { status: WebshopStatus.Open };

function getWebshopStatusStyle(status: WebshopStatus): string {
    switch (status) {
        case WebshopStatus.Open: return 'success';
        case WebshopStatus.Closed: return 'error';
        case WebshopStatus.Archived: return 'gray';
        default: return '';
    }
}

const allColumns: Column<ObjectType, any>[] = [
    new Column<ObjectType, string>({
        id: 'name',
        name: $t('%1Os'),
        getValue: item => item.webshop.meta.name,
        minimumWidth: 100,
        recommendedWidth: 250,
        grow: true,
    }),

    new Column<ObjectType, string>({
        id: 'organization',
        name: $t('%1PI'),
        getValue: item => item.organization.name,
        minimumWidth: 100,
        recommendedWidth: 200,
        grow: false,
        allowSorting: false,
    }),

    new Column<ObjectType, Date>({
        id: 'createdAt',
        name: $t('%1JJ'),
        getValue: item => item.webshop.createdAt,
        format: (v, width) => width < 200 ? Formatter.dateNumber(v, true) : Formatter.date(v, true),
        minimumWidth: 80,
        recommendedWidth: 160,
    }),

    new Column<ObjectType, WebshopType>({
        id: 'type',
        name: $t('%1LP'),
        allowSorting: false,
        getValue: item => item.webshop.meta.type,
        format: type => getWebshopTypeName(type),
        minimumWidth: 80,
        recommendedWidth: 160,
    }),

    new Column<ObjectType, WebshopStatus>({
        id: 'status',
        name: $t('%1JM'),
        allowSorting: false,
        getValue: item => item.webshop.meta.status,
        format: status => getWebshopStatusName(status),
        getStyle: status => getWebshopStatusStyle(status),
        minimumWidth: 80,
        recommendedWidth: 120,
    }),

    new Column<ObjectType, number | null>({
        id: 'orderCount',
        name: $t('%1JX'),
        allowSorting: false,
        getValue: item => item.orderCount,
        format: count => count === null ? '' : count.toString(),
        minimumWidth: 80,
        recommendedWidth: 120,
    }),
];

const listFields = allColumns.filter(column => column.id !== 'name');

const route = {
    component: async () => (await import('./WebshopView.vue')).default,
    objectKey: 'webshopWithOrganization',
};

const actions: TableAction<ObjectType>[] = [
    new InMemoryTableAction({
        name: $t('%1Pf'),
        icon: 'external',
        priority: 10,
        groupIndex: 2,
        needsSelection: true,
        singleSelection: true,
        allowAutoSelectAll: false,
        handler: (items: ObjectType[]) => {
            const item = items[0];
            if (!item) {
                return;
            }
            window.open(item.url, '_blank');
        },
    }),

    new InMemoryTableAction({
        name: $t('%1Nh'),
        icon: 'settings',
        priority: 11,
        groupIndex: 2,
        needsSelection: true,
        singleSelection: true,
        allowAutoSelectAll: false,
        handler: (items: ObjectType[]) => {
            const item = items[0];
            if (!item) {
                return;
            }
            window.open(item.dashboardUrl, '_blank');
        },
    }),
];
</script>
