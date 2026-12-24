import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { OrganizationManager } from '@stamhoofd/frontend-application/OrganizationManager';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import { Organization, Platform, PrivateOrder, PrivateWebshop, TicketPrivate, WebshopPreview } from '@stamhoofd/structures';
import { expect, onTestFinished, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import EditWebshopLinkView from './edit/EditWebshopLinkView.vue';
import WebshopSeatingView from './orders/WebshopSeatingView.vue';
import { OrdersStore } from './repositories/WebshopOrdersRepo';
import { WebshopTicketsStore } from './repositories/WebshopTicketsRepo';
import { WebshopManager } from './WebshopManager';
import WebshopOverview from './WebshopOverview.vue';
import { pause } from './webshopOrderTestHelpers';

async function setupOrders() {
    const context = new SessionContext(Organization.create({}), Platform.create({}));
    const preview = WebshopPreview.create({ id: crypto.randomUUID() });
    const manager = new WebshopManager(context, preview);
    vi.spyOn(context.auth, 'canAccessWebshop').mockReturnValue(true);
    vi.spyOn(manager, 'verifyOrderAccess').mockResolvedValue();
    const store = new OrdersStore({ database: manager.database });
    const orders = ['a', 'b'].map((id, i) => PrivateOrder.create({ id, number: i + 1, webshopId: preview.id }));
    const key = manager.database.databaseName + ':payment-refresh:a';
    onTestFinished(async () => {
        await Storage.keyValue.removeItem(key);
        await Storage.keyValue.removeItem(key + ':recovered');
        await manager.database.delete();
    });
    await store.putAll(orders);
    await Storage.keyValue.setItem(key, crypto.randomUUID());
    return { context, manager, orders };
}

test('loads both seating orders and only refreshes the marked payment', async () => {
    const { manager, orders } = await setupOrders();
    const refresh = vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValue(orders[0].clone());
    const loaded = await manager.getAllOrdersWithPatchedTickets();
    expect(loaded.map(row => row.id).sort()).toEqual(['a', 'b']);
    expect(refresh).toHaveBeenCalledExactlyOnceWith('a', manager.syncSignal);
});

test('shows valid seats with scans before two delayed payment checks finish', async () => {
    const { manager, orders } = await setupOrders();
    const third = PrivateOrder.create({ id: 'c', number: 3, webshopId: manager.preview.id });
    await new OrdersStore({ database: manager.database }).putAll([third]);
    const key = manager.database.databaseName + ':payment-refresh:c';
    await Storage.keyValue.setItem(key, crypto.randomUUID());
    onTestFinished(async () => {
        await Storage.keyValue.removeItem(key);
        await Storage.keyValue.removeItem(key + ':recovered');
    });
    const ticket = TicketPrivate.create({ orderId: 'b', secret: 'ticket-b', index: 1, total: 1, scannedAt: new Date(1_750_000_000_000) });
    await new WebshopTicketsStore({ database: manager.database }).putAll([ticket]);
    let release!: () => void;
    const delayed = new Promise<void>(resolve => release = resolve);
    const refresh = vi.spyOn(manager.orders.apiClient, 'getByIds').mockImplementation(async () => {
        await delayed;
        return [third.clone(), orders[0].clone()];
    });
    const show = vi.fn();
    const loading = manager.getAllOrdersWithPatchedTickets(show);
    try {
        await expect.poll(() => refresh.mock.calls.length).toBeGreaterThan(0);
        expect(show).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({
            id: 'b', tickets: [expect.objectContaining({ scannedAt: ticket.scannedAt })],
        })]);
    } finally {
        release();
        await loading;
    }
    expect((await loading).map(row => row.id).sort()).toEqual(['a', 'b', 'c']);
    expect(refresh).toHaveBeenCalledOnce();
    expect(refresh.mock.calls[0][0].slice().sort()).toEqual(['a', 'c']);
});

