import { SimpleError } from '@stamhoofd/common-errors';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { AppManager } from '@stamhoofd/frontend-platform/AppManager';
import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import { Cart, CartItem, CartItemPrice, OrderData, Organization, Platform, PrivateOrder, PrivateWebshop, Product, ProductPrice, TicketPrivate, TranslatedString, WebshopPreview, WebshopTicketType } from '@stamhoofd/structures';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, h } from 'vue';
import { WebshopManager } from '../WebshopManager';
import { Formatter } from '@stamhoofd/utility';
import { OrdersStore, StalePaymentError, WebshopOrdersRepo } from '../repositories/WebshopOrdersRepo';
import { WebshopSettingsKeys } from '../repositories/WebshopSettingsStore';
import { WebshopTicketPatchesStore, WebshopTicketsRepo, WebshopTicketsStore } from '../repositories/WebshopTicketsRepo';
import { StatisticsPeriod } from './webshopStatistics';
import WebshopStatisticsView from './WebshopStatisticsView.vue';

// The preferences of the page, such as the comparison, are shared by all webshops
beforeEach(async () => {
    await Storage.keyValue.removeItem('webshop-statistics');
});

/** Shows the values instead of drawing them. */
const chartStub = defineComponent({
    props: ['labels', 'values', 'compare'],
    setup: props => () => h('div', { 'data-testid': 'chart' }, JSON.stringify({ labels: props.labels.length, compare: props.compare?.values })),
});

function renderStatistics(manager: WebshopManager, context: SessionContext) {
    // Without this the page also downloads the webshop, for the current stock
    vi.spyOn(manager, 'loadWebshop').mockImplementation(async () => await manager.loadWebshopIfNeeded(false));
    return render(WebshopStatisticsView, {
        props: { webshopManager: manager },
        global: {
            provide: { $context: context },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
            stubs: { STNavigationBar: true, IntervalChart: chartStub },
            directives: { tooltip: () => {} },
        },
    });
}

test('recovers the remaining payment before publishing statistics after an empty sync', async () => {
    const context = new SessionContext(null, Platform.create({}));
    const preview = WebshopPreview.create({ id: crypto.randomUUID() });
    const manager = new WebshopManager(context, preview);
    vi.spyOn(context.auth, 'canAccessWebshop').mockReturnValue(true);
    vi.spyOn(manager, 'verifyOrderAccess').mockResolvedValue();
    const store = new OrdersStore({ database: manager.database });
    const orders = ['a', 'b'].map((id, i) => PrivateOrder.create({
        id, number: i + 1, webshopId: preview.id, data: OrderData.create({ administrationFee: (i + 1) * 1_0000 }),
    }));
    onTestFinished(async () => {
        await manager.database.delete();
    });
    await store.putAll(orders);
    // A different tab has already recovered the shared marker. This connection still has a pending write.
    manager.database.setUnsavedPayments('b', { baseRevision: 0, payments: new Map() });
    vi.spyOn(manager, 'loadWebshopIfNeeded').mockResolvedValue(PrivateWebshop.create({ id: preview.id }));
    vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockResolvedValue();
    const refresh = vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValue(orders[1].clone());

    renderStatistics(manager, context);
    await expect.element(page.getByTestId('statistics-orders-count').getByTestId('metric-amount')).toHaveTextContent('2');
    await expect.element(page.getByTestId('statistics-orders-average').getByTestId('metric-amount')).toHaveTextContent('€ 1,50');
    expect(refresh).toHaveBeenCalledExactlyOnceWith('b', manager.syncSignal);
    expect(manager.database.unsavedPayments.has('b')).toBe(false);
});

test.each([[499_0000, false], [501_0000, true]])('[Regression] only asks for a review with few orders above € 500 (%i)', async (revenue, asksReview) => {
    const context = new SessionContext(null, Platform.create({}));
    const preview = WebshopPreview.create({ id: crypto.randomUUID() });
    const manager = new WebshopManager(context, preview);
    vi.spyOn(context.auth, 'canAccessWebshop').mockReturnValue(true);
    vi.spyOn(manager, 'verifyOrderAccess').mockResolvedValue();
    vi.spyOn(manager, 'loadWebshopIfNeeded').mockResolvedValue(PrivateWebshop.create({ id: preview.id }));
    vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockResolvedValue();
    await new OrdersStore({ database: manager.database }).putAll([PrivateOrder.create({
        id: 'a', number: 1, webshopId: preview.id, data: OrderData.create({ administrationFee: revenue }),
    })]);
    const mark = vi.spyOn(AppManager.shared, 'markReviewMoment').mockReturnValue(undefined);
    const timeout = vi.spyOn(window, 'setTimeout');
    onTestFinished(async () => {
        timeout.mockRestore();
        mark.mockRestore();
        await manager.database.delete();
    });

    const result = renderStatistics(manager, context);
    await expect.element(page.getByTestId('statistics-orders-count').getByTestId('metric-amount')).toHaveTextContent('1');
    // Asked five seconds after the statistics are loaded
    const delayed = () => timeout.mock.calls.filter(([, delay]) => delay === 5000).map(([handler]) => handler as () => void);
    if (asksReview) {
        // The page also waits at most five seconds for the comparison
        await expect.poll(() => delayed().length).toBe(2);
    } else {
        await new Promise(resolve => setTimeout(resolve, 300));
    }
    await result.unmount();
    delayed().forEach(handler => handler());
    expect(mark).toHaveBeenCalledTimes(asksReview ? 1 : 0);
});

