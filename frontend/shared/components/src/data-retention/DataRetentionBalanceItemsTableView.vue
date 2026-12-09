<template>
    <ModernTableView
        :table-object-fetcher="tableObjectFetcher"
        :title="title"
        column-configuration-id="data-retention-balance-items"
        :all-columns="allColumns"
        :default-sort-column="defaultSortColumn"
        :default-sort-direction="SortItemDirection.DESC"
    >
        <p v-if="customDescription" class="style-description-block">
            {{ customDescription }}
        </p>
        <p class="style-description-block">
            {{ $t('Betalingen en facturen die aan deze aanrekeningen gekoppeld zijn, worden mee verwijderd.') }}
        </p>
        <template #empty>
            {{ $t('Er zijn geen aanrekeningen.') }}
        </template>
    </ModernTableView>
</template>

<script lang="ts" setup>
import type { BalanceItem, StamhoofdFilter } from '@stamhoofd/structures';
import { SortItemDirection } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import { getBalanceItemsObjectFetcher } from '#fetchers/useBalanceItemsObjectFetcher.ts';
import { useContext } from '#hooks/useContext.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import ModernTableView from '#tables/ModernTableView.vue';
import { Column } from '#tables/classes/Column.ts';
import { useTableObjectFetcher } from '#tables/classes/TableObjectFetcher.ts';

/**
 * The balance items of the payment groups in a row of the data retention plan. Payments without balance items are not listed.
 */
const props = withDefaults(defineProps<{
    customFilter: StamhoofdFilter;
    customTitle: string;
    customDescription?: string | null;
}>(), {
    customDescription: null,
});

const title = props.customTitle;
const context = useContext();
const platform = usePlatform();

// The plan of the platform holds what it charges through its membership organization
const tableObjectFetcher = useTableObjectFetcher<BalanceItem>(getBalanceItemsObjectFetcher(context, {
    requiredFilter: props.customFilter,
}, {
    organizationId: platform.value.membershipOrganizationId,
}));

const allColumns: Column<BalanceItem, any>[] = [
    new Column<BalanceItem, string>({
        id: 'itemTitle',
        name: $t('Omschrijving'),
        getValue: item => item.itemTitle,
        minimumWidth: 150,
        recommendedWidth: 300,
        grow: true,
        allowSorting: false,
    }),
    new Column<BalanceItem, string>({
        id: 'itemDescription',
        name: $t('Details'),
        getValue: item => item.itemDescription ?? '',
        minimumWidth: 150,
        recommendedWidth: 250,
        enabled: false,
        allowSorting: false,
    }),
    new Column<BalanceItem, number>({
        id: 'priceWithVAT',
        name: $t('Bedrag'),
        getValue: item => item.priceWithVAT,
        format: value => Formatter.price(value),
        minimumWidth: 80,
        recommendedWidth: 120,
        allowSorting: false,
    }),
    new Column<BalanceItem, number>({
        id: 'priceOpen',
        name: $t('Openstaand'),
        getValue: item => item.priceOpen,
        format: value => Formatter.price(value),
        getStyle: value => value === 0 ? 'gray' : '',
        minimumWidth: 80,
        recommendedWidth: 120,
        allowSorting: false,
    }),
    new Column<BalanceItem, Date>({
        id: 'createdAt',
        name: $t('Aangemaakt op'),
        getValue: item => item.createdAt,
        format: date => Formatter.dateNumber(date, true),
        minimumWidth: 80,
        recommendedWidth: 150,
        allowSorting: true,
    }),
];

const defaultSortColumn = allColumns.find(column => column.id === 'createdAt') ?? null;
</script>
