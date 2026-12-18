<template>
    <ModernTableView
        ref="modernTableView"
        :table-object-fetcher="tableObjectFetcher"
        :filter-builders="filterBuilders"
        :title="title"
        :column-configuration-id="configurationId"
        :actions="actions"
        :all-columns="allColumns"
        :list-fields="listFields"
        :prefix-column="allColumns[0]"
        :default-sort-column="preview.privateMeta.numberingType === WebshopNumberingType.Random ? allColumns.find(c => c.id === 'validAt') : allColumns.find(c => c.id === 'number')"
        :default-sort-direction="SortItemDirection.DESC"
        :route="route"
    >
        <template #list-row="{ row, columns }">
            <OrderListRow :order="row" :columns="columns" />
        </template>
        <template #empty>
            {{ $t('%75') }}
        </template>
    </ModernTableView>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { Request } from '@stamhoofd/common-networking';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus.ts';
import { getWebshopOrderUIFilterBuilders } from '@stamhoofd/components/filters/filter-builders/orders.ts';
import type { UIFilterBuilders } from '@stamhoofd/components/filters/UIFilter.ts';
import { useIsMobile } from '@stamhoofd/components/hooks/useIsMobile.ts';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { Column } from '@stamhoofd/components/tables/classes/Column.ts';
import { InMemoryTableAction } from '@stamhoofd/components/tables/classes/TableAction.ts';
import { useTableObjectFetcher } from '@stamhoofd/components/tables/classes/TableObjectFetcher.ts';
import OrderListRow from '@stamhoofd/components/webshops/OrderListRow.vue';
import { getOrderListFields } from '@stamhoofd/components/webshops/getOrderListFields';
import ModernTableView from '@stamhoofd/components/tables/ModernTableView.vue';
import type { CheckoutMethod, PaymentGeneral, PrivateOrder, TicketPrivate } from '@stamhoofd/structures';
import { CheckoutMethodType, OrderStatus, OrderStatusHelper, PaymentMethod, PaymentMethodHelper, PrivateOrderWithTickets, SortItemDirection, WebshopNumberingType, WebshopOrderMode, WebshopTimeSlot } from '@stamhoofd/structures';
import { CustomerFieldRequirement } from '@stamhoofd/structures/webshops/CustomerFieldRequirement.js';

import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { ComponentWithProperties, NavigationController, usePresent, useShow } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { useRequestOwner } from '@stamhoofd/components/hooks/networking/useRequestOwner';
import { useOrganizationManager } from '@stamhoofd/frontend-application/OrganizationManager';
import { Formatter, Sorter } from '@stamhoofd/utility';
import { computed, onBeforeUnmount } from 'vue';
import type { WebshopManager } from '../WebshopManager';
import { createTicketPresenter } from '../tickets/createTicketPresenter';
import { OrderActionBuilder } from './OrderActionBuilder';
import { OrderRequiredFilterHelper } from './OrderRequiredFilterHelper';

import { useOrdersObjectFetcher } from './useOrdersObjectFetcher';
import { useOrdersSyncToast } from './useOrdersSyncToast';

const props = defineProps<{ webshopManager: WebshopManager }>();

const title = $t('%1JX');

useOrdersSyncToast(() => props.webshopManager);

const objectFetcher = useOrdersObjectFetcher(props.webshopManager, {
    requiredFilter: OrderRequiredFilterHelper.getDefault(props.webshopManager.preview.id),
});
const tableObjectFetcher = useTableObjectFetcher<PrivateOrderWithTickets>(objectFetcher);
const filterBuilders: UIFilterBuilders = getWebshopOrderUIFilterBuilders(props.webshopManager.webshop ?? props.webshopManager.preview);

const organizationManager = useOrganizationManager();
const show = useShow();
const present = usePresent();
const isMobile = useIsMobile();
const requestOwner = useRequestOwner();
const platform = usePlatform();