test('closing statistics during a ticket write does not reopen the database or show a warning', async () => {
    const context = new SessionContext(null, Platform.create({}));
    const preview = WebshopPreview.create({ id: crypto.randomUUID() });
    preview.meta.ticketType = WebshopTicketType.SingleTicket;
    const manager = new WebshopManager(context, preview);
    vi.spyOn(context.auth, 'canAccessWebshop').mockReturnValue(true);
    vi.spyOn(manager, 'verifyOrderAccess').mockResolvedValue();
    const ticket = TicketPrivate.create({ orderId: 'a', secret: 'ticket', index: 1, total: 1 });
    const request = vi.fn().mockResolvedValue({ data: { results: [ticket], next: null } });
    vi.spyOn(context, 'authenticatedServer', 'get').mockReturnValue({ request } as unknown as SessionContext['authenticatedServer']);
    vi.spyOn(manager, 'loadWebshopIfNeeded').mockResolvedValue(PrivateWebshop.create({ id: preview.id }));
    vi.spyOn(manager.orders, 'fetchAllUpdated').mockResolvedValue();
    const download = vi.spyOn(manager.tickets, 'fetchAllUpdated');
    const open = vi.spyOn(window.indexedDB, 'open');
    const toasts: Toast[] = [];
    Toast.addListener(toasts, toast => toasts.push(toast));
    const put = WebshopTicketsStore.prototype.putAll;
    const write = vi.spyOn(WebshopTicketsStore.prototype, 'putAll').mockImplementationOnce(async function (this: WebshopTicketsStore, ...args) {
        const accepted = await put.apply(this, args);
        manager.closeDatabase();
        open.mockClear();
        return accepted;
    });
    onTestFinished(async () => {
        open.mockRestore();
        write.mockRestore();
        Toast.removeListener(toasts);
        await manager.database.delete();
    });
    renderStatistics(manager, context);
    await expect.poll(() => download.mock.calls.length).toBe(1);
    await expect(download.mock.results[0].value).rejects.toMatchObject({ name: 'AbortError' });
    expect(write).toHaveBeenCalledOnce();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(open).not.toHaveBeenCalled();
    expect(toasts).toHaveLength(0);
});

