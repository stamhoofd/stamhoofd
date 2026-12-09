<template>
    <ModernTableView
        :table-object-fetcher="tableObjectFetcher"
        :title="title"
        column-configuration-id="data-retention-orders"
        :all-columns="allColumns"
        :default-sort-column="defaultSortColumn"
        :default-sort-direction="SortItemDirection.DESC"
    >
        <p v-if="customDescription" class="style-description-block">
            {{ customDescription }}
        </p>
        <template #empty>
            {{ $t('Er zijn geen bestellingen.') }}
        </template>
    </ModernTableView>
</template>

<script lang="ts" setup>
import type { PrivateOrder, StamhoofdFilter } from '@stamhoofd/structures';
import { OrderStatusHelper, SortItemDirection } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import { usePrivateOrdersObjectFetcher } from '#fetchers/usePrivateOrdersObjectFetcher.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import ModernTableView from '#tables/ModernTableView.vue';
import { Column } from '#tables/classes/Column.ts';
import { useTableObjectFetcher } from '#tables/classes/TableObjectFetcher.ts';

/**
 * Orders of every webshop in a row of the data retention plan. The orders screen of a webshop works on a local copy
 * of one webshop, so it cannot filter on the plan.
 */
const props = withDefaults(defineProps<{
    customFilter: StamhoofdFilter;
    customTitle: string;
    customDescription?: string | null;
}>(), {
    customDescription: null,
});

const organization = useOrganization();
const title = props.customTitle;

const tableObjectFetcher = useTableObjectFetcher<PrivateOrder>(usePrivateOrdersObjectFetcher({
    requiredFilter: props.customFilter,
}));

function getWebshopName(webshopId: string) {
    return organization.value?.webshops.find(webshop => webshop.id === webshopId)?.meta.name ?? '';
}

const allColumns: Column<PrivateOrder, any>[] = [
    new Column<PrivateOrder, number | null>({
        id: 'number',
        name: '#',
        getValue: order => order.number,
        format: value => value === null ? '' : value.toString(),
        minimumWidth: 50,
        recommendedWidth: 80,
        allowSorting: true,
    }),
    new Column<PrivateOrder, string>({
        id: 'webshop',
        name: $t('Webshop'),
        getValue: order => getWebshopName(order.webshopId),
        minimumWidth: 100,
        recommendedWidth: 200,
        allowSorting: false,
    }),
    new Column<PrivateOrder, string>({
        id: 'name',
        name: $t('Naam'),
        getValue: order => order.data.customer.name,
        minimumWidth: 100,
        recommendedWidth: 200,
        grow: true,
        allowSorting: false,
    }),
    new Column<PrivateOrder, Date>({
        id: 'createdAt',
        name: $t('Besteldatum'),
        getValue: order => order.createdAt,
        format: date => Formatter.dateNumber(date, true),
        minimumWidth: 80,
        recommendedWidth: 150,
        allowSorting: true,
    }),
    new Column<PrivateOrder, string>({
        id: 'status',
        name: $t('Status'),
        getValue: order => OrderStatusHelper.getName(order.status),
        minimumWidth: 80,
        recommendedWidth: 150,
        allowSorting: false,
    }),
];

const defaultSortColumn = allColumns.find(column => column.id === 'createdAt') ?? null;
</script>
