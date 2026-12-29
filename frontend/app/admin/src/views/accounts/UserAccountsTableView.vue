<template>
    <ModernTableView
        :table-object-fetcher="tableObjectFetcher"
        :filter-builders="filterBuilders"
        :title="title"
        :column-configuration-id="configurationId"
        :all-columns="allColumns"
        :list-fields="listFields"
        :list-row="userAccountListRow"
        default-view="columns"
        :default-sort-column="emailColumn"
        :estimated-rows="estimatedRows"
        :route
    >
        <template #empty>
            {{ $t('%a9m') }}
        </template>
    </ModernTableView>
</template>

<script lang="ts" setup>
import { useUserAccountsObjectFetcher } from '@stamhoofd/components/fetchers/useUserAccountsObjectFetcher.ts';
import { useGetUserAccountUIFilterBuilders } from '@stamhoofd/components/filters/filter-builders/user-accounts.ts';
import { useGlobalEventListener } from '@stamhoofd/components/hooks/useGlobalEventListener.ts';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform.ts';
import ModernTableView from '@stamhoofd/components/tables/ModernTableView.vue';
import { Column } from '@stamhoofd/components/tables/classes/Column.ts';
import { useTableObjectFetcher } from '@stamhoofd/components/tables/classes/TableObjectFetcher.ts';
import type { UserAccount } from '@stamhoofd/structures/users/UserAccount.js';
import { Formatter } from '@stamhoofd/utility';
import { getLoginMethodNames } from './getLoginMethodNames';
import { userAccountListRow } from './userAccountListRow';

type ObjectType = UserAccount;

const title = $t('%1MN');
const estimatedRows = 30;
const configurationId = 'user-accounts';

const platform = usePlatform();
const { getUserAccountUIFilterBuilders } = useGetUserAccountUIFilterBuilders();
const filterBuilders = getUserAccountUIFilterBuilders();

const objectFetcher = useUserAccountsObjectFetcher();
const tableObjectFetcher = useTableObjectFetcher<ObjectType>(objectFetcher);

useGlobalEventListener('user-accounts-deleted', (deleted: UserAccount[]) => {
    tableObjectFetcher.reloadAfterDelete(deleted);
});

const isPlatform = STAMHOOFD.userMode === 'platform';

function formatBoolean(value: boolean) {
    return value ? $t('%wo') : $t('%18s');
}

// Sorted on email by default: unlike the name, it is indexed
const emailColumn = new Column<ObjectType, string>({
    id: 'email',
    name: $t('%1FK'),
    getValue: account => account.user.email,
    minimumWidth: 100,
    recommendedWidth: 250,
    grow: true,
});

const allColumns: Column<ObjectType, any>[] = [
    new Column<ObjectType, string>({
        id: 'name',
        name: $t('%1Os'),
        getValue: account => account.user.name,
        format: name => name || $t('%CL'),
        getStyle: name => name ? '' : 'gray',
        minimumWidth: 100,
        recommendedWidth: 200,
        grow: true,
    }),

    ...(isPlatform
        ? []
        : [
                new Column<ObjectType, string>({
                    id: 'organization',
                    name: $t('%1PI'),
                    getValue: account => account.organization?.name ?? '',
                    minimumWidth: 100,
                    recommendedWidth: 200,
                    allowSorting: false,
                }),
            ]),

    emailColumn,

    new Column<ObjectType, boolean>({
        id: 'hasPassword',
        name: $t('%HK'),
        getValue: account => account.user.hasPassword,
        format: formatBoolean,
        getStyle: hasPassword => hasPassword ? '' : 'gray',
        minimumWidth: 80,
        recommendedWidth: 120,
        allowSorting: false,
        enabled: false,
    }),

    new Column<ObjectType, string[]>({
        id: 'loginProviders',
        name: $t('%aA7'),
        getValue: account => getLoginMethodNames(account, platform.value, { includePassword: false }),
        format: names => names.length ? names.join(', ') : $t('%18s'),
        getStyle: names => names.length ? '' : 'gray',
        minimumWidth: 80,
        recommendedWidth: 150,
        allowSorting: false,
        enabled: false,
    }),

    new Column<ObjectType, number>({
        id: 'memberCount',
        name: $t('%ZgB'),
        getValue: account => account.members.length,
        format: count => count.toString(),
        getStyle: count => count === 0 ? 'gray' : '',
        minimumWidth: 80,
        recommendedWidth: 120,
        allowSorting: false,
        enabled: false,
    }),

    new Column<ObjectType, string[]>({
        id: 'permissionOrganizations',
        name: $t('%aAK'),
        getValue: account => account.permissionOrganizations.map(o => o.name),
        format: names => names.length ? names.join(', ') : $t('%1FW'),
        getStyle: names => names.length ? '' : 'gray',
        minimumWidth: 100,
        recommendedWidth: 250,
        allowSorting: false,
        enabled: false,
    }),

    new Column<ObjectType, Date | null>({
        id: 'lastActiveAt',
        name: $t('%a9o'),
        getValue: account => account.user.lastActiveAt,
        format: (date, width) => date === null ? $t('%1Io') : (width < 200 ? Formatter.dateNumber(date, true) : Formatter.date(date, true)),
        getStyle: date => date === null ? 'gray' : '',
        minimumWidth: 80,
        recommendedWidth: 160,
    }),

    new Column<ObjectType, boolean>({
        id: 'hasTwoFactor',
        name: $t('%ZiA'),
        getValue: account => account.user.hasTwoFactor,
        format: formatBoolean,
        getStyle: hasTwoFactor => hasTwoFactor ? 'success' : 'gray',
        minimumWidth: 80,
        recommendedWidth: 160,
        allowSorting: false,
    }),
];

const listFields = allColumns.filter(column => column.id !== 'name');

const route = {
    component: async () => (await import('./UserAccountView.vue')).default,
    objectKey: 'userAccount',
};
</script>