test.each(['denied orders', 'denied tickets', 'stale order', 'failed ticket stream', 'complete cache', 'missing order', 'missing order after completed sync', 'missing order before first page', 'incomplete tickets', 'completed in another tab', 'tickets completed in another tab', 'tickets cleared in another tab', 'payment recovered in another tab', 'newer failed payment'])('only publishes complete offline statistics (%s)', async (scenario) => {
    const context = new SessionContext(null, Platform.create({}));
    const preview = WebshopPreview.create({ id: crypto.randomUUID() });
    preview.meta.ticketType = WebshopTicketType.SingleTicket;
    const manager = new WebshopManager(context, preview);
    vi.spyOn(context.auth, 'canAccessWebshop').mockReturnValue(true);
    vi.spyOn(manager, 'verifyOrderAccess').mockResolvedValue();
    const store = new OrdersStore({ database: manager.database });
    const toasts: Toast[] = [];
    Toast.addListener(toasts, toast => toasts.push(toast));
    onTestFinished(async () => {
        Toast.removeListener(toasts);
        await Storage.keyValue.removeItem(`${manager.database.databaseName}:payment-refresh:b`);
        await Storage.keyValue.removeItem(manager.database.databaseName + ':payment-refresh:b:recovered');
        await manager.database.delete();
    });

    const orders = ['a', 'b'].map((id, i) => PrivateOrder.create({
        id, number: i + 1, webshopId: preview.id, data: OrderData.create({ administrationFee: (i + 1) * 1_0000 }),
    }));
    const missing = scenario.startsWith('missing order');
    const completedElsewhere = scenario === 'completed in another tab';
    const ticketsCompletedElsewhere = scenario === 'tickets completed in another tab';
    const ticketsCleared = scenario === 'tickets cleared in another tab';
    const beforePage = scenario === 'missing order before first page';
    if (missing) {
        if (beforePage) {
            await store.putAll([orders[0]]);
        }
        if (beforePage || scenario === 'missing order after completed sync') {
            await manager.orders.apiClient.state.setCompleted();
            await manager.settings.set(WebshopSettingsKeys.TicketsSyncCompleted, true);
        }
        await Storage.keyValue.setItem(manager.database.databaseName + ':payment-refresh:b', crypto.randomUUID());
    } else if (completedElsewhere || ticketsCompletedElsewhere || ticketsCleared) {
        const second = new WebshopManager(context, preview);
        try {
            await manager.orders.apiClient.state.load();
            await new OrdersStore({ database: second.database }).putAll(orders);
            await second.orders.apiClient.state.setCompleted();
            await second.settings.set(WebshopSettingsKeys.TicketsSyncCompleted, !ticketsCleared);
            if (!completedElsewhere) {
                await manager.orders.apiClient.state.setCompleted();
            }
            expect(manager.orders.hasCompletedSync).toBe(!completedElsewhere);
            if (ticketsCleared) {
                vi.spyOn(manager.tickets, 'hasCompletedSync', 'get').mockReturnValue(true);
            }
        } finally {
            second.database.close();
        }
    } else {
        await store.putAll(orders);
        await manager.orders.apiClient.state.setCompleted();
        const synced = scenario !== 'incomplete tickets';
        await manager.settings.set(WebshopSettingsKeys.TicketsSyncCompleted, synced);
        vi.spyOn(manager.tickets, 'hasCompletedSync', 'get').mockReturnValue(synced);
    }
    const recovered = scenario === 'payment recovered in another tab';
    const newer = scenario === 'newer failed payment';
    if (scenario === 'stale order' || recovered || newer) {
        await store.invalidatePayments(['b'], { baseRevision: 0, payments: new Map() });
    }
    const refresh = vi.spyOn(manager.orders.apiClient, 'getById');
    if (recovered || newer) {
        const second = new WebshopManager(context, preview);
        try {
            vi.spyOn(second.database, 'unsavedPayments', 'get').mockReturnValue(new Map());
            vi.spyOn(second.orders.apiClient, 'getById').mockResolvedValueOnce(orders[1].clone());
            await second.orders.fetchById('b');
        } finally {
            second.database.close();
        }
        expect(manager.database.unsavedPayments.has('b')).toBe(true);
        if (newer) {
            await store.invalidatePayments(['b'], { baseRevision: 1, payments: new Map() });
        }
    }

    const offline = new SimpleError({ code: 'network_error', message: 'Offline' });
    const denied = new SimpleError({ code: 'permission_denied', statusCode: 403, message: 'Access denied', human: 'Geen toegang' });
    const ticketError = new SimpleError({ code: 'loading_failed', message: 'Failed to read tickets', human: 'Tickets niet beschikbaar' });
    vi.spyOn(manager, 'loadWebshopIfNeeded').mockResolvedValue(PrivateWebshop.create({ id: preview.id }));
    if (missing && !beforePage) {
        vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await onResultsReceived(orders);
        });
        vi.spyOn(manager.orders.apiClient, 'getById').mockRejectedValueOnce(offline);
    } else {
        vi.spyOn(manager.orders, 'fetchAllUpdated').mockRejectedValue(scenario === 'denied orders' ? denied : offline);
    }
    const stream = vi.spyOn(manager.orders, 'stream');
    vi.spyOn(manager.tickets, 'fetchAllUpdated').mockRejectedValue(scenario === 'denied tickets' ? denied : offline);
    const ticketStream = vi.spyOn(manager.tickets, 'streamAll').mockImplementation(async (callback) => {
        callback(TicketPrivate.create({ orderId: 'a', secret: 'ticket', index: 1, total: 1, scannedAt: new Date() }));
        if (scenario === 'failed ticket stream') {
            throw ticketError;
        }
    });

    renderStatistics(manager, context);

    const failure = page.getByTestId('statistics-failed');
    if (scenario.startsWith('denied')) {
        await expect.element(failure).toHaveTextContent('Geen toegang');
        expect(ticketStream).not.toHaveBeenCalled();
        expect(stream).toHaveBeenCalledTimes(scenario === 'denied orders' ? 0 : 1);
    } else if (missing) {
        await expect.element(failure).toBeInTheDocument();
        expect((await store.get('a'))?.id).toBe('a');
        if (!beforePage) {
            expect(manager.orders.hasCompletedSync).toBe(false);
        }
    } else {
        await expect.poll(() => stream.mock.calls.length).toBe(1);
    }
    if (scenario === 'stale order' || newer) {
        await expect(stream.mock.results[0].value).rejects.toMatchObject({ orderId: 'b', delivered: 1 });
    }
    const complete = recovered || scenario === 'complete cache' || completedElsewhere || ticketsCompletedElsewhere;
    const ordersComplete = complete || ticketsCleared || scenario === 'incomplete tickets' || scenario === 'failed ticket stream';
    const error = scenario.startsWith('denied') ? denied : scenario === 'stale order' || newer ? new StalePaymentError('b') : scenario === 'failed ticket stream' ? ticketError : offline;
    const scanned = page.getByTestId('statistics-tickets-scanned').getByTestId('metric-amount');
    if (ordersComplete) {
        // The orders are complete: a message says that something is missing
        await expect.poll(() => toasts.map(toast => toast.message)).toEqual([complete ? Toast.fromError(error).message : 'De gescande tickets konden niet geladen worden. ' + Toast.fromError(error).message]);
        await expect.element(page.getByTestId('statistics-orders-count').getByTestId('metric-amount')).toHaveTextContent('2');
        await expect.element(page.getByTestId('statistics-orders-average').getByTestId('metric-amount')).toHaveTextContent('€ 1,50');
    } else {
        // No numbers at all, instead of numbers that are too low
        await expect.element(failure).toHaveTextContent(Toast.fromError(error).message);
        await expect.element(page.getByTestId('statistics-orders-count').getByTestId('metric-amount')).not.toBeInTheDocument();
        expect(toasts).toHaveLength(0);
    }
    if (complete) {
        await expect.element(scanned).toHaveTextContent('1');
        await expect.element(page.getByTestId('statistics-tickets-scanned').getByTestId('metric-description')).toHaveTextContent('van één ticket');
    } else {
        await expect.element(scanned).not.toBeInTheDocument();
    }
    expect(refresh).toHaveBeenCalledTimes(missing && !beforePage ? 1 : 0);
    if (recovered || newer) {
        expect(manager.database.unsavedPayments.has('b')).toBe(newer);
    }
    if (complete) {
        expect(toasts[0].testId).toBe('statistics-fetch-error-toast');
    }
});

test('closing during the statistics payment check stops the offline warning', async () => {
    const context = new SessionContext(null, Platform.create({}));
    const preview = WebshopPreview.create({ id: crypto.randomUUID() });
    const manager = new WebshopManager(context, preview);
    vi.spyOn(context.auth, 'canAccessWebshop').mockReturnValue(true);
    vi.spyOn(manager, 'verifyOrderAccess').mockResolvedValue();
    const signal = manager.syncSignal;
    await manager.settings.set(WebshopSettingsKeys.OrdersSyncCompleted, true);
    vi.spyOn(manager, 'loadWebshopIfNeeded').mockResolvedValue(PrivateWebshop.create({ id: preview.id }));
    vi.spyOn(manager.orders, 'fetchAllUpdated').mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
    const stream = vi.spyOn(manager.orders, 'stream').mockResolvedValue(0);
    const check = vi.spyOn(manager.orders, 'hasUnresolvedPayments').mockImplementationOnce(async () => {
        manager.closeDatabase();
        return true;
    });
    const toasts: Toast[] = [];
    Toast.addListener(toasts, toast => toasts.push(toast));
    onTestFinished(async () => {
        Toast.removeListener(toasts);
        await manager.database.delete();
    });
    renderStatistics(manager, context);
    await expect.poll(() => check.mock.settledResults[0]?.type).toBe('fulfilled');
    expect.soft(stream).toHaveBeenCalledWith(expect.objectContaining({ signal }));
    expect.soft(check).toHaveBeenCalledWith(signal);
    expect(toasts).toHaveLength(0);
});