const preview = computed(() => props.webshopManager.preview);
const hasSingleTickets = computed(() => preview.value.hasSingleTickets);
const hasTickets = computed(() => preview.value.hasTickets);
const configurationId = 'WebshopOrdersRepo-' + preview.value.privateMeta.numberingType;

const route = {
    component: async () => (await import('./OrderView.vue')).default,
    objectKey: 'initialOrder',
    getProperties: () => ({
        webshopManager: props.webshopManager,
        openTicketHandler: createTicketPresenter(props.webshopManager),
    }),
};

const actions = computed(() => {
    const builder = new OrderActionBuilder({
        present,
        organizationManager: organizationManager.value,
        webshopManager: props.webshopManager,
        platform: platform.value,
    });

    const results = [
        new InMemoryTableAction({
            name: $t('%Ob'),
            icon: 'eye',
            priority: 0,
            groupIndex: 1,
            needsSelection: true,
            singleSelection: true,
            handler: (orders: PrivateOrderWithTickets[]) => {
                openOrder(orders[0]);
            },
        }),
        ...builder.getActions({
            includeAdd: true,
        }),
    ];

    if (STAMHOOFD.environment === 'development') {
        results.push(new InMemoryTableAction({
            name: $t('%1M8'),
            icon: 'retry',
            priority: 10,
            groupIndex: 4,
            handler: async () => {
                if (objectFetcher.isOffline) {
                    Toast.fromError(new Error($t('%1M6'))).show();
                    return;
                }

                if (await props.webshopManager.reload()) {
                    objectFetcher.reset();
                    tableObjectFetcher.reset(true, true);
                } else {
                    Toast.fromError(new Error($t('%1M7'))).show();
                }
            },
        }));
    }

    return results;
});

