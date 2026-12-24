<template>
    <div class="st-view webshop-statistics-view background" data-testid="webshop-statistics-view">
        <STNavigationBar :title="$t(`%Pa`)" />

        <main>
            <h1>
                {{ $t('%Pa') }}
            </h1>

            <hr>
            <div class="graph-grid">
                <GraphView v-if="statistics" :configurations="graphConfigurations" />
            </div>

            <hr>
            <div class="stats-grid">
                <STInputBox :title="$t(`%1JX`)">
                    <p class="style-statistic">
                        <span data-testid="statistics-orders-count">
                            {{ statistics?.totalOrders ?? '-' }}
                        </span>
                    </p>
                    <p class="style-description-small" data-testid="statistics-orders-average">
                        {{ statistics ? $t('{price} / bestelling', { price: formatPrice(statistics.averagePrice) }) : '-' }}
                    </p>
                </STInputBox>

                <template v-if="hasTickets">
                    <STInputBox :title="$t(`%1t`)">
                        <p class="style-statistic" data-testid="statistics-tickets-count">
                            {{ ticketStatistics?.totalTickets ?? '-' }}
                        </p>
                        <p class="style-description-small" data-testid="statistics-tickets-scanned">
                            {{ ticketStatistics ? $t('{count} gescand', { count: ticketStatistics.totalScannedTickets }) : '-' }}
                        </p>
                    </STInputBox>
                </template>

                <template v-if="hasVouchers">
                    <STInputBox :title="$t(`%21`)">
                        <p class="style-statistic" data-testid="statistics-vouchers-count">
                            {{ ticketStatistics?.totalVouchers ?? '-' }}
                        </p>
                        <p class="style-description-small" data-testid="statistics-vouchers-scanned">
                            {{ ticketStatistics ? $t('{count} gescand', { count: ticketStatistics.totalScannedVouchers }) : '-' }}
                        </p>
                    </STInputBox>
                </template>
            </div>

            <div v-for="category of totalByCategory" :key="category.name" class="container">
                <hr>
                <h2>{{ totalByCategory.length > 1 ? category.name : $t('Per productcombinatie') }}</h2>

                <STList>
                    <STListItem v-for="(info, index) in category.products" :key="index" class="right-small" data-testid="statistics-product-row">
                        <h3>{{ info.name }}</h3>
                        <p v-if="info.description" class="style-description-small pre-wrap" v-text="info.description" />

                        <template #right>
                            <p class="style-price-big" data-testid="statistics-product-amount">
                                {{ info.amount }}
                            </p>
                            <p class="style-description-small" data-testid="statistics-product-price">
                                {{ formatPrice(info.price) }}
                            </p>
                        </template>
                    </STListItem>
                </STList>
            </div>

            <hr>
            <h2>{{ $t('%J') }}</h2>
            <p>{{ $t('%Vj') }}</p>
        </main>
    </div>
</template>