test.each(['downloaded', 'offline scan', 'offline undo'])('counts revenue, orders and scans from the same webshop session (%s)', async (scenario) => {
    const context = new SessionContext(null, Platform.create({}));
    const preview = WebshopPreview.create({ id: crypto.randomUUID() });
    preview.meta.ticketType = WebshopTicketType.SingleTicket;
    const manager = new WebshopManager(context, preview);
    vi.spyOn(context.auth, 'canAccessWebshop').mockReturnValue(true);
    vi.spyOn(manager, 'verifyOrderAccess').mockResolvedValue();
    onTestFinished(async () => {
        await manager.database.delete();
    });
    const order = PrivateOrder.create({ id: 'a', number: 1, webshopId: preview.id, data: OrderData.create({ administrationFee: 1_0000 }) });
    const ticket = TicketPrivate.create({ orderId: order.id, secret: 'ticket', index: 1, total: 1, scannedAt: new Date() });
    await new OrdersStore({ database: manager.database }).putAll([order]);
    await new WebshopTicketsStore({ database: manager.database }).putAll([ticket]);
    vi.spyOn(manager, 'loadWebshopIfNeeded').mockResolvedValue(PrivateWebshop.create({ id: preview.id }));
    vi.spyOn(manager.orders, 'fetchAllUpdated').mockResolvedValue();
    vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
    const expected = scenario === 'offline scan' ? 2 : 1;
    if (scenario !== 'downloaded') {
        const second = TicketPrivate.create({ orderId: order.id, secret: 'other', index: 2, total: 2, scannedAt: scenario === 'offline scan' ? null : new Date() });
        await new WebshopTicketsStore({ database: manager.database }).putAll([second]);
        await new WebshopTicketPatchesStore({ database: manager.database }).putAll([
            TicketPrivate.patch({ id: second.id, secret: second.secret, scannedAt: scenario === 'offline scan' ? new Date() : null }),
        ]);
        await manager.settings.set(WebshopSettingsKeys.TicketsSyncCompleted, true);
        vi.mocked(manager.tickets.fetchAllUpdated).mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
    }
    const scans = vi.spyOn(manager.tickets, 'streamAll');
    renderStatistics(manager, context);
    await expect.element(page.getByTestId('statistics-tickets-scanned').getByTestId('metric-amount')).toHaveTextContent(`${expected}`);
    await expect.element(page.getByTestId('graph-value').getByTestId('metric-amount')).toHaveTextContent('€ 1');
    await expect.element(page.getByTestId('statistics-orders-count').getByTestId('metric-amount')).toHaveTextContent('1');
    expect(scans).toHaveBeenCalledExactlyOnceWith(expect.any(Function), manager.syncSignal);
});

test('closing the webshop while the orders are read is silent', async () => {
    const context = new SessionContext(null, Platform.create({}));
    const preview = WebshopPreview.create({ id: crypto.randomUUID() });
    const manager = new WebshopManager(context, preview);
    vi.spyOn(context.auth, 'canAccessWebshop').mockReturnValue(true);
    vi.spyOn(manager, 'verifyOrderAccess').mockResolvedValue();
    vi.spyOn(manager, 'loadWebshopIfNeeded').mockResolvedValue(PrivateWebshop.create({ id: preview.id }));
    vi.spyOn(manager.orders, 'fetchAllUpdated').mockResolvedValue();
    vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
    const toasts: Toast[] = [];
    Toast.addListener(toasts, toast => toasts.push(toast));
    const log = vi.spyOn(console, 'error');
    onTestFinished(async () => {
        log.mockRestore();
        Toast.removeListener(toasts);
        await manager.database.delete();
    });
    const order = PrivateOrder.create({ id: 'a', number: 1, webshopId: preview.id });
    await new OrdersStore({ database: manager.database }).putAll([order]);
    const stream = vi.spyOn(manager.orders, 'stream').mockImplementationOnce(async ({ signal }) => {
        manager.closeDatabase();
        signal!.throwIfAborted();
        return 0;
    });
    renderStatistics(manager, context);
    await expect.poll(() => stream.mock.settledResults[0]?.type).toBe('rejected');
    await new Promise(resolve => setTimeout(resolve, 0));
    expect.soft(log).not.toHaveBeenCalledWith(expect.objectContaining({ name: 'AbortError' }));
    expect(toasts).toHaveLength(0);
});

/** A webshop with an order of two articles, and one ticket that is not scanned. */
async function openStatistics(organization: Organization | null = null) {
    const context = new SessionContext(organization, Platform.create({}));
    const preview = WebshopPreview.create({ id: crypto.randomUUID() });
    preview.meta.ticketType = WebshopTicketType.SingleTicket;
    const manager = new WebshopManager(context, preview);
    vi.spyOn(context.auth, 'canAccessWebshop').mockReturnValue(true);
    vi.spyOn(manager, 'verifyOrderAccess').mockResolvedValue();
    onTestFinished(async () => {
        await manager.database.delete();
    });
    const products = [['Toegang', 10_0000], ['Drankkaart', 20_0000]].map(([name, price]) => Product.create({ name: TranslatedString.create(name as string), prices: [ProductPrice.create({ price: price as number })] }));
    const items = products.map(product => CartItem.create({ product, productPrice: product.prices[0], calculatedPrices: [CartItemPrice.create({ price: product.prices[0].price })] }));
    const order = PrivateOrder.create({ id: 'a', number: 1, webshopId: preview.id, data: OrderData.create({ cart: Cart.create({ items }) }) });
    const ticket = TicketPrivate.create({ orderId: order.id, secret: 'ticket', index: 1, total: 1 });
    await new OrdersStore({ database: manager.database }).putAll([order]);
    await new WebshopTicketsStore({ database: manager.database }).putAll([ticket]);
    vi.spyOn(manager, 'loadWebshopIfNeeded').mockResolvedValue(PrivateWebshop.create({ id: preview.id, products }));
    vi.spyOn(manager.orders, 'fetchAllUpdated').mockResolvedValue();
    vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
    return { manager, context, ticket };
}