const recordIds = new Map<Column<PrivateOrderWithTickets, any>, string>();
const allColumns = ((): Column<PrivateOrderWithTickets, any>[] => {
    const cols: Column<PrivateOrderWithTickets, any>[] = [
        new Column<PrivateOrder, number>({
            id: 'number',
            name: '#',
            getValue: order => order.number ?? 0,
            compare: (a, b) => Sorter.byNumberValue(b, a),
            minimumWidth: 50,
            recommendedWidth: 50,
            getStyleForObject: (order, isPrefix) => {
                if (!isPrefix) {
                    return '';
                }
                return OrderStatusHelper.getColor(order.status);
            },
            index: 0,
        }),

        new Column<PrivateOrder, OrderStatus>({
            id: 'status',
            name: $t('%1JM'),
            getValue: order => order.status,
            format: status => OrderStatusHelper.getName(status),
            compare: (a, b) => Sorter.byEnumValue(a, b, OrderStatus),
            getStyle: (status) => {
                return OrderStatusHelper.getColor(status);
            }, // todo: based on status
            minimumWidth: 100,
            recommendedWidth: 120,
            index: isMobile ? 1 : 0,
        }),

        new Column<PrivateOrder, string>({
            id: 'name',
            name: $t('%1Os'),
            getValue: order => order.data.customer.name,
            compare: (a, b) => Sorter.byStringValue(a, b),
            minimumWidth: 100,
            recommendedWidth: 400,
            grow: true,
            index: isMobile ? 0 : 1,
        }),

        new Column<PrivateOrder, string>({
            id: 'email',
            icon: 'email',
            name: $t('%1FK'),
            getValue: order => order.data.customer.email,
            compare: (a, b) => Sorter.byStringValue(a, b),
            minimumWidth: 100,
            recommendedWidth: 500,
            grow: false,
            enabled: false,
            index: isMobile ? 0 : 1,
        }),
    ];

    if (preview.value.meta.customerSettings.phone !== CustomerFieldRequirement.Disabled) {
        cols.push(
            new Column<PrivateOrder, string>({
                id: 'phone',
                icon: 'smartphone',
                name: $t('%wD'),
                getValue: order => order.data.customer.phone,
                compare: (a, b) => Sorter.byStringValue(a, b),
                minimumWidth: 100,
                recommendedWidth: 500,
                grow: false,
                enabled: false,
                index: isMobile ? 0 : 1,
            }),
        );
    }

    if (preview.value.meta.paymentMethods.length > 1) {
        cols.push(new Column<PrivateOrder, string[]>({
            id: 'paymentMethod',
            icon: 'card',
            name: $t('%M7'),
            getValue: (order) => {
                return Formatter.uniqueArray(order.balanceItems.flatMap(b => b.payments.map(p => p.payment.method))).map(m => PaymentMethodHelper.getNameCapitalized(m, order.data.checkoutMethod?.type ?? null)).sort();
            },
            format: (methods) => {
                if (methods.length === 0) {
                    return $t('%1FW');
                }

                return methods.join(', ');
            },
            compare: (a, b) => Sorter.byStringValue(a.join(','), b.join(',')),
            getStyle: methods => methods.length === 0 ? 'gray' : '',
            minimumWidth: 100,
            recommendedWidth: 120,
            enabled: false,
        }));
    }

    if (preview.value.meta.checkoutMethods.length > 1) {
        cols.push(new Column<PrivateOrder, CheckoutMethod | null>({
            id: 'checkoutMethod',
            icon: 'location',
            name: $t('%Zop'),
            getValue: order => order.data.checkoutMethod,
            format: (method: CheckoutMethod | null) => {
                if (method === null) {
                    return $t('%1FW');
                }
                return method.typeName;
            },
            compare: (a, b) => Sorter.byStringValue(a?.id ?? '', b?.id ?? ''),
            getStyle: method => method === null ? 'gray' : '',
            minimumWidth: 100,
            recommendedWidth: 200,
            index: 1,
        }));
    }

    const hasDelivery = preview.value.meta.checkoutMethods.some(method => method.type === CheckoutMethodType.Delivery);

    // Count checkout methods that are not delivery
    const nonDeliveryCount = preview.value.meta.checkoutMethods.filter(method => method.type !== CheckoutMethodType.Delivery).length;

    if (hasDelivery || nonDeliveryCount > 1) {
        cols.push(new Column<PrivateOrder, string | undefined>({
            id: 'location',
            name: hasDelivery && nonDeliveryCount === 0 ? $t('%Cn') : $t('%8a'),
            enabled: true,
            getValue: order => order.data.locationName,
            compare: (a, b) => Sorter.byStringValue(a ?? '', b ?? ''),
            getStyle: loc => loc === undefined ? 'gray' : '',
            minimumWidth: 100,
            recommendedWidth: 250,
            index: 1,
        }));
    }

    const timeCount = Formatter.uniqueArray(preview.value.meta.checkoutMethods.flatMap(method => method.timeSlots.timeSlots).map(t => t.timeRangeString())).length;
    const dateCount = Formatter.uniqueArray(preview.value.meta.checkoutMethods.flatMap(method => method.timeSlots.timeSlots).map(t => t.dateString())).length;

    if (dateCount > 1) {
        cols.push(
            new Column<PrivateOrder, WebshopTimeSlot | undefined>({
                id: 'timeSlotDate',
                icon: 'date-time',
                name: (hasDelivery && nonDeliveryCount > 0) ? $t('%cC') : (hasDelivery ? $t('%cD') : $t('%cE')),
                getValue: order => order.data.timeSlot ? order.data.timeSlot : undefined,
                compare: (a, b) => !a && !b ? 0 : (a && b ? WebshopTimeSlot.sort(a, b) : (a ? 1 : -1)),
                format: (timeSlot, width: number) => {
                    if (!timeSlot) {
                        return $t('%1FW');
                    }
                    if (width < 120) {
                        return Formatter.dateNumber(timeSlot.date, false);
                    }

                    if (width < 200) {
                        return Formatter.capitalizeFirstLetter(timeSlot.dateStringShort());
                    }
                    return Formatter.capitalizeFirstLetter(timeSlot.dateString());
                },
                getStyle: loc => loc === undefined ? 'gray' : '',
                minimumWidth: 60,
                recommendedWidth: 70,
                index: 1,
            }),
        );
    }

    if (timeCount > 1) {
        cols.push(
            new Column<PrivateOrder, WebshopTimeSlot | undefined>({
                id: 'timeSlotTime',
                icon: 'date-time',
                name: $t('%1GD'),
                getValue: order => order.data.timeSlot ? order.data.timeSlot : undefined,
                compare: (a, b) => !a && !b ? 0 : (a && b ? a.startTime - b.startTime : (a ? 1 : -1)),
                format: (timeSlot, width) => {
                    if (!timeSlot) {
                        return $t('%1FW');
                    }
                    const time = timeSlot.timeRangeString();

                    if (width < 120) {
                        return time.replaceAll(' - ', '-').replaceAll(/:00/g, 'u').replaceAll(/:(\n{2})/g, 'u$1');
                    }

                    return time;
                },
                getStyle: loc => loc === undefined ? 'gray' : '',
                minimumWidth: 80,
                recommendedWidth: 105,
                index: 1,
            }),
        );
    }

    cols.push(
        new Column<PrivateOrder, Date>({
            id: 'validAt',
            icon: 'calendar',
            name: $t('%cB'),
            getValue: order => order.validAt ?? new Date(1990, 0, 1),
            compare: (a, b) => Sorter.byDateValue(a, b),
            format: (date, width: number) => {
                if (width < 120) {
                    return Formatter.dateNumber(date, false);
                }

                if (width < 200) {
                    return Formatter.capitalizeFirstLetter(Formatter.date(date));
                }
                return Formatter.capitalizeFirstLetter(Formatter.dateWithDay(date));
            },
            getStyle: loc => loc === undefined ? 'gray' : '',
            minimumWidth: 60,
            recommendedWidth: 70,
            index: 1,
            enabled: false,
        }),
    );

    cols.push(
        new Column<PrivateOrder, number>({
            id: 'totalPrice',
            name: $t('%1JL'),
            enabled: false,
            getValue: order => order.data.totalPrice,
            format: price => Formatter.price(price),
            compare: (a, b) => Sorter.byNumberValue(b ?? 0, a ?? 0),
            getStyle: price => price === undefined ? 'gray' : (price === 0 ? 'gray' : ''),
            minimumWidth: 70,
            recommendedWidth: 80,
            index: 1,
        }),
    );

    cols.push(
        new Column<PrivateOrder, number>({
            id: 'openBalance',
            icon: 'warning',
            name: $t('%m0'),
            enabled: preview.value.meta.paymentConfiguration.paymentMethods.includes(PaymentMethod.Transfer) || preview.value.meta.paymentConfiguration.paymentMethods.includes(PaymentMethod.PointOfSale), // keep it available because should be able to enable it when payment methods are changed
            getValue: order => order.openBalance,
            format: price => price !== 0 ? Formatter.price(price) : $t('%1OD'),
            compare: (a, b) => Sorter.byNumberValue(b ?? 0, a ?? 0),
            getStyle: price => (price === 0 ? 'gray' : ''),
            minimumWidth: 70,
            recommendedWidth: 80,
            index: 1,
        }),
    );

    if (hasTickets.value) {
        cols.push(
            new Column<PrivateOrderWithTickets, { scanned: number; total: number }>({
                name: hasSingleTickets.value ? $t('%Zee') : $t('%1AU'),
                allowSorting: false,
                enabled: true,
                getValue: (order) => {
                    return {
                        scanned: order.tickets.filter(t => !!t.scannedAt).length,
                        total: order.tickets.length,
                    };
                },
                format: (stat) => {
                    if (stat.total === 0) {
                        return '-';
                    }

                    if (hasSingleTickets.value) {
                        return stat.scanned === stat.total ? $t('%V1') : $t('%1MZ');
                    }
                    return stat.scanned.toString() + ' / ' + stat.total;
                },
                compare: (a, b) => Sorter.stack(Sorter.byNumberValue(b.scanned, a.scanned), Sorter.byNumberValue(b.total, a.total)),
                getStyle: (stat) => {
                    if (stat.total === 0) {
                        return 'gray';
                    }

                    if (stat.scanned === stat.total) {
                        return 'info';
                    }
                    if (stat.scanned === 0) {
                        return 'tag-gray';
                    }
                    return 'warn';
                },
                minimumWidth: 100,
                recommendedWidth: hasSingleTickets.value ? 150 : 100,
                index: 1,
            }),
        );
    }

    if (preview.value.meta.orderMode === WebshopOrderMode.Single) {
        cols.push(
            new Column<PrivateOrderWithTickets, string>({
                name: $t('%Sc'),
                allowSorting: false,
                enabled: false,
                grow: true,
                getValue: (order) => {
                    if (order.data.cart.items.length > 1) {
                        return $t('%Zo5');
                    }

                    const item = order.data.cart.items[0];
                    if (!item) {
                        return '';
                    }
                    return item.product.name;
                },
                format: (stat) => {
                    if (!stat) {
                        return $t('%1FW');
                    }
                    return stat.toString();
                },
                compare: (a, b) => Sorter.byStringValue(b, a),
                getStyle: (stat) => {
                    if (!stat || stat === $t('%Zo5')) {
                        return 'gray';
                    }

                    return '';
                },
                minimumWidth: 150,
                recommendedWidth: 200,
                index: 1,
            }),
        );

        cols.push(
            new Column<PrivateOrderWithTickets, string>({
                name: $t('%6o'),
                allowSorting: false,
                enabled: false,
                grow: true,
                getValue: (order) => {
                    if (order.data.cart.items.length > 1) {
                        return $t('%Zo5');
                    }

                    const item = order.data.cart.items[0];
                    if (!item) {
                        return '';
                    }
                    return item.description.replaceAll('\n', ' - ');
                },
                format: (stat) => {
                    if (!stat) {
                        return $t('%1FW');
                    }
                    return stat.toString();
                },
                compare: (a, b) => Sorter.byStringValue(b, a),
                getStyle: (stat) => {
                    if (!stat || stat === $t('%Zo5')) {
                        return 'gray';
                    }

                    return '';
                },
                minimumWidth: 150,
                recommendedWidth: 200,
                index: 1,
            }),
        );
    }

    // Show counts
    cols.push(
        new Column<PrivateOrderWithTickets, number>({
            id: 'amount',
            name: $t('%M4'),
            enabled: false,
            getValue: order => order.data.amount,
            format: (stat) => {
                if (!stat) {
                    return $t('%1FW');
                }
                return stat.toString();
            },
            compare: (a, b) => Sorter.byNumberValue(b, a),
            getStyle: (stat) => {
                if (stat === 0) {
                    return 'gray';
                }

                return '';
            },
            minimumWidth: 100,
            recommendedWidth: hasSingleTickets.value ? 150 : 100,
            index: 1,
        }),
    );

    // Custom questions
    for (const category of preview.value.meta.allRecordCategories) {
        for (const record of category.getAllRecords()) {
            const column = new Column<PrivateOrder, string | undefined>({
                name: record.name.toString(),
                enabled: false,
                allowSorting: false,
                getValue: (order) => {
                    const answer = order.data.recordAnswers.get(record.id);
                    if (!answer) {
                        return undefined;
                    }
                    return answer.stringValue;
                },
                format: v => v ? v : $t('%Rs'),
                compare: (a, b) => Sorter.byStringValue(b ?? '', a ?? ''),
                getStyle: price => price === undefined ? 'gray' : '',
                minimumWidth: 70,
                recommendedWidth: 150,
            });
            recordIds.set(column, record.id);
            cols.push(column);
        }
    }

    return cols;
})();