test('keeps an unaffected reservation and its scan when another payment cannot be refreshed', async () => {
    const { manager } = await setupOrders();
    const ticket = TicketPrivate.create({ orderId: 'b', secret: 'ticket-b', index: 1, total: 1, scannedAt: new Date(1_750_000_000_000) });
    await new WebshopTicketsStore({ database: manager.database }).putAll([ticket]);
    vi.spyOn(manager.orders.apiClient, 'getById').mockRejectedValue(new Error('Offline'));
    vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementation(async ({ onResultsReceived }) => {
        await onResultsReceived([]);
    });
    const loaded = await manager.getAllOrdersWithPatchedTickets();
    await manager.orders.fetchAllUpdated();
    expect(loaded.map(row => row.id)).toEqual(['b']);
    expect(loaded[0].tickets[0]?.scannedAt).toEqual(ticket.scannedAt);
    await expect(manager.orders.get('a')).rejects.toMatchObject({ code: 'loading_failed' });
});

test('warns when changing an existing webshop link despite a payment marker on the first order', async () => {
    const { context, manager } = await setupOrders();
    const refresh = vi.spyOn(manager.orders.apiClient, 'getById');
    render(EditWebshopLinkView, {
        props: { webshopManager: manager, initialWebshop: PrivateWebshop.create({ id: manager.preview.id }) },
        global: {
            provide: { $context: context, $organizationManager: new OrganizationManager(context) },
            config: { globalProperties: { $t: (globalThis as any).$t, $domains: { getDocs: () => '#' } } as any },
            stubs: { SaveView: { template: '<section><slot /></section>' }, STInputBox: true, STErrorsDefault: true },
        },
    });
    await expect.element(page.getByText($t('%45'))).toBeVisible();
    expect(refresh).not.toHaveBeenCalled();
});

test('keeps deletion events intact for listeners after the seating view', async () => {
    const { manager, context, orders } = await setupOrders();
    vi.spyOn(manager, 'loadWebshopIfNeeded').mockResolvedValue(PrivateWebshop.create({ id: manager.preview.id }));
    vi.spyOn(manager, 'getAllOrdersWithPatchedTickets').mockResolvedValue([]);
    vi.spyOn(manager.orders, 'fetchAllUpdated').mockResolvedValue();
    render(WebshopSeatingView, {
        props: { webshopManager: manager },
        global: {
            provide: { $context: context, $organizationManager: new OrganizationManager(context), reactive_navigation_present: vi.fn() },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
            stubs: { LoadingViewTransition: true },
        },
    });
    const received = vi.fn();
    manager.orders.eventBus.addListener(received, 'deleted', received);
    onTestFinished(() => manager.orders.eventBus.removeListener(received));
    await manager.orders.eventBus.sendEvent('deleted', [orders[0]]);
    expect(received).toHaveBeenCalledExactlyOnceWith([orders[0]], 'deleted');
});

test('closing the webshop overview while loading its first request stays silent', async () => {
    const context = new SessionContext(Organization.create({}), Platform.create({}));
    const preview = WebshopPreview.create({ id: crypto.randomUUID() });
    const response = pause();
    const request = vi.spyOn(WebshopManager.prototype, 'loadWebshopIfNeeded').mockImplementationOnce(async function (this: WebshopManager) {
        const signal = this.syncSignal;
        await response.pending;
        signal.throwIfAborted();
        return PrivateWebshop.create({ id: preview.id });
    });
    const log = vi.spyOn(console, 'error');
    const toasts: Toast[] = [];
    Toast.addListener(toasts, toast => toasts.push(toast));
    onTestFinished(() => {
        Toast.removeListener(toasts);
        request.mockRestore();
        log.mockRestore();
    });
    const view = render(WebshopOverview, {
        props: { preview },
        global: {
            provide: {
                $context: context,
                $organizationManager: new OrganizationManager(context),
                navigation_currentComponent: new ComponentWithProperties(WebshopOverview, { preview }),
            },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
            stubs: { STNavigationBar: true, STList: true, BillingWarningBox: true },
        },
    });
    expect(request).toHaveBeenCalledOnce();
    await view.unmount();
    response.resume();
    await expect(request.mock.results[0].value).rejects.toMatchObject({ name: 'AbortError' });
    expect(log).not.toHaveBeenCalled();
    expect(toasts).toHaveLength(0);
});