test('choosing an article only counts that article, until the choice is cleared', async () => {
    const { manager, context } = await openStatistics();
    renderStatistics(manager, context);
    const revenue = page.getByTestId('graph-value').getByTestId('metric-amount');
    await expect.element(revenue).toHaveTextContent('€ 30');
    await page.getByTestId('statistics-product-row').filter({ hasText: 'Toegang' }).click();
    await expect.element(revenue).toHaveTextContent('€ 10');
    // A payment is for the whole order
    await expect.element(page.getByTestId('statistics-payment-status')).not.toBeInTheDocument();
    await page.getByTestId('statistics-clear').click();
    await expect.element(revenue).toHaveTextContent('€ 30');
});

test('[Regression] a phone also shows which article is chosen', async () => {
    const { innerWidth, innerHeight } = window;
    await page.viewport(393, 852);
    onTestFinished(async () => {
        await page.viewport(innerWidth, innerHeight);
    });
    const { manager, context } = await openStatistics();
    renderStatistics(manager, context);
    await page.getByTestId('statistics-product-row').filter({ hasText: 'Toegang' }).click();
    await expect.element(page.getByTestId('filter-pill')).toHaveTextContent('Toegang');
    await expect.element(page.getByTestId('graph-value').getByTestId('metric-amount')).toHaveTextContent('€ 10');
});

test('shows a new scan by itself', async () => {
    const { manager, context, ticket } = await openStatistics();
    renderStatistics(manager, context);
    await expect.element(page.getByTestId('graph-value').getByTestId('metric-amount')).toHaveTextContent('€ 30');
    await expect.element(page.getByTestId('statistics-tickets-scanned').getByTestId('metric-amount')).not.toBeInTheDocument();
    ticket.scannedAt = new Date();
    vi.spyOn(manager, 'syncAll').mockImplementation(async () => {
        await new WebshopTicketsStore({ database: manager.database }).putAll([ticket]);
        await manager.settings.set(WebshopSettingsKeys.TicketsChangeToken, crypto.randomUUID());
    });
    // Coming back to the page does not wait for the next update
    document.dispatchEvent(new Event('visibilitychange'));
    await expect.element(page.getByTestId('statistics-tickets-scanned').getByTestId('metric-amount')).toHaveTextContent('1');
    // The update already downloaded everything
    expect(manager.orders.fetchAllUpdated).toHaveBeenCalledOnce();
});

test('[Regression] shows a changed webshop by itself, also without new orders', async () => {
    const { manager, context } = await openStatistics();
    const webshop = await manager.loadWebshopIfNeeded(false);
    vi.spyOn(manager, 'syncAll').mockResolvedValue();
    manager.webshop = webshop;
    renderStatistics(manager, context);
    const row = page.getByTestId('statistics-product-row');
    await expect.element(row.filter({ hasText: 'Toegang' })).toBeInTheDocument();
    manager.webshop = webshop.clone();
    manager.webshop.products[0].name = TranslatedString.create('Inkom');
    document.dispatchEvent(new Event('visibilitychange'));
    await expect.element(row.filter({ hasText: 'Inkom' })).toBeInTheDocument();
});

test('loads again after a failure', async () => {
    const { manager, context } = await openStatistics();
    vi.mocked(manager.orders.fetchAllUpdated).mockRejectedValueOnce(new SimpleError({ code: 'network_error', message: 'Offline' }));
    renderStatistics(manager, context);
    await page.getByTestId('statistics-failed').getByRole('button').click();
    await expect.element(page.getByTestId('graph-value').getByTestId('metric-amount')).toHaveTextContent('€ 30');
});

test('[Regression] trying again waits for an update that is still running', async () => {
    const { manager, context } = await openStatistics();
    let finish!: () => void;
    const download = vi.mocked(manager.orders.fetchAllUpdated).mockRejectedValueOnce(new SimpleError({ code: 'network_error', message: 'Offline' })).mockReturnValueOnce(new Promise(resolve => finish = resolve));
    renderStatistics(manager, context);
    const button = page.getByTestId('statistics-failed').getByRole('button');
    await expect.element(button).toBeInTheDocument();
    document.dispatchEvent(new Event('visibilitychange'));
    await expect.poll(() => download.mock.calls.length).toBe(2);
    const element = button.element() as HTMLElement;
    element.click();
    element.click();
    // Shows that something happens while it waits
    await expect.element(button).not.toBeInTheDocument();
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(download).toHaveBeenCalledTimes(2);
    finish();
    await expect.poll(() => download.mock.calls.length).toBe(3);
    await expect.element(page.getByTestId('graph-value').getByTestId('metric-amount')).toHaveTextContent('€ 30');
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(download).toHaveBeenCalledTimes(3);
});

