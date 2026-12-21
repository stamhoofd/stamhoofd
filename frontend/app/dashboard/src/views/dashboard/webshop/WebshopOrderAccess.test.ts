import { SimpleError } from '@stamhoofd/common-errors';
import { TableObjectFetcher } from '@stamhoofd/components/tables/classes/TableObjectFetcher';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { PrivateOrderWithTickets } from '@stamhoofd/structures';
import { CountFilteredRequest, LimitedFilteredRequest, Organization, Platform, PrivateOrder, PrivateWebshop, SortItemDirection, UserWithMembers, WebshopPreview } from '@stamhoofd/structures';
import { expect, onTestFinished, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { reactive } from 'vue';
import { WebshopManager } from './WebshopManager';
import { OrderRequiredFilterHelper } from './orders/OrderRequiredFilterHelper';
import WebshopSeatingView from './orders/WebshopSeatingView.vue';
import { useOrdersObjectFetcher } from './orders/useOrdersObjectFetcher';
import { OrdersStore } from './repositories/WebshopOrdersRepo';
import WebshopStatisticsView from './statistics/WebshopStatisticsView.vue';
import { pause } from './webshopOrderTestHelpers';

async function openShop() {
    const context = new SessionContext(Organization.create({}), Platform.create({}));
    context.user = UserWithMembers.create({ email: 'manager@example.com' });
    const preview = WebshopPreview.create({ id: crypto.randomUUID() });
    const manager = new WebshopManager(context, preview);
    const second = new WebshopManager(context, preview);
    const request = vi.fn().mockResolvedValue({ data: { results: [preview], next: null } });
    vi.spyOn(context, 'authenticatedServer', 'get').mockReturnValue({ request } as unknown as SessionContext['authenticatedServer']);
    const toasts: Toast[] = [];
    Toast.addListener(toasts, toast => toasts.push(toast));
    onTestFinished(async () => {
        Toast.removeListener(toasts);
        second.closeDatabase();
        await manager.database.delete();
    });
    const filter = OrderRequiredFilterHelper.getDefault(preview.id);
    for (const shop of [manager, second]) {
        vi.spyOn(shop, 'loadWebshopIfNeeded').mockResolvedValue(PrivateWebshop.create({ id: preview.id }));
        vi.spyOn(shop.orders, 'fetchAllUpdated').mockResolvedValue();
        vi.spyOn(shop.tickets, 'fetchAllUpdated').mockResolvedValue();
        vi.spyOn(shop.tickets, 'trySavePatches').mockResolvedValue();
    }
    await new OrdersStore({ database: manager.database }).putAll([PrivateOrder.create({ id: 'a', number: 1, webshopId: preview.id })]);
    await manager.orders.apiClient.state.setCompleted();

    async function revokeInAnotherTab() {
        request.mockResolvedValueOnce({ data: { results: [], next: null } });
        const other = useOrdersObjectFetcher(second, { requiredFilter: filter }, () => true);
        await expect(other.fetchCount(new CountFilteredRequest({ filter }))).rejects.toMatchObject({ code: 'permission_denied' });
    }

    return { manager, second, filter, context, toasts, request, revokeInAnotherTab };
}

test('keeps a denial received before closing during a pending order download', async () => {
    const { manager, second, request, filter } = await openShop();
    const delayed = pause();
    const checked = vi.spyOn(manager, 'verifyOrderAccess');
    vi.mocked(manager.orders.fetchAllUpdated).mockImplementationOnce(() => delayed.pending);
    request.mockResolvedValueOnce({ data: { results: [], next: null } });
    const sync = manager.syncAll({ verifyOrderAccess: true }).catch((error: unknown) => error);
    await expect.poll(() => checked.mock.settledResults[0]?.type).toBe('rejected');
    manager.closeDatabase();
    delayed.resume();
    await sync;

    const offline = new SimpleError({ code: 'network_error', message: 'Offline' });
    request.mockRejectedValue(offline);
    vi.mocked(second.orders.fetchAllUpdated).mockRejectedValue(offline);
    const reopened = useOrdersObjectFetcher(second, { requiredFilter: filter }, () => true);
    await expect(reopened.fetchCount(new CountFilteredRequest({ filter }))).rejects.toMatchObject({ code: 'permission_denied' });
});

test('a late successful access check cannot clear a newer denial from another tab', async () => {
    const { manager, second, request, revokeInAnotherTab } = await openShop();
    await revokeInAnotherTab();
    const delayed = pause();
    const started = pause();
    request.mockImplementationOnce(async () => {
        started.resume();
        await delayed.pending;
        return { data: { results: [manager.preview], next: null } };
    });
    const check = manager.checkOrderAccess();
    await started.pending;
    await second.rememberOrderDenial(second.syncSignal);
    delayed.resume();
    await expect(check).rejects.toMatchObject({ code: 'permission_denied' });
    request.mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
    await expect(manager.checkOrderAccess()).rejects.toMatchObject({ code: 'permission_denied' });
});

test.each(['page', 'export'])('refuses the next %s after another tab lost access during the sync delay', async (mode) => {
    const { manager, request, filter, revokeInAnotherTab } = await openShop();
    await new OrdersStore({ database: manager.database }).putAll([PrivateOrder.create({ id: 'b', number: 2, webshopId: manager.preview.id })]);
    const fetcher = useOrdersObjectFetcher(manager, { requiredFilter: filter }, () => true);
    const row = { key: 'number', order: SortItemDirection.ASC };
    const sort = fetcher.extendSort!(mode === 'export' ? [{ key: 'status', order: SortItemDirection.ASC }, row] : [row]);
    const options = { bulk: mode === 'export' };
    const first = await fetcher.fetch(new LimitedFilteredRequest({ limit: 1, sort, filter }), options);
    expect(first.next).toBeDefined();
    await revokeInAnotherTab();
    request.mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
    const stream = vi.spyOn(manager, 'streamOrdersWithPatchedTickets');
    await expect(fetcher.fetch(first.next!, options)).rejects.toMatchObject({ code: 'permission_denied' });
    expect(stream).not.toHaveBeenCalled();
});

test.each(['offline', 'denied'])('clears the current table immediately after another tab lost access (%s)', async (mode) => {
    const { manager, filter, request, revokeInAnotherTab } = await openShop();
    const fetcher = useOrdersObjectFetcher(manager, { requiredFilter: filter }, () => true);
    const table = reactive(new TableObjectFetcher({ objectFetcher: fetcher })) as unknown as TableObjectFetcher<PrivateOrderWithTickets>;
    manager.orders.eventBus.addListener(fetcher, 'invalidated', () => fetcher.onOrdersChanged(table));
    onTestFinished(() => {
        manager.orders.eventBus.removeListener(fetcher);
        table.destroy();
    });
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }]);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await expect.poll(() => [table.objects.length, table.totalCount]).toEqual([1, 1]);
    await revokeInAnotherTab();

    const delayed = pause();
    const answer = async () => {
        await delayed.pending;
        if (mode === 'offline') {
            throw new SimpleError({ code: 'network_error', message: 'Offline' });
        }
        return { data: { results: [], next: null } };
    };
    request.mockImplementation(answer);
    const previous = table.loadSignal;
    const read = fetcher.fetchCount(new CountFilteredRequest({ filter })).catch((error: unknown) => error);
    try {
        await expect.poll(() => [previous.aborted, table.objects.length, table.totalCount]).toEqual([true, 0, null]);
    } finally {
        delayed.resume();
        await read;
    }
    await expect.poll(() => table.errorState).toBeTruthy();
    expect(table.objects).toEqual([]);
});

