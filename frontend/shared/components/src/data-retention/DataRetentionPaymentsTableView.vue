<template>
    <ModernTableView
        :table-object-fetcher="tableObjectFetcher"
        :title="title"
        column-configuration-id="data-retention-payments"
        :all-columns="allColumns"
        :default-sort-column="defaultSortColumn"
        :default-sort-direction="SortItemDirection.DESC"
    >
        <p v-if="customDescription" class="style-description-block">
            {{ customDescription }}
        </p>
        <p class="style-description-block">
            {{ $t('Aanrekeningen en facturen die aan deze betalingen gekoppeld zijn, worden mee verwijderd.') }}
        </p>
        <template #empty>
            {{ $t('Er zijn geen betalingen.') }}
        </template>
    </ModernTableView>
</template>

<script lang="ts" setup>
import type { PaymentGeneral, StamhoofdFilter } from '@stamhoofd/structures';
import { PaymentMethodHelper, PaymentStatus, SortItemDirection } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import { getPaymentsObjectFetcher } from '#fetchers/usePaymentsObjectFetcher.ts';
import { useContext } from '#hooks/useContext.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import ModernTableView from '#tables/ModernTableView.vue';
import { Column } from '#tables/classes/Column.ts';
import { useTableObjectFetcher } from '#tables/classes/TableObjectFetcher.ts';

/**
 * The payments of the payment groups in a row of the data retention plan.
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

// The plan of the platform holds what it collects through its membership organization
const tableObjectFetcher = useTableObjectFetcher<PaymentGeneral>(getPaymentsObjectFetcher(context, {
    requiredFilter: props.customFilter,
}, {
    organizationId: platform.value.membershipOrganizationId,
}));

const allColumns: Column<PaymentGeneral, any>[] = [
    new Column<PaymentGeneral, string>({
        id: 'customer',
        name: $t('%1Os'),
        getValue: payment => payment.customer?.dynamicName ?? '',
        format: value => value || $t('%Gr'),
        getStyle: value => !value ? 'gray' : '',
        minimumWidth: 100,
        recommendedWidth: 200,
        allowSorting: false,
    }),
    new Column<PaymentGeneral, string>({
        id: 'description',
        name: $t('%6o'),
        getValue: payment => payment.getShortDescription(),
        format: value => value || $t('%Gr'),
        getStyle: value => !value ? 'gray' : '',
        minimumWidth: 100,
        recommendedWidth: 300,
        grow: true,
        allowSorting: false,
    }),
    new Column<PaymentGeneral, number>({
        id: 'price',
        name: $t('%1JL'),
        getValue: payment => payment.price,
        format: value => Formatter.price(value),
        minimumWidth: 80,
        recommendedWidth: 120,
        allowSorting: false,
    }),
    new Column<PaymentGeneral, PaymentGeneral>({
        id: 'method',
        name: $t('%M7'),
        getValue: payment => payment,
        format: payment => PaymentMethodHelper.getNameCapitalized(payment.method),
        minimumWidth: 100,
        recommendedWidth: 120,
        allowSorting: false,
    }),
    new Column<PaymentGeneral, PaymentGeneral>({
        id: 'paidAt',
        name: $t('%wY'),
        getValue: payment => payment,
        format: payment => payment.paidAt
            ? Formatter.dateNumber(payment.paidAt, true)
            : (payment.status === PaymentStatus.Failed ? $t('%gg') : $t('%18v')),
        getStyle: payment => !payment.paidAt ? 'gray' : '',
        minimumWidth: 100,
        recommendedWidth: 150,
        allowSorting: false,
    }),
    new Column<PaymentGeneral, Date>({
        id: 'createdAt',
        name: $t('%1JJ'),
        getValue: payment => payment.createdAt,
        format: date => Formatter.dateNumber(date, true),
        minimumWidth: 80,
        recommendedWidth: 150,
        allowSorting: true,
    }),
];

const defaultSortColumn = allColumns.find(column => column.id === 'createdAt') ?? null;
</script>