test('[Regression] the prices of an article that has one price now are no buttons', async () => {
    const { manager, context } = await openStatistics();
    const product = Product.create({ name: TranslatedString.create('Toegang'), prices: ['Volwassene', 'Kind'].map(name => ProductPrice.create({ name: TranslatedString.create(name), price: 10_0000 })) });
    const items = product.prices.map(productPrice => CartItem.create({ product, productPrice, calculatedPrices: [CartItemPrice.create({ price: 10_0000 })] }));
    await new OrdersStore({ database: manager.database }).putAll([PrivateOrder.create({ id: 'a', number: 1, webshopId: manager.preview.id, data: OrderData.create({ cart: Cart.create({ items }) }) })]);
    vi.mocked(manager.loadWebshopIfNeeded).mockResolvedValue(PrivateWebshop.create({ products: [Product.create({ ...product, prices: [product.prices[0]] })] }));
    renderStatistics(manager, context);
    await expect.element(page.getByTestId('statistics-product-row').first()).toHaveTextContent('Kind');
    await expect.element(page.getByTestId('statistics-price')).not.toBeInTheDocument();
});

test('[Regression] shows the page once a webshop without orders loads after a failure', async () => {
    const { manager, context } = await openStatistics();
    vi.spyOn(manager.orders, 'stream').mockResolvedValue(0);
    vi.spyOn(manager, 'syncAll').mockResolvedValue();
    vi.mocked(manager.orders.fetchAllUpdated).mockRejectedValueOnce(new SimpleError({ code: 'network_error', message: 'Offline' }));
    manager.preview.meta.ticketType = WebshopTicketType.None;
    renderStatistics(manager, context);
    await expect.element(page.getByTestId('statistics-failed')).toBeInTheDocument();
    document.dispatchEvent(new Event('visibilitychange'));
    await expect.element(page.getByTestId('graph-value').getByTestId('metric-amount')).toHaveTextContent('€ 0');
});

test('[Regression] stops looking for new orders when the page is closed while it loads', async () => {
    const { manager, context } = await openStatistics();
    let finish!: () => void;
    const download = vi.mocked(manager.orders.fetchAllUpdated).mockReturnValueOnce(new Promise(resolve => finish = resolve));
    const read = vi.spyOn(manager, 'assertCachedOrderAccess');
    const timeout = vi.spyOn(window, 'setTimeout');
    onTestFinished(() => timeout.mockRestore());
    const result = renderStatistics(manager, context);
    await expect.poll(() => download.mock.calls.length).toBe(1);
    await result.unmount();
    finish();
    await expect.poll(() => read.mock.settledResults.filter(({ type }) => type === 'fulfilled').length)
        // Before and after reading the tickets, and at the end
        .toBe(4);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(timeout.mock.calls.filter(([, delay]) => delay! >= 15_000)).toHaveLength(0);
});

test('[Regression] the period moves along when the page stays open after midnight', async () => {
    const { manager, context } = await openStatistics();
    await Storage.keyValue.setItem('webshop-statistics', JSON.stringify({ period: StatisticsPeriod.Today }));
    vi.spyOn(manager, 'syncAll').mockResolvedValue();
    renderStatistics(manager, context);
    const revenue = page.getByTestId('graph-value').getByTestId('metric-amount');
    await expect.element(revenue).toHaveTextContent('€ 30');
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 24 * 60 * 60 * 1000 });
    onTestFinished(() => {
        vi.useRealTimers();
    });
    document.dispatchEvent(new Event('visibilitychange'));
    await expect.element(revenue).toHaveTextContent('€ 0');
});

test.each([[true, true], [false, false]])('[Regression] only compares with webshops whose statistics the user can open (%s)', async (canRead, isShown) => {
    const other = WebshopPreview.create({ id: crypto.randomUUID() });
    const { manager, context } = await openStatistics(Organization.create({ webshops: [other] }));
    // Without read access, the user can still scan the tickets of the other webshop
    vi.mocked(context.auth.canAccessWebshop).mockImplementation((webshop, _, includesScanning = true) => webshop.id !== other.id || canRead || includesScanning);
    renderStatistics(manager, context);
    await expect.element(page.getByTestId('graph-value').getByTestId('metric-amount')).toHaveTextContent('€ 30');
    const button = page.getByRole('button', { name: 'Vergelijken met' });
    if (isShown) {
        await expect.element(button).toBeInTheDocument();
    } else {
        await expect.element(button).not.toBeInTheDocument();
    }
});

/** A number of days ago, or later with a negative number. */
function daysAgo(days: number, hours = 0) {
    return Formatter.luxon().minus({ days, hours }).toJSDate();
}