test.each([
    { view: 'seating', stored: false },
    { view: 'seating', stored: true },
    { view: 'statistics', stored: false },
    { view: 'statistics', stored: true },
])('blocks cached orders in $view after webshop access is revoked (stored: $stored)', async ({ view, stored }) => {
    const { manager, context, toasts, request, revokeInAnotherTab } = await openShop();
    if (stored) {
        await revokeInAnotherTab();
        request.mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
    } else {
        request.mockResolvedValue({ data: { results: [], next: null } });
    }
    const seating = vi.spyOn(manager, 'getAllOrdersWithPatchedTickets');
    const stream = vi.spyOn(manager.orders, 'stream');
    const options = {
        props: { webshopManager: manager },
        global: {
            provide: { $context: context },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
            stubs: { STNavigationBar: true, GraphView: true, LoadingViewTransition: true },
        },
    };
    if (view === 'statistics') {
        render(WebshopStatisticsView, options);
    } else {
        render(WebshopSeatingView, options);
    }
    await expect.poll(() => toasts.at(-1)?.message).toBe(Toast.fromError(manager.orderAccessError()).message);
    expect(seating).not.toHaveBeenCalled();
    expect(stream).not.toHaveBeenCalled();
    if (view === 'statistics') {
        await expect.element(page.getByTestId('statistics-orders-count')).toHaveTextContent('-');
    }
});