const listFields = getOrderListFields(allColumns, recordIds);

function openOrder(order: PrivateOrder) {
    const getCurrentIndex = (order: PrivateOrder): number => {
        const objects = tableObjectFetcher.objects;
        return objects.findIndex(o => o.id === order.id);
    };

    const component = new ComponentWithProperties(NavigationController, {
        root: AsyncComponent(() => import('./OrderView.vue'), {
            initialOrder: order,
            webshopManager: props.webshopManager,
            openTicketHandler: createTicketPresenter(props.webshopManager),
            getNext: (order: PrivateOrder) => {
                const currentIndex = getCurrentIndex(order);
                return tableObjectFetcher.objects[currentIndex + 1];
            },
            getPrevious: (order: PrivateOrder) => {
                const currentIndex = getCurrentIndex(order);
                return tableObjectFetcher.objects[currentIndex - 1];
            },
        }),
    });

    if (isMobile) {
        show(component).catch(reportCaughtException('browser.navigation.show'));
    } else {
        component.modalDisplayStyle = 'popup';
        present(component).catch(reportCaughtException('browser.navigation.present'));
    }
}

/**
* Insert or update an order
*/
function putOrder(order: PrivateOrder) {
    for (const _order of tableObjectFetcher.objects) {
        if (order.id === _order.id) {
            // replace data without affecting reference or tickets
            _order.deepSet(order);
            return;
        }
    }
}

