<template>
    <ModernTableView
        :table-object-fetcher="tableObjectFetcher"
        :filter-builders="filterBuilders"
        :default-sort-column="allColumns.find(c => c.id === 'settledAt')"
        :default-sort-direction="SortItemDirection.DESC"
        :title="$t('Uitbetalingen')"
        :column-configuration-id="configurationId"
        :actions="actions"
        :all-columns="allColumns"
        :list-fields="listFields"
        :list-row-name="getSettlementTitle"
        :route
    >
        <template #list-row="{ row, columns }">
            <SettlementListRow :settlement="row" :columns="columns" />
        </template>
        <template #empty>
            {{ $t('Er zijn nog geen uitbetalingen. Je ziet hier enkel uitbetalingen van Mollie en Stripe.') }}
        </template>
    </ModernTableView>
</template>

<script lang="ts" setup>
import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { useSettlementsObjectFetcher } from '@stamhoofd/components/fetchers/useSettlementsObjectFetcher.ts';
import { getSettlementUIFilterBuilders } from '@stamhoofd/components/filters/filter-builders/settlements.ts';
import ModernTableView from '@stamhoofd/components/tables/ModernTableView.vue';
import { Column } from '@stamhoofd/components/tables/classes/Column.ts';
import type { TableAction, TableActionSelection } from '@stamhoofd/components/tables/classes/TableAction.ts';
import { AsyncTableAction } from '@stamhoofd/components/tables/classes/TableAction.ts';
import { useTableObjectFetcher } from '@stamhoofd/components/tables/classes/TableObjectFetcher.ts';
import { ExcelExportType, getPaymentProviderName, SortItemDirection } from '@stamhoofd/structures';
import type { PaymentProvider } from '@stamhoofd/structures';
import type { Settlement } from '@stamhoofd/structures/settlements/Settlement.js';
import { getSettlementStatusName, SettlementStatus } from '@stamhoofd/structures/settlements/SettlementStatus.js';
import { Formatter } from '@stamhoofd/utility';
import { getSelectableWorkbook } from './getSelectableWorkbook';
import { getSettlementTitle } from './getSettlementTitle';
import SettlementListRow from './SettlementListRow.vue';

type ObjectType = Settlement;

const present = usePresent();
const configurationId = 'settlements';
const filterBuilders = getSettlementUIFilterBuilders();
const objectFetcher = useSettlementsObjectFetcher();
const tableObjectFetcher = useTableObjectFetcher<ObjectType>(objectFetcher);

const allColumns: Column<ObjectType, any>[] = [
    new Column<ObjectType, Date>({
        id: 'settledAt',
        name: $t('Datum'),
        getValue: object => object.settledAt,
        format: (value, width) => width < 150 ? Formatter.dateNumber(value) : Formatter.date(value, true),
        minimumWidth: 100,
        recommendedWidth: 150,
    }),

    new Column<ObjectType, string>({
        id: 'reference',
        name: $t('Mededeling'),
        getValue: object => object.reference,
        format: value => value || $t('Geen'),
        getStyle: value => !value ? 'gray' : '',
        minimumWidth: 100,
        recommendedWidth: 250,
        allowSorting: false,
    }),

    new Column<ObjectType, PaymentProvider>({
        id: 'provider',
        name: $t('Betaalprovider'),
        getValue: object => object.provider,
        format: value => getPaymentProviderName(value),
        minimumWidth: 100,
        recommendedWidth: 120,
        allowSorting: false,
    }),

    new Column<ObjectType, number>({
        id: 'amount',
        name: $t('Bedrag'),
        getValue: object => object.amount,
        format: value => Formatter.price(value),
        getStyle: value => value < 0 ? 'negative' : '',
        minimumWidth: 80,
        recommendedWidth: 120,
    }),

    new Column<ObjectType, SettlementStatus>({
        id: 'status',
        name: $t('Status'),
        getValue: object => object.status,
        format: value => getSettlementStatusName(value),
        getStyle: (value) => {
            switch (value) {
                case SettlementStatus.Paid: return 'success';
                case SettlementStatus.Pending: return 'gray';
                default: return 'error';
            }
        },
        minimumWidth: 100,
        recommendedWidth: 120,
        allowSorting: false,
    }),

    new Column<ObjectType, number>({
        id: 'unexplainedAmount',
        name: $t('Verschil'),
        description: $t('Het deel van het uitbetaalde bedrag dat niet overeenkomt met de opbrengsten en kosten in deze uitbetaling.'),
        getValue: object => object.unexplainedAmount,
        format: value => Formatter.price(value),
        getStyle: value => value === 0 ? 'gray' : 'error',
        minimumWidth: 80,
        recommendedWidth: 120,
        enabled: false,
    }),
];

// The title of a row in the list is the reference
const listFields = allColumns.filter(column => column.id !== 'reference');

const actions: TableAction<ObjectType>[] = [
    new AsyncTableAction({
        name: $t('%V8'),
        icon: 'download',
        priority: 0,
        groupIndex: 1,
        needsSelection: true,
        allowAutoSelectAll: true,
        handler: exportToExcel,
    }),
];

async function exportToExcel(selection: TableActionSelection<ObjectType>) {
    await present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: AsyncComponent(() => import('@stamhoofd/components/export/ExcelExportView.vue'), {
                    type: ExcelExportType.Settlements,
                    filter: selection.filter,
                    workbook: getSelectableWorkbook(),
                    configurationId,
                    title: $t('Uitbetalingen'),
                }),
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

const route = {
    component: async () => (await import('./SettlementView.vue')).default,
    objectKey: 'settlement',
};
</script>