/** Two webshops with orders of € 10, with the first one compared with the second one. */
async function openComparison(dates: Date[], otherDates: Date[], { names = ['', 'Vorig jaar'], comparison, trial }: { names?: [string, string]; comparison?: string | null; trial?: string } = {}) {
    const other = WebshopPreview.create({ id: crypto.randomUUID() });
    other.meta.name = TranslatedString.create(names[1]);
    other.createdAt = daysAgo(400);
    other.meta.ticketType = WebshopTicketType.SingleTicket;
    // A newer webshop without orders
    const trialPreview = WebshopPreview.create({ id: crypto.randomUUID(), createdAt: daysAgo(100) });
    trialPreview.meta.name = TranslatedString.create(trial ?? '');
    const context = new SessionContext(Organization.create({ webshops: trial ? [trialPreview, other] : [other] }), Platform.create({}));
    const manager = new WebshopManager(context, WebshopPreview.create({ id: crypto.randomUUID() }));
    manager.preview.meta.name = TranslatedString.create(names[0]);
    const webshop = PrivateWebshop.create({ meta: manager.preview.meta, products: [Product.create({ name: TranslatedString.create('Toegang') })] });
    manager.webshop = webshop;
    const otherManager = new WebshopManager(context, other);
    vi.spyOn(context.auth, 'canAccessWebshop').mockReturnValue(true);
    vi.spyOn(WebshopManager.prototype, 'verifyOrderAccess').mockResolvedValue();
    vi.spyOn(WebshopManager.prototype, 'loadWebshopIfNeeded').mockResolvedValue(webshop);
    vi.spyOn(WebshopManager.prototype, 'loadWebshop').mockResolvedValue(webshop);
    const download = vi.spyOn(WebshopOrdersRepo.prototype, 'fetchAllUpdated').mockResolvedValue();
    const downloadTickets = vi.spyOn(WebshopTicketsRepo.prototype, 'fetchAllUpdated').mockResolvedValue();
    const read = vi.spyOn(WebshopOrdersRepo.prototype, 'stream');
    let result: ReturnType<typeof renderStatistics> | null = null;
    onTestFinished(async () => {
        await result?.unmount();
        vi.restoreAllMocks();
        await manager.database.delete();
        await otherManager.database.delete();
        await new WebshopManager(context, trialPreview).database.delete();
    });
    for (const [{ database, preview }, orderDates] of [[manager, dates], [otherManager, otherDates]] as const) {
        await new OrdersStore({ database }).putAll(orderDates.map((createdAt, index) => PrivateOrder.create({ id: `${preview.id}-${index}`, number: index + 1, webshopId: preview.id, createdAt, data: OrderData.create({ administrationFee: 10_0000 }) })));
    }
    if (comparison !== null) {
        await Storage.keyValue.setItem('webshop-statistics-comparison-' + manager.preview.id, comparison ?? 'webshop:' + other.id);
    }
    result = renderStatistics(manager, context);
    await expect.poll(() => read.mock.settledResults.filter(({ type }) => type === 'fulfilled').length).toBe(comparison && !comparison.startsWith('webshop:') ? 1 : trial ? 3 : 2);
    return { manager, otherManager, download, downloadTickets, read, revenue: page.getByRole('tab', { name: 'Omzet' }) };
}

test('[Regression] compares with the orders of another webshop, without its tickets', async () => {
    const { revenue, downloadTickets } = await openComparison([daysAgo(3), daysAgo(2)], [daysAgo(13)]);
    // Nothing is paid yet, which stays visible next to the comparison
    await expect.element(revenue).toHaveTextContent(/€ 20.*100%.*€ 10.*€ 20 openstaand/);
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(downloadTickets).not.toHaveBeenCalled();
    await expect.element(revenue).toHaveTextContent('100%');
});

test('[Regression] a webshop without orders is not compared with the final result of another one', async () => {
    const { revenue } = await openComparison([], [daysAgo(13), daysAgo(12)]);
    await expect.element(revenue).toHaveTextContent('€ 0');
    await new Promise(resolve => setTimeout(resolve, 100));
    await expect.element(revenue).not.toHaveTextContent('%');
    await expect.element(revenue).not.toHaveTextContent('€ 20');
});

test('[Regression] shows no difference with a webshop that started later', async () => {
    const { revenue } = await openComparison([daysAgo(300), daysAgo(200)], [daysAgo(5)]);
    await expect.element(revenue).toHaveTextContent(/€ 20.*€ 10/);
    await expect.element(revenue).not.toHaveTextContent('%');
});

test('[Regression] the comparison moves along while the page stays open without new orders', async () => {
    // Ten days later, the last order is made in three hours
    const { manager, revenue } = await openComparison([daysAgo(3)], [daysAgo(13), daysAgo(10, -3)]);
    vi.spyOn(manager, 'syncAll').mockResolvedValue();
    await expect.element(revenue).toHaveTextContent(/€ 10.*€ 10/);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 6 * 60 * 60 * 1000 });
    onTestFinished(() => {
        vi.useRealTimers();
    });
    document.dispatchEvent(new Event('visibilitychange'));
    await expect.element(revenue).toHaveTextContent(/€ 10.*50%.*€ 20/);
});

test('[Regression] hides the other webshop as soon as its access is gone', async () => {
    const toasts: Toast[] = [];
    Toast.addListener(toasts, toast => toasts.push(toast));
    onTestFinished(() => Toast.removeListener(toasts));
    const { otherManager, revenue } = await openComparison([daysAgo(3), daysAgo(2)], [daysAgo(13)]);
    await expect.element(revenue).toHaveTextContent('100%');
    await otherManager.rememberOrderDenial(otherManager.syncSignal);
    await expect.element(revenue).not.toHaveTextContent('100%');
    await expect.element(revenue).toHaveTextContent('€ 20');
    await expect.element(page.getByRole('button', { name: 'Vergelijken met: Niet vergelijken' })).toBeInTheDocument();
    // A message about the connection of an earlier test can still follow
    expect(toasts.filter(toast => toast.message.includes('geen toegang'))).toHaveLength(1);
});

test('[Regression] own dates that cannot be read do not reset the other choices', async () => {
    const { manager, context } = await openStatistics();
    await Storage.keyValue.setItem('webshop-statistics', JSON.stringify({ period: StatisticsPeriod.Today }));
    await Storage.keyValue.setItem('webshop-statistics-range-' + manager.preview.id, '{oops');
    renderStatistics(manager, context);
    await expect.element(page.getByRole('button', { name: 'Vandaag' })).toBeInTheDocument();
});

test('compares with a similar webshop by itself', async () => {
    const { revenue } = await openComparison([daysAgo(3), daysAgo(2)], [daysAgo(13)], { names: ['Toneel 2027', 'Toneel 2026'], comparison: null });
    await expect.element(revenue).toHaveTextContent('100%');
    await expect.element(page.getByRole('button', { name: 'Vergelijken met: vs Toneel 2026' })).toBeInTheDocument();
});

