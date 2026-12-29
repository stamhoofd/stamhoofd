<template>
    <ModernTableView
        :table-object-fetcher="tableObjectFetcher"
        :filter-builders="filterBuilders"
        :default-sort-column="allColumns.find(c => c.id === 'orderedAt')"
        :default-sort-direction="SortItemDirection.DESC"
        :title="$t('UiTPAS-registraties')"
        column-configuration-id="uitpas-registrations"
        :actions="actions"
        :all-columns="allColumns"
        :list-fields="listFields"
        :list-row="uitpasRegistrationListRow"
        @click="openOrder"
    >
        <template #empty>
            {{ $t('Er zijn nog geen bestellingen met een UiTPAS-nummer.') }}
        </template>
    </ModernTableView>
</template>

<script lang="ts" setup>
import { usePresent } from '@stamhoofd/browser-navigation';
import { isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import { Request } from '@stamhoofd/common-networking';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { DateFilterBuilder } from '@stamhoofd/components/filters/DateUIFilter.ts';
import { GroupUIFilterBuilder } from '@stamhoofd/components/filters/GroupUIFilter.ts';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from '@stamhoofd/components/filters/MultipleChoiceUIFilter.ts';
import { StringFilterBuilder } from '@stamhoofd/components/filters/StringUIFilter.ts';
import type { UIFilterBuilders } from '@stamhoofd/components/filters/UIFilter.ts';
import { useRequestOwner } from '@stamhoofd/components/hooks/networking/useRequestOwner';
import { useAuth } from '@stamhoofd/components/hooks/useAuth.ts';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import { Column } from '@stamhoofd/components/tables/classes/Column.ts';
import type { TableAction } from '@stamhoofd/components/tables/classes/TableAction.ts';
import { InMemoryTableAction } from '@stamhoofd/components/tables/classes/TableAction.ts';
import { useTableObjectFetcher } from '@stamhoofd/components/tables/classes/TableObjectFetcher.ts';
import ModernTableView from '@stamhoofd/components/tables/ModernTableView.vue';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { FilterWrapperMarker, PrivateOrderWithTickets, SortItemDirection } from '@stamhoofd/structures';
import type { UitpasRegistration } from '@stamhoofd/structures/webshops/UitpasRegistration.js';
import { getUitpasRegistrationStatusName, RetryUitpasRegistrationRequest, UitpasRegistrationStatus } from '@stamhoofd/structures/webshops/UitpasRegistration.js';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { DataValidator, Formatter } from '@stamhoofd/utility';
import { createTicketPresenter } from '../tickets/createTicketPresenter';
import type { WebshopManager } from '../WebshopManager';
import { uitpasRegistrationListRow } from './uitpasRegistrationListRow';
import { useUitpasRegistrationsObjectFetcher } from './useUitpasRegistrationsObjectFetcher';

type ObjectType = UitpasRegistration;

/**
 * The UiTPAS numbers that were used in the orders of a webshop. What UiTPAS didn't register or cancel can be tried again.
 */
const props = defineProps<{
    webshopManager: WebshopManager;
}>();

const auth = useAuth();
const context = useContext();
const owner = useRequestOwner();
const present = usePresent();
const webshopId = props.webshopManager.preview.id;
const tableObjectFetcher = useTableObjectFetcher<ObjectType>(useUitpasRegistrationsObjectFetcher(webshopId));

const allColumns: Column<ObjectType, any>[] = [
    new Column<ObjectType, string>({
        id: 'uitpasNumber',
        name: $t('%wF'),
        getValue: object => object.uitpasNumber,
        format: value => DataValidator.formatUitpasNumber(value),
        minimumWidth: 130,
        recommendedWidth: 180,
    }),

    new Column<ObjectType, UitpasRegistrationStatus>({
        id: 'status',
        name: $t('%1JM'),
        getValue: object => object.status,
        format: value => getUitpasRegistrationStatusName(value),
        getStyle: (value) => {
            switch (value) {
                case UitpasRegistrationStatus.Registered: return 'success';
                case UitpasRegistrationStatus.NotLinked: return 'gray';
                default: return 'error';
            }
        },
        minimumWidth: 170,
        recommendedWidth: 180,
        allowSorting: false,
    }),

    new Column<ObjectType, string>({
        id: 'label',
        name: $t('%Sc'),
        getValue: object => object.label,
        minimumWidth: 120,
        recommendedWidth: 250,
        grow: true,
        allowSorting: false,
    }),

    new Column<ObjectType, string>({
        id: 'customerName',
        name: $t('%ZwU'),
        getValue: object => object.customerName,
        minimumWidth: 100,
        recommendedWidth: 180,
        allowSorting: false,
    }),

    new Column<ObjectType, number | null>({
        id: 'orderNumber',
        name: $t('%W6'),
        headerName: '#',
        getValue: object => object.orderNumber,
        format: value => value?.toString() ?? '',
        minimumWidth: 50,
        recommendedWidth: 60,
        allowSorting: false,
    }),

    new Column<ObjectType, number>({
        id: 'reducedPrice',
        name: $t('%1IP'),
        getValue: object => object.reducedPrice,
        format: value => Formatter.price(value),
        minimumWidth: 80,
        recommendedWidth: 100,
        allowSorting: false,
    }),

    new Column<ObjectType, number>({
        id: 'basePrice',
        name: $t('Prijs zonder kansentarief'),
        getValue: object => object.basePrice,
        format: value => Formatter.price(value),
        minimumWidth: 80,
        recommendedWidth: 120,
        allowSorting: false,
        enabled: false,
    }),

    new Column<ObjectType, Date>({
        id: 'orderedAt',
        name: $t('%7R'),
        getValue: object => object.orderedAt,
        format: (value, width) => width < 150 ? Formatter.dateNumber(value) : Formatter.date(value, true),
        minimumWidth: 100,
        recommendedWidth: 150,
    }),
];

// The title of a row in the list is the number
const listFields = allColumns.filter(column => column.id !== 'uitpasNumber');

const root = new GroupUIFilterBuilder({
    icon: 'category',
    builders: [
        new MultipleChoiceFilterBuilder({
            name: $t('%1JM'),
            icon: 'info',
            options: Object.values(UitpasRegistrationStatus).map(status => new MultipleChoiceUIFilterOption(getUitpasRegistrationStatusName(status), status)),
            wrapper: {
                status: {
                    $in: FilterWrapperMarker,
                },
            },
        }),
        new DateFilterBuilder({
            name: $t('%7R'),
            icon: 'calendar',
            key: 'orderedAt',
        }),
        new StringFilterBuilder({
            name: $t('%Sc'),
            icon: 'box',
            key: 'label',
        }),
        new StringFilterBuilder({
            name: $t('%ZwU'),
            icon: 'user',
            key: 'customerName',
        }),
    ],
});
const filterBuilders: UIFilterBuilders = [root, ...root.builders];

const actions: TableAction<ObjectType>[] = [
    new InMemoryTableAction<ObjectType>({
        name: $t('%Ob'),
        icon: 'eye',
        priority: 1,
        groupIndex: 1,
        needsSelection: true,
        singleSelection: true,
        handler: async registrations => await openOrder(registrations[0]),
    }),
    new InMemoryTableAction<ObjectType>({
        name: $t('%1EU'),
        icon: 'retry',
        priority: 0,
        groupIndex: 1,
        needsSelection: true,
        allowAutoSelectAll: true,
        enabled: () => auth.canAccessWebshop(props.webshopManager.preview, PermissionLevel.Write),
        disableIfAll: registration => !registration.isFailed,
        handler: retry,
    }),
];

function isUitpasUnreachable(error: unknown) {
    const errors = isSimpleErrors(error) ? error.errors : isSimpleError(error) ? [error] : [];
    return errors.some(({ code }) => code.startsWith('uitpas_unreachable'));
}

/** Tries again to register or cancel what failed. Everything that failed for an order is tried at once. */
async function retry(registrations: ObjectType[]) {
    const orderIds = Formatter.uniqueArray(registrations.filter(r => r.isFailed).map(r => r.orderId));
    if (orderIds.length === 0) {
        Toast.info($t('Alles is al in orde bij UiTPAS.')).show();
        return;
    }

    const toast = new Toast($t('Opnieuw proberen bij UiTPAS'), 'spinner').setHide(null).show();
    let failed = 0;
    let lastError: unknown = null;
    for (const [index, orderId] of orderIds.entries()) {
        try {
            await context.value.authenticatedServer.request({
                method: 'POST',
                path: '/webshop/' + encodeURIComponent(webshopId) + '/uitpas-registrations/retry',
                body: RetryUitpasRegistrationRequest.create({ orderId }),
                shouldRetry: false,
                owner,
                timeout: 60 * 1000,
            });
        } catch (e) {
            if (Request.isAbortError(e)) {
                // The view was closed
                toast.hide();
                return;
            }
            failed++;
            lastError = e;
            if (isUitpasUnreachable(e)) {
                // Would also fail for the other orders
                failed += orderIds.length - index - 1;
                break;
            }
        }
    }
    toast.hide();

    if (failed === 0) {
        Toast.success($t('Gelukt! Alles is in orde bij UiTPAS.')).show();
    } else if (failed === orderIds.length) {
        Toast.fromError(lastError).show();
    } else {
        Toast.warning($t('Bij {failed} van de {total} bestellingen is het opnieuw niet gelukt.', { failed: failed.toString(), total: orderIds.length.toString() })).show();
    }
    tableObjectFetcher.reset(true, true);
}

async function openOrder(registration: ObjectType) {
    try {
        const order = await props.webshopManager.orders.fetchById(registration.orderId);
        if (!order) {
            Toast.info($t('Deze bestelling is verwijderd.')).show();
            return;
        }
        await present({
            components: [
                AsyncComponent(() => import('../orders/OrderView.vue'), {
                    initialOrder: PrivateOrderWithTickets.create(order),
                    webshopManager: props.webshopManager,
                    openTicketHandler: createTicketPresenter(props.webshopManager),
                }),
            ],
            modalDisplayStyle: 'popup',
        });
    } catch (e) {
        reportCaughtException('browser.dashboard.uitpas_registrations')(e);
        Toast.fromError(e).show();
    }
}
</script>