function onNewOrders(orders: PrivateOrder[]) {
    if (objectFetcher.isWaitingForInternet) {
        return;
    }

    console.log('Received new orders from network');
    // Search for the orders and replace / add them
    for (const order of orders) {
        putOrder(order);
    }

    tableObjectFetcher.reset(true, true);
}

function onDeleteOrders(_orders: PrivateOrder[]) {
    if (objectFetcher.isWaitingForInternet) {
        return;
    }
    tableObjectFetcher.reset();
}

function onNewTickets(tickets: TicketPrivate[]) {
    if (objectFetcher.isWaitingForInternet) {
        return;
    }

    console.log('Received new tickets from network');

    const ticketsByOrder = new Map<string, TicketPrivate[]>();
    for (const ticket of tickets) {
        const orderTickets = ticketsByOrder.get(ticket.orderId);
        if (orderTickets) {
            orderTickets.push(ticket);
        } else {
            ticketsByOrder.set(ticket.orderId, [ticket]);
        }
    }

    for (const order of tableObjectFetcher.objects) {
        const orderTickets = ticketsByOrder.get(order.id);
        if (orderTickets) {
            // also handles deleted tickets
            order.addTickets(orderTickets);
        }
    }
}

function onNewTicketPatches(patches: AutoEncoderPatchType<TicketPrivate>[]) {
    console.log('Received new tickets from network');
    PrivateOrderWithTickets.addTicketPatches(tableObjectFetcher.objects, patches);
    return Promise.resolve();
}

function created() {
    const ordersEventBus = props.webshopManager.orders.eventBus;
    ordersEventBus.addListener(requestOwner, 'fetched', onNewOrders.bind(requestOwner));
    ordersEventBus.addListener(requestOwner, 'deleted', onDeleteOrders.bind(requestOwner));

    props.webshopManager.tickets.eventBus.addListener(requestOwner, 'fetched', onNewTickets.bind(requestOwner));
    props.webshopManager.tickets.patchesEventBus.addListener(requestOwner, 'patched', onNewTicketPatches.bind(requestOwner));

    // Listen for patches in payments
    GlobalEventBus.addListener(requestOwner, 'paymentPatch', async (payment: PaymentGeneral) => {
        if (payment && payment.id && payment.webshopIds.find(webshopId => webshopId === props.webshopManager.preview.id)) {
            await props.webshopManager.tickets.fetchAllUpdated();
        }
        return Promise.resolve();
    });
}

created();

onBeforeUnmount(() => {
    props.webshopManager.orders.eventBus.removeListener(requestOwner);
    props.webshopManager.tickets.eventBus.removeListener(requestOwner);
    props.webshopManager.tickets.patchesEventBus.removeListener(requestOwner);
    Request.cancelAll(requestOwner);
});
</script>