test('does not compare with a similar webshop without orders', async () => {
    const { revenue } = await openComparison([daysAgo(3)], [], { names: ['Toneel 2027', 'Toneel 2026'], comparison: null });
    await expect.element(revenue).toHaveTextContent('€ 10');
    await expect.element(page.getByRole('button', { name: 'Vergelijken met: Niet vergelijken' })).toBeInTheDocument();
    await expect.element(revenue).not.toHaveTextContent('%');
});

test('compares with an older webshop when nothing was sold in the newest one', async () => {
    const { revenue } = await openComparison([daysAgo(3), daysAgo(2)], [daysAgo(13)], { names: ['Toneel 2027', 'Toneel 2025'], comparison: null, trial: 'Toneel 2026' });
    await expect.element(revenue).toHaveTextContent('100%');
    await expect.element(page.getByRole('button', { name: 'Vergelijken met: vs Toneel 2025' })).toBeInTheDocument();
});

test('does not compare with a similar webshop when the user turned that off', async () => {
    const { revenue } = await openComparison([daysAgo(3)], [daysAgo(13)], { names: ['Toneel 2027', 'Toneel 2026'], comparison: 'none' });
    await expect.element(revenue).toHaveTextContent('€ 10');
    await new Promise(resolve => setTimeout(resolve, 100));
    await expect.element(revenue).not.toHaveTextContent('%');
});

test('[Regression] follows the other webshop, and says when its newest orders are missing', async () => {
    const { manager, otherManager, download, revenue } = await openComparison([daysAgo(3), daysAgo(2)], [daysAgo(13)]);
    vi.spyOn(manager, 'syncAll').mockResolvedValue();
    await expect.element(revenue).toHaveTextContent('100%');
    const order = PrivateOrder.create({ id: 'later', number: 2, webshopId: otherManager.preview.id, createdAt: daysAgo(12.5), data: OrderData.create({ administrationFee: 30_0000 }) });
    await new OrdersStore({ database: otherManager.database }).putAll([order]);
    await otherManager.settings.set(WebshopSettingsKeys.OrdersSyncCompleted, true);
    const warning = page.getByText('De nieuwste bestellingen van Vorig jaar konden niet geladen worden.');
    await expect.element(warning).not.toBeInTheDocument();
    download.mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
    document.dispatchEvent(new Event('visibilitychange'));
    await expect.element(revenue).toHaveTextContent('€ 40');
    await expect.element(warning).toBeInTheDocument();
});

test('[Regression] only reads the orders of the other webshop again when they changed', async () => {
    const { manager, download, read, revenue } = await openComparison([daysAgo(3), daysAgo(2)], [daysAgo(13)]);
    vi.spyOn(manager, 'syncAll').mockResolvedValue();
    await expect.element(revenue).toHaveTextContent('100%');
    const count = download.mock.calls.length;
    document.dispatchEvent(new Event('visibilitychange'));
    await expect.poll(() => download.mock.calls.length).toBe(count + 1);
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(read).toHaveBeenCalledTimes(2);
    await expect.element(revenue).toHaveTextContent('100%');
});

test('explains why it cannot compare with a filter on the payment status, and compares again without it', async () => {
    const { revenue } = await openComparison([daysAgo(3), daysAgo(2)], [daysAgo(13)]);
    await expect.element(revenue).toHaveTextContent('100%');
    await page.getByTestId('statistics-payment-status').getByTestId('statistics-product-row').first().click();
    const message = page.getByText('Vergelijken kan niet met een filter op betaalstatus');
    await expect.element(message).toBeInTheDocument();
    await expect.element(revenue).not.toHaveTextContent('%');
    await page.getByTestId('statistics-clear').click();
    await expect.element(message).not.toBeInTheDocument();
    await expect.element(revenue).toHaveTextContent('100%');
});

test('explains that the other webshop does not have the chosen article', async () => {
    const { revenue } = await openComparison([daysAgo(3), daysAgo(2)], [daysAgo(13)]);
    await expect.element(revenue).toHaveTextContent('100%');
    await page.getByTestId('statistics-product-row').filter({ hasText: 'Toegang' }).click();
    await expect.element(page.getByText('Vorig jaar heeft de artikels uit je filter niet')).toBeInTheDocument();
    await expect.element(revenue).not.toHaveTextContent('%');
});

test.each([[StatisticsPeriod.All, true], [StatisticsPeriod.Today, false]])('shows what is still available and what was ordered today, but not for a period (%s)', async (period, isShown) => {
    const { manager, context } = await openStatistics();
    await Storage.keyValue.setItem('webshop-statistics', JSON.stringify({ period }));
    const { products } = await manager.loadWebshopIfNeeded(false);
    for (const product of products) {
        product.stock = 10;
        product.usedStock = 1;
    }
    manager.webshop = PrivateWebshop.create({ products });
    renderStatistics(manager, context);
    const items = page.getByRole('tab', { name: 'Verkochte artikels' });
    await expect.element(items).toHaveTextContent('2');
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(items.element().textContent?.includes('18 beschikbaar')).toBe(isShown);
    expect(page.getByRole('tab', { name: 'Bestellingen' }).element().textContent?.includes('1 vandaag')).toBe(isShown);
});

test('[Regression] after today, last year does not repeat the orders of this year', async () => {
    await Storage.keyValue.setItem('webshop-statistics', JSON.stringify({ period: StatisticsPeriod.Year, display: 'Month' }));
    await openComparison([daysAgo(200), daysAgo(20), daysAgo(500)], [], { comparison: 'year' });
    const getChart = () => JSON.parse(page.getByTestId('chart').element().textContent!) as { labels: number; compare?: (number | null)[] };
    await expect.poll(() => getChart().compare?.reduce((total, value) => total! + (value ?? 0), 0)).toBe(10_0000);
    expect(getChart().labels).toBeLessThanOrEqual(13);
});
