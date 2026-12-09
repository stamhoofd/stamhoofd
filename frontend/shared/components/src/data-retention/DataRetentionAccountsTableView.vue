<template>
    <ModernTableView
        :table-object-fetcher="tableObjectFetcher"
        :title="title"
        column-configuration-id="data-retention-accounts"
        :all-columns="allColumns"
        :default-sort-column="defaultSortColumn"
        :default-sort-direction="SortItemDirection.ASC"
    >
        <p v-if="customDescription" class="style-description-block">
            {{ customDescription }}
        </p>
        <template #empty>
            {{ $t('Er zijn geen accounts.') }}
        </template>
    </ModernTableView>
</template>

<script lang="ts" setup>
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { SortItemDirection } from '@stamhoofd/structures';
import type { UserAccount } from '@stamhoofd/structures/users/UserAccount.js';
import { Formatter } from '@stamhoofd/utility';

import { useUserAccountsObjectFetcher } from '#fetchers/useUserAccountsObjectFetcher.ts';
import ModernTableView from '#tables/ModernTableView.vue';
import { Column } from '#tables/classes/Column.ts';
import { useTableObjectFetcher } from '#tables/classes/TableObjectFetcher.ts';

/**
 * Accounts in a row of the data retention plan. Administrators of an organization only get the accounts in the plan of their organization.
 */
const props = withDefaults(defineProps<{
    customFilter: StamhoofdFilter;
    customTitle: string;
    customDescription?: string | null;
}>(), {
    customDescription: null,
});

const title = props.customTitle;

const tableObjectFetcher = useTableObjectFetcher<UserAccount>(useUserAccountsObjectFetcher({
    requiredFilter: props.customFilter,
}));

const allColumns: Column<UserAccount, any>[] = [
    new Column<UserAccount, string>({
        id: 'name',
        name: $t('Naam'),
        getValue: account => account.user.name ?? '',
        minimumWidth: 100,
        recommendedWidth: 200,
        allowSorting: false,
    }),
    new Column<UserAccount, string>({
        id: 'email',
        name: $t('E-mailadres'),
        getValue: account => account.user.email,
        minimumWidth: 100,
        recommendedWidth: 250,
        grow: true,
        allowSorting: true,
    }),
    new Column<UserAccount, Date | null>({
        id: 'lastActiveAt',
        name: $t('Laatst aangemeld'),
        getValue: account => account.user.lastActiveAt,
        format: date => date ? Formatter.dateNumber(date, true) : $t('Onbekend'),
        minimumWidth: 80,
        recommendedWidth: 150,
        allowSorting: true,
    }),
];

const defaultSortColumn = allColumns.find(column => column.id === 'lastActiveAt') ?? null;
</script>
