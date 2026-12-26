import { SimpleError } from '@stamhoofd/common-errors';
import type { GraphViewConfiguration } from '@stamhoofd/components/views/GraphViewConfiguration.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { AppManager } from '@stamhoofd/frontend-platform/AppManager';
import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import { OrderData, Platform, PrivateOrder, PrivateWebshop, TicketPrivate, WebshopPreview, WebshopTicketType } from '@stamhoofd/structures';
import { expect, onTestFinished, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, type PropType } from 'vue';
import { WebshopManager } from '../WebshopManager';
import { OrdersStore, StalePaymentError } from '../repositories/WebshopOrdersRepo';
import { WebshopSettingsKeys } from '../repositories/WebshopSettingsStore';
import { WebshopTicketPatchesStore, WebshopTicketsStore } from '../repositories/WebshopTicketsRepo';
import WebshopStatisticsView from './WebshopStatisticsView.vue';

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

    render(WebshopStatisticsView, {
        props: { webshopManager: manager },
        global: {
            provide: { $context: context },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
            stubs: { STNavigationBar: true, GraphView: true },
        },
    });
    await expect.element(page.getByTestId('statistics-orders-count')).toHaveTextContent('2');
    await expect.element(page.getByTestId('statistics-orders-average')).toHaveTextContent('€ 1,50 / bestelling');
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

    const result = render(WebshopStatisticsView, {
        props: { webshopManager: manager },
        global: {
            provide: { $context: context },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
            stubs: { STNavigationBar: true, GraphView: true },
        },
    });
    await expect.element(page.getByTestId('statistics-orders-count')).toHaveTextContent('1');
    // Asked five seconds after the statistics are loaded
    const delayed = () => timeout.mock.calls.filter(([, delay]) => delay === 5000).map(([handler]) => handler as () => void);
    if (asksReview) {
        await expect.poll(() => delayed().length).toBeGreaterThan(0);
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
    render(WebshopStatisticsView, {
        props: { webshopManager: manager },
        global: {
            provide: { $context: context },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
            stubs: { STNavigationBar: true, GraphView: true },
        },
    });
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

    render(WebshopStatisticsView, {
        props: { webshopManager: manager },
        global: {
            provide: { $context: context },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
            stubs: { STNavigationBar: true, GraphView: true },
        },
    });

    if (scenario.startsWith('denied')) {
        await expect.poll(() => toasts.at(-1)?.message).toBe(Toast.fromError(denied).message);
        expect(ticketStream).not.toHaveBeenCalled();
        expect(stream).toHaveBeenCalledTimes(scenario === 'denied orders' ? 0 : 1);
    } else if (missing) {
        await expect.poll(() => toasts.length).toBe(1);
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
    await expect.poll(() => toasts.at(-1)?.message).toBe(Toast.fromError(error).message);
    await expect.element(page.getByTestId('statistics-orders-count')).toHaveTextContent(ordersComplete ? '2' : '-');
    await expect.element(page.getByTestId('statistics-orders-average')).toHaveTextContent(ordersComplete ? '€ 1,50 / bestelling' : '-');
    await expect.element(page.getByTestId('statistics-tickets-count')).toHaveTextContent(complete ? '1' : '-');
    await expect.element(page.getByTestId('statistics-tickets-scanned')).toHaveTextContent(complete ? '1 gescand' : '-');
    expect(toasts).toHaveLength(1);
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
    render(WebshopStatisticsView, {
        props: { webshopManager: manager },
        global: {
            provide: { $context: context },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
            stubs: { STNavigationBar: true, GraphView: true },
        },
    });
    await expect.poll(() => check.mock.settledResults[0]?.type).toBe('fulfilled');
    expect.soft(stream).toHaveBeenCalledWith(expect.objectContaining({ signal }));
    expect.soft(check).toHaveBeenCalledWith(signal);
    expect(toasts).toHaveLength(0);
});

test.each(['downloaded', 'offline scan', 'offline undo'])('loads revenue, order and scan graphs from the same webshop session (%s)', async (scenario) => {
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
    let graphs: GraphViewConfiguration[][] = [];
    const GraphView = defineComponent({
        props: { configurations: { type: Array as PropType<GraphViewConfiguration[][]>, required: true } },
        setup(props) {
            graphs = props.configurations;
            return () => null;
        },
    });
    render(WebshopStatisticsView, {
        props: { webshopManager: manager },
        global: {
            provide: { $context: context },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
            stubs: { STNavigationBar: true, GraphView },
        },
    });
    await expect.poll(() => graphs.flat().length).toBe(3);
    await expect.element(page.getByTestId('statistics-tickets-scanned')).toHaveTextContent(`${expected} gescand`);
    scans.mockClear();
    const totals = await Promise.all(graphs.flat().map(async (graph) => {
        const result = await graph.load(graph.options![0]);
        return result.data[0].values.reduce((sum, value) => sum + value, 0);
    }));
    expect(totals).toEqual([order.data.totalPrice, 1, expected]);
    expect(scans).toHaveBeenCalledExactlyOnceWith(expect.any(Function), manager.syncSignal);
});

test('closing the webshop during a real graph stream is silent', async () => {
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
    const read = manager.orders.stream.bind(manager.orders);
    const stream = vi.spyOn(manager.orders, 'stream').mockImplementationOnce(read).mockImplementationOnce(async ({ signal }) => {
        manager.closeDatabase();
        signal!.throwIfAborted();
        return 0;
    });
    render(WebshopStatisticsView, {
        props: { webshopManager: manager },
        global: {
            provide: { $context: context },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
            stubs: { STNavigationBar: true },
        },
    });
    await expect.poll(() => stream.mock.settledResults[1]?.type).toBe('rejected');
    await new Promise(resolve => setTimeout(resolve, 0));
    expect.soft(log).not.toHaveBeenCalledWith(expect.objectContaining({ name: 'AbortError' }));
    expect(toasts).toHaveLength(0);
});
