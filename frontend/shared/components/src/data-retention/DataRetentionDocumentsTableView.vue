<template>
    <ModernTableView
        :table-object-fetcher="tableObjectFetcher"
        :title="title"
        column-configuration-id="data-retention-documents"
        :all-columns="allColumns"
        :default-sort-column="defaultSortColumn"
        :default-sort-direction="SortItemDirection.DESC"
    >
        <p v-if="customDescription" class="style-description-block">
            {{ customDescription }}
        </p>
        <template #empty>
            {{ $t('Er zijn geen documenten.') }}
        </template>
    </ModernTableView>
</template>

<script lang="ts" setup>
import type { Document, StamhoofdFilter } from '@stamhoofd/structures';
import { SortItemDirection } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import { useDocumentsObjectFetcher } from '#fetchers/useDocumentsObjectFetcher.ts';
import ModernTableView from '#tables/ModernTableView.vue';
import { Column } from '#tables/classes/Column.ts';
import { useTableObjectFetcher } from '#tables/classes/TableObjectFetcher.ts';

/**
 * Documents of every template in a row of the data retention plan. The documents screen shows one template at a time.
 */
const props = withDefaults(defineProps<{
    customFilter: StamhoofdFilter;
    customTitle: string;
    customDescription?: string | null;
}>(), {
    customDescription: null,
});

const title = props.customTitle;

const tableObjectFetcher = useTableObjectFetcher<Document>(useDocumentsObjectFetcher({
    requiredFilter: props.customFilter,
}));

const allColumns: Column<Document, any>[] = [
    new Column<Document, number | null>({
        id: 'number',
        name: '#',
        getValue: document => document.number,
        format: value => value === null ? '' : value.toString(),
        minimumWidth: 50,
        recommendedWidth: 80,
        allowSorting: false,
    }),
    new Column<Document, string>({
        id: 'name',
        name: $t('Naam'),
        getValue: document => document.data.name,
        minimumWidth: 100,
        recommendedWidth: 200,
        grow: true,
        allowSorting: false,
    }),
    new Column<Document, string>({
        id: 'description',
        name: $t('Beschrijving'),
        getValue: document => document.data.description,
        minimumWidth: 100,
        recommendedWidth: 250,
        allowSorting: false,
    }),
    new Column<Document, Date>({
        id: 'createdAt',
        name: $t('Aangemaakt op'),
        getValue: document => document.createdAt,
        format: date => Formatter.dateNumber(date, true),
        minimumWidth: 80,
        recommendedWidth: 150,
        allowSorting: true,
    }),
];

const defaultSortColumn = allColumns.find(column => column.id === 'createdAt') ?? null;
</script>