<script lang="ts" setup>
import { isSyncAccessDenied, isSyncCancelled, syncFailureKind } from '../repositories/syncProgress';
import { reportBrowserException, reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { formDisplayError } from '@stamhoofd/components/errors/useErrors';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import STInputBox from '@stamhoofd/components/inputs/STInputBox.vue';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { DateOption } from '@stamhoofd/components/views/DateRange.ts';
import GraphView from '@stamhoofd/components/views/GraphView.vue';
import { GraphViewConfiguration } from '@stamhoofd/components/views/GraphViewConfiguration.ts';
import { markReviewMoment } from '@stamhoofd/frontend-application/markReviewMoment';
import type { Category, Order, TicketPrivate } from '@stamhoofd/structures';
import { Graph, GraphData, OrderStatus, ProductType, WebshopTicketType } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import type { DurationLike } from 'luxon';
import type { Ref } from 'vue';
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import type { WebshopManager } from '../WebshopManager';
import { WebshopSettingsKeys } from '../repositories/WebshopSettingsStore';

const props = defineProps<{ webshopManager: WebshopManager }>();

const context = useContext();

const preview = computed(() => props.webshopManager.preview);
const webshop = computed(() => props.webshopManager.webshop);
const hasTickets = computed(() => preview.value.meta.ticketType !== WebshopTicketType.None);
const hasVouchers = computed(() => preview.value.meta.ticketType === WebshopTicketType.Tickets);

async function createGroupedChart(range: DateOption, dataGenerator: (callback: (total: number, date: Date) => void) => Promise<void>): Promise<Graph> {
    const signal = props.webshopManager.syncSignal;
    // Create range copy so we don't change the reference
    range = new DateOption(range.name, { ...range.range });

    // Keep a Set of all order Id's to prevent duplicate orders (in case an order gets updated, we'll receive it multiple times)
    const orderByDate = new Map<string, { total: number; date: Date }>();

    // todo: determine grouping method
    let groupingMethod: (date: Date) => string = Formatter.dateIso.bind(Formatter);
    let groupingInterval: DurationLike = { days: 1 };
    let groupingLabel = Formatter.date.bind(Formatter);

    // If range is larger than 2 month: group by week
    const days = (range.range.end.getTime() - range.range.start.getTime()) / (1000 * 60 * 60 * 24);
    const initialTimezone = range.range.start.getTimezoneOffset();
    const getDaylightSavingSuffix = (date: Date) => {
        if (date.getTimezoneOffset() !== initialTimezone) {
            return "'";
        }
        return '';
    };

    if (days <= 4) {
        let minutes = 60;

        // If range is larger than 2 days: group by hour
        if (days <= 3) {
            minutes = 30;
        }

        if (days <= 1.5) {
            minutes = 15;
        }

        if (days <= 1) {
            minutes = 10;
        }
        // Group per 15 minutes
        groupingMethod = (date: Date) => {
            return Formatter.dateIso(date) + ' ' + date.getHours() + ':' + Math.floor(date.getMinutes() / minutes) + getDaylightSavingSuffix(date);
        };
        groupingInterval = { minutes };
        groupingLabel = (date: Date) => {
            return Formatter.date(date) + ' ' + date.getHours() + ':' + (Math.floor(date.getMinutes() / minutes) * minutes).toString().padStart(2, '0') + getDaylightSavingSuffix(date);
        };
        range.range.start = Formatter.luxon(range.range.start).startOf('hour').toJSDate();
    }

    console.log(range);

    if (days > 60) {
        groupingMethod = (date: Date) => {
            const lux = Formatter.luxon(date);
            return lux.year + '/' + lux.weekNumber;
        };
        groupingLabel = (date: Date) => {
            const lux = Formatter.luxon(date);
            const start = lux.startOf('week');
            return $t('%ZjI', { date: Formatter.date(start.toJSDate(), true) });
        };
        groupingInterval = { days: 7 };

        // Modify range.range.start to be a monday
        range.range.start = Formatter.luxon(range.range.start).startOf('week').startOf('day').toJSDate();
    }

    if (days > 366) {
        groupingMethod = (date: Date) => {
            const lux = Formatter.luxon(date);
            return lux.year + '-' + lux.month;
        };
        groupingLabel = (date: Date) => {
            const lux = Formatter.luxon(date);
            return Formatter.capitalizeFirstLetter(Formatter.month(lux.month)) + ' ' + lux.year;
        };
        groupingInterval = { months: 1 };
        range.range.start = Formatter.luxon(range.range.start).startOf('month').startOf('day').toJSDate();
    }

    await dataGenerator((total: number, date: Date) => {
        const group = groupingMethod(date);
        const existing = orderByDate.get(group);
        if (existing) {
            existing.total += total;
        } else {
            orderByDate.set(group, {
                total,
                date,
            });
        }
    });

    try {
        await props.webshopManager.assertCachedOrderAccess(signal);
    } catch (error) {
        if (isSyncAccessDenied(error)) {
            clearStatistics();
        }
        throw error;
    }

    // Sort by date

    // Now add missing dates to data
    let startDate = Formatter.luxon(range.range.start); // Formatter.luxon(new Date(Math.min(range.range.start.getTime(), data[0]?.date.getTime())))
    const endDate = Formatter.luxon(range.range.end); // Formatter.luxon(new Date(Math.max(range.range.end.getTime(), data[data.length-1]?.date.getTime())))

    while (startDate.toJSDate() < endDate.toJSDate()) {
        startDate = startDate.plus(groupingInterval);
        const jsDate = startDate.toJSDate();

        if (!orderByDate.has(groupingMethod(jsDate))) {
            orderByDate.set(groupingMethod(jsDate), {
                total: 0,
                date: jsDate,
            });
        }
    }

    const data: { total: number; date: Date }[] = [...orderByDate.values()].sort((a, b) => a.date.getTime() - b.date.getTime());
    data.sort((a, b) => a.date.getTime() - b.date.getTime());

    return Graph.create({
        labels: data.map(d => groupingLabel(d.date)),
        data: [
            GraphData.create({
                label: $t('%a2i'),
                values: data.map(d => d.total),
            }),
        ],
    });
}

async function loadOrderGraph(range: DateOption, type: 'revenue' | 'count'): Promise<Graph> {
    const signal = props.webshopManager.syncSignal;
    const orderIds = new Set<string>();

    return await createGroupedChart(range, async (callback) => {
        await props.webshopManager.orders.stream({
            signal,
            callback: (order: Order) => {
                if (order.status !== OrderStatus.Canceled && order.status !== OrderStatus.Deleted && !orderIds.has(order.id)) {
                // Check in range
                    if (order.createdAt < range.range.start || order.createdAt > range.range.end) {
                        return;
                    }

                    orderIds.add(order.id);

                    switch (type) {
                        case 'revenue':
                            callback(order.data.totalPrice, order.createdAt);
                            break;
                        case 'count':
                            callback(1, order.createdAt);
                            break;
                    }
                }
            } });
    });
}

async function loadScanGraph(range: DateOption, filterVouchers: boolean): Promise<Graph> {
    const signal = props.webshopManager.syncSignal;
    return await createGroupedChart(range, async (callback) => {
        const orderIds = new Set<string>();

        // Keep track of all the order item ids that are a voucher, so we can count them separately
        const voucherItemMap = new Set<string>();

        await props.webshopManager.orders.stream({
            signal,
            callback: (order: Order) => {
                if (order.status !== OrderStatus.Canceled && order.status !== OrderStatus.Deleted && !orderIds.has(order.id)) {
                    orderIds.add(order.id);

                    // Vouchermap
                    for (const item of order.data.cart.items) {
                        if (item.product.type === ProductType.Voucher) {
                            voucherItemMap.add(item.id);
                        }
                    }
                }
            } });

        signal.throwIfAborted();
        await props.webshopManager.tickets.streamAll((ticket: TicketPrivate) => {
            if (ticket.scannedAt && orderIds.has(ticket.orderId)) {
                if (filterVouchers) {
                    if (!ticket.itemId) {
                        return;
                    }
                    if (!voucherItemMap.has(ticket.itemId)) {
                        return;
                    }
                } else {
                    if (ticket.itemId && voucherItemMap.has(ticket.itemId)) {
                        return;
                    }
                }

                // Only count tickets for not canceled orders
                return callback(1, ticket.scannedAt);
            }
        }, signal);
    });
}

const revenueGraph: Ref<GraphViewConfiguration> = ref(new GraphViewConfiguration({
    title: $t('%a2i'),
    load: range => loadOrderGraph(range, 'revenue'),
    formatter: (value: number) => Formatter.price(value),
    sum: true,
}));

const countGraph: Ref<GraphViewConfiguration> = ref(new GraphViewConfiguration({
    title: $t('%a61'),
    load: range => loadOrderGraph(range, 'count'),
    formatter: (value: number) => value.toString(),
    sum: true,
}));

const graphConfigurations: Ref<GraphViewConfiguration[][]> = ref([
    [
        revenueGraph.value,
        countGraph.value,
    ],
]);

function buildTicketDateRangeOptions(firstScannedTicketDate: Date | null, lastScannedTicketDate: Date | null) {
    const options: DateOption[] = [];
    // Fill options here
    if (firstScannedTicketDate && lastScannedTicketDate) {
        options.push(new DateOption($t('%bW'), {
            start: Formatter.luxon(firstScannedTicketDate).startOf('minute').toJSDate(),
            end: Formatter.luxon(lastScannedTicketDate).endOf('minute').toJSDate(),
        }));
    }
    return options;
}

function buildDateRangeOptions(firstOrderDate: Date | null, lastOrderDate: Date | null) {
    const options: DateOption[] = [];
    const reference = new Date();
    reference.setHours(23, 59, 59, 999);

    // Fill options here
    if (firstOrderDate && lastOrderDate) {
        options.push(new DateOption($t('%bW'), {
            start: Formatter.luxon(firstOrderDate).startOf('day').toJSDate(),
            end: Formatter.luxon(lastOrderDate).endOf('day').toJSDate(),
        }));
    }

    // Fill options here
    const year = new Date(reference);
    year.setFullYear(reference.getFullYear() - 1);
    options.push(new DateOption($t('%a12'), { start: year, end: reference }));

    // Fill options here
    const months3 = new Date(reference);
    months3.setMonth(reference.getMonth() - 3);
    options.push(new DateOption($t('%a8q'), { start: months3, end: reference }));

    // Fill options here
    const months6 = new Date(reference);
    months6.setMonth(reference.getMonth() - 6);
    options.push(new DateOption($t('%a5M'), { start: months6, end: reference }));

    // Fill options here
    const month = new Date(reference);
    month.setMonth(reference.getMonth() - 1);
    options.push(new DateOption($t('%a2t'), { start: month, end: reference }));

    return options;
}

function formatPrice(price: number) {
    return Formatter.price(price);
}

type ProductTotal = { amount: number; name: string; description: string; price: number; category: Category | null };

const statistics = shallowRef<{
    totalOrders: number;
    averagePrice: number;
    products: ProductTotal[];
}>();

const ticketStatistics = shallowRef<{
    totalTickets: number;
    totalScannedTickets: number;
    totalVouchers: number;
    totalScannedVouchers: number;
}>();

let reviewTimer: ReturnType<typeof setTimeout> | null = null;

function clearStatistics() {
    statistics.value = undefined;
    ticketStatistics.value = undefined;
    if (reviewTimer) {
        clearTimeout(reviewTimer);
        reviewTimer = null;
    }
}

const unsubscribeAccess = props.webshopManager.onOrderAccessDenied(clearStatistics);

onMounted(() => {
    reload().catch(reportCaughtException('browser.dashboard.webshop_statistics_view'));
});

const totalByCategory = computed(() => {
    const categories = webshop.value?.categories.map((category) => {
        return {
            id: category.id,
            name: category.name,
            products: [] as ProductTotal[],
        };
    }) ?? [];

    const other = {
        id: 'other',
        name: $t('%mV'),
        products: [] as ProductTotal[],
    };

    for (const product of statistics.value?.products ?? []) {
        const category = product.category ? categories.find(c => c.id === product.category!.id) : null;

        if (!category) {
            other.products.push(product);
            continue;
        }

        category.products.push(product);
    }

    categories.push(other);

    return categories.filter(c => c.products.length > 0);
});

async function reload() {
    const signal = props.webshopManager.syncSignal;
    try {
        let totalRevenue = 0;
        let totalTickets = 0;
        let totalScannedTickets = 0;
        let totalVouchers = 0;
        let totalScannedVouchers = 0;
        let firstOrderDate: Date | null = null;
        let lastOrderDate: Date | null = null;
        let firstScannedTicketDate: Date | null = null;
        let lastScannedTicketDate: Date | null = null;
        const productMap = new Map<string, ProductTotal>();

        // Keep a Set of all order Id's to prevent duplicate orders (in case an order gets updated, we'll receive it multiple times)
        const orderIds = new Set<string>();

        // Keep a set of ticket ids to prevent duplicate tickets
        const ticketIds = new Set<string>();

        await props.webshopManager.checkOrderAccess();
        signal.throwIfAborted();
        await props.webshopManager.loadWebshopIfNeeded(false);
        signal.throwIfAborted();

        // Keep track of all the order item ids that are a voucher, so we can count them separately
        const voucherItemMap = new Set<string>();

        // Show one sync warning only if the offline cache can still be read in full.
        let syncError: unknown;
        const { orders, tickets, settings } = props.webshopManager;
        const onSyncError = async (error: unknown, key: WebshopSettingsKeys.OrdersSyncCompleted | WebshopSettingsKeys.TicketsSyncCompleted) => {
            signal.throwIfAborted();
            // Another tab can finish or clear the cache without updating this manager's sync state.
            if (isSyncCancelled(signal, error) || syncFailureKind(error) === 'permanent' || !await settings.get<boolean>(key)) {
                throw error;
            }
            signal.throwIfAborted();
            reportBrowserException('browser.dashboard.webshop_statistics_view', error);
            syncError ??= error;
        };
        await orders.fetchAllUpdated({ signal }).catch(error => onSyncError(error, WebshopSettingsKeys.OrdersSyncCompleted));
        signal.throwIfAborted();
        if (!syncError) {
            // An empty incremental sync can leave a payment that another tab recovered in the local queue.
            await props.webshopManager.orders.refreshInvalidatedCandidates(null, signal);
        }

        signal.throwIfAborted();
        await props.webshopManager.orders.stream({
            signal,
            callback: (order: Order) => {
                if (order.status !== OrderStatus.Canceled && order.status !== OrderStatus.Deleted && !orderIds.has(order.id)) {
                    orderIds.add(order.id);
                    totalRevenue += order.data.totalPrice;

                    if (firstOrderDate === null || order.createdAt < firstOrderDate) {
                        firstOrderDate = order.createdAt;
                    }

                    if (lastOrderDate === null || order.createdAt > lastOrderDate) {
                        lastOrderDate = order.createdAt;
                    }

                    for (const item of order.data.cart.items) {
                        const code = item.codeWithoutFields;
                        const current = productMap.get(code);
                        if (current) {
                            current.amount += item.amount;
                            current.price += item.getPriceWithDiscounts();
                        } else {
                            const productCategory = webshop.value?.categories.find(c => c.productIds.includes(item.product.id));

                            productMap.set(code, {
                                amount: item.amount,
                                name: item.product.name,
                                description: item.descriptionWithoutFields,
                                price: item.getPriceWithDiscounts(),
                                category: productCategory ?? null,
                            });
                        }

                        if (item.product.type === ProductType.Voucher) {
                            voucherItemMap.add(item.id);
                        }
                    }
                }
            } });

        signal.throwIfAborted();
        const unresolved = syncError && await orders.hasUnresolvedPayments(signal);
        await props.webshopManager.assertCachedOrderAccess(signal);
        if (syncError && unresolved) {
            Toast.fromError(formDisplayError(syncError)).show();
            return;
        }

        // A missing ticket page should only hide ticket and voucher statistics.
        revenueGraph.value.setOptions(buildDateRangeOptions(firstOrderDate, lastOrderDate));
        countGraph.value.setOptions(buildDateRangeOptions(firstOrderDate, lastOrderDate));
        const totalOrders = orderIds.size;
        statistics.value = {
            totalOrders,
            averagePrice: totalOrders ? Math.round(totalRevenue / totalOrders) : 0,
            products: Array.from(productMap.values()).sort((a, b) => b.amount - a.amount),
        };

        if (props.webshopManager.preview.meta.ticketType !== WebshopTicketType.None) {
            // Store the updated tickets locally first: the graphs read the local database only, so
            // streaming network results here (which are not stored) makes both totals diverge.

            await tickets.fetchAllUpdated({ signal }).catch(error => onSyncError(error, WebshopSettingsKeys.TicketsSyncCompleted));

            signal.throwIfAborted();
            await props.webshopManager.tickets.streamAll((ticket: TicketPrivate) => {
                if (!orderIds.has(ticket.orderId)) {
                    return;
                }
                if (ticketIds.has(ticket.id)) {
                    return;
                }
                ticketIds.add(ticket.id);

                if (ticket.scannedAt) {
                    if (!firstScannedTicketDate || ticket.scannedAt < firstScannedTicketDate) {
                        firstScannedTicketDate = ticket.scannedAt;
                    }
                    if (!lastScannedTicketDate || ticket.scannedAt > lastScannedTicketDate) {
                        lastScannedTicketDate = ticket.scannedAt;
                    }
                }

                if (ticket.itemId !== null && voucherItemMap.has(ticket.itemId)) {
                    totalScannedVouchers += (ticket.scannedAt ? 1 : 0);
                    totalVouchers += 1;
                } else {
                    totalScannedTickets += (ticket.scannedAt ? 1 : 0);
                    totalTickets += 1;
                }
            }, signal);
        }

        await props.webshopManager.assertCachedOrderAccess(signal);
        if (totalScannedTickets > 0 || totalScannedVouchers > 0) {
            const group: GraphViewConfiguration[] = [];
            if (totalScannedTickets > 0) {
                group.push(new GraphViewConfiguration({
                    title: $t('%a0Y'),
                    options: buildTicketDateRangeOptions(firstScannedTicketDate, lastScannedTicketDate),
                    formatter: (value: number) => value.toString(),
                    sum: true,
                    load: range => loadScanGraph(range, false),
                }));
            }

            if (totalScannedVouchers > 0) {
                group.push(new GraphViewConfiguration({
                    title: $t('%a7L'),
                    options: buildTicketDateRangeOptions(firstScannedTicketDate, lastScannedTicketDate),
                    formatter: (value: number) => value.toString(),
                    sum: true,
                    load: range => loadScanGraph(range, true),
                }));
            }
            graphConfigurations.value.push(group);
        }

        ticketStatistics.value = { totalTickets, totalScannedTickets, totalVouchers, totalScannedVouchers };
        if (syncError) {
            Toast.fromError(formDisplayError(syncError)).setTestId('statistics-fetch-error-toast').show();
        }

        if (totalOrders > 10 || totalRevenue > 50000) {
            reviewTimer = setTimeout(() => markReviewMoment(context.value.organization), 5 * 1000);
        }
    } catch (error) {
        if (!isSyncCancelled(signal, error)) {
            if (isSyncAccessDenied(error)) {
                clearStatistics();
                await props.webshopManager.rememberOrderDenial(signal, error);
                if (signal.aborted) {
                    return;
                }
            }
            reportBrowserException('browser.dashboard.webshop_statistics_view', error);
            Toast.fromError(formDisplayError(error)).show();
        }
    }
}

onBeforeUnmount(() => {
    unsubscribeAccess();
    if (reviewTimer) {
        clearTimeout(reviewTimer);
    }
});
</script>

<style lang="scss">
.webshop-statistics-view {
    .stats-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(200px, 1fr) );
        gap: 0px 15px;
    }

    .graph-grid {
       display: grid;
       grid-template-columns: repeat(auto-fit, minmax(900px, 1fr) );
       gap: 30px;

       @media (max-width: 1200px) {
            grid-template-columns: 1fr;
       }
    }

    .style-price-big {
        justify-content: right;
    }
}
</style>
