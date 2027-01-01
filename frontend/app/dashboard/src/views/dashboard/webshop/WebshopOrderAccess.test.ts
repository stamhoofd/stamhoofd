import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import type { PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import { SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent';
import { manualFeatureFlag } from '@stamhoofd/components/hooks/useFeatureFlag';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage';
import { ContextMenu } from '@stamhoofd/components/overlays/ContextMenu';
import { Column } from '@stamhoofd/components/tables/classes/Column';
import type { TableAction, TableActionSelection } from '@stamhoofd/components/tables/classes/TableAction';
import { TableObjectFetcher } from '@stamhoofd/components/tables/classes/TableObjectFetcher';
import { useTableGroupCounts } from '@stamhoofd/components/tables/hooks/useTableGroupCounts';
import { useTableSelection, VisibleRow } from '@stamhoofd/components/tables/useTableSelection';
import { getOrderListFields } from '@stamhoofd/components/webshops/getOrderListFields';
import { OrganizationManager } from '@stamhoofd/frontend-application/OrganizationManager';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { ExcelWorkbookFilter } from '@stamhoofd/structures';
import { Address, BalanceItemPaymentWithPrivatePayment, BalanceItemWithPrivatePayments, CountFilteredRequest, LimitedFilteredRequest, OrderData, OrderStatus, Organization, PaymentMethod, Platform, PrivateOrder, PrivateOrderWithTickets, PrivatePayment, PrivateWebshop, SortItemDirection, TicketPrivate, TranslatedString, UserWithMembers, WebshopPreview, WebshopTakeoutMethod } from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { expect, onTestFinished, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, reactive, ref } from 'vue';
import { WebshopManager } from './WebshopManager';
import { exportOrdersToExcel } from './orders/excel/exportOrdersToExcel';
import EditOrderView from './orders/EditOrderView.vue';
import { OrderActionBuilder } from './orders/OrderActionBuilder';
import { OrderRequiredFilterHelper } from './orders/OrderRequiredFilterHelper';
import OrderCheckoutMethodView from './orders/OrderCheckoutMethodView.vue';
import OrderCustomerView from './orders/OrderCustomerView.vue';
import OrderTicketsView from './orders/OrderTicketsView.vue';
import OrderView from './orders/OrderView.vue';
import WebshopOrdersView from './orders/WebshopOrdersView.vue';
import WebshopSeatingView from './orders/WebshopSeatingView.vue';
import { useOrdersObjectFetcher } from './orders/useOrdersObjectFetcher';
import { OrdersStore } from './repositories/WebshopOrdersRepo';
import { WebshopTicketPatchesStore, WebshopTicketsStore } from './repositories/WebshopTicketsRepo';
import WebshopStatisticsView from './statistics/WebshopStatisticsView.vue';
import ValidTicketView from './tickets/status/ValidTicketView.vue';
import { pause } from './webshopOrderTestHelpers';
import { waitForRows } from './webshopTableTestHelpers';

vi.mock('@stamhoofd/components/containers/AsyncComponent', { spy: true });
vi.mock('./orders/excel/exportOrdersToExcel', () => ({ exportOrdersToExcel: vi.fn() }));

async function openShop() {
    const context = new SessionContext(Organization.create({}), Platform.create({}));
    context.user = UserWithMembers.create({ email: 'manager@example.com' });
    vi.spyOn(context.auth, 'canAccessWebshop').mockReturnValue(true);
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

    async function useRevokedAccessInAnotherTab() {
        request.mockResolvedValueOnce({ data: { results: [], next: null } });
        const other = useOrdersObjectFetcher(second, { requiredFilter: filter }, () => true);
        await expect(other.fetchCount(new CountFilteredRequest({ filter }))).rejects.toMatchObject({ code: 'permission_denied' });
    }

    return { manager, second, filter, context, toasts, request, revokeInAnotherTab: useRevokedAccessInAnotherTab };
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
    await waitForRows(table, () => [table.objects.length, table.totalCount], [1, 1]);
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
        await waitForRows(table, () => [previous.aborted, table.objects.length, table.totalCount], [true, 0, null]);
    } finally {
        delayed.resume();
        await read;
    }
    await expect.poll(() => table.errorState).toBeTruthy();
    expect(table.objects).toEqual([]);
});

test('a different account cannot clear the original account’s denial on an open manager', async () => {
    const { manager, context, request, revokeInAnotherTab } = await openShop();
    await revokeInAnotherTab();
    const original = context.user;
    context.user = UserWithMembers.create({ email: 'next@example.com' });
    await expect(manager.checkOrderAccess()).rejects.toMatchObject({ code: 'permission_denied' });
    context.user = original;
    request.mockRejectedValueOnce(new SimpleError({ code: 'network_error', message: 'Offline' }));
    await expect(manager.checkOrderAccess()).rejects.toMatchObject({ code: 'permission_denied' });
});

test('keeps a failed denial write in memory until the same user regains access', async () => {
    const { manager, second, request } = await openShop();
    vi.spyOn(manager.settings, 'set').mockRejectedValueOnce(new DOMException('Full', 'QuotaExceededError'));
    request.mockResolvedValueOnce({ data: { results: [], next: null } });
    await expect(manager.checkOrderAccess()).rejects.toMatchObject({ code: 'permission_denied' });
    request.mockRejectedValueOnce(new SimpleError({ code: 'network_error', message: 'Offline' }));
    await expect(second.checkOrderAccess()).rejects.toMatchObject({ code: 'permission_denied' });
    await second.checkOrderAccess();
    await manager.assertCachedOrderAccess(manager.syncSignal);
});

test.each(['total', 'group'])('discards a late %s count when another tab lost access', async (mode) => {
    const { manager, filter, revokeInAnotherTab } = await openShop();
    const fetcher = useOrdersObjectFetcher(manager, { requiredFilter: filter }, () => true);
    if (mode === 'total') {
        vi.spyOn(manager.orders, 'countAll').mockImplementationOnce(async () => {
            await revokeInAnotherTab();
            return 1;
        });
    } else {
        vi.spyOn(manager.orders, 'getSortedGroup').mockImplementationOnce(async () => {
            await revokeInAnotherTab();
            return { count: 1, ids: () => ['a'] };
        });
    }
    const query = mode === 'total' ? filter : { $and: [filter, { status: { $in: [OrderStatus.Created] } }] };
    await expect(fetcher.fetchCount(new CountFilteredRequest({ filter: query }))).rejects.toMatchObject({ code: 'permission_denied' });
});

test('checks scan permission before retrying a pending scan', async () => {
    const { manager, context, request } = await openShop();
    const scanner = vi.spyOn(context.auth, 'canAccessWebshopTickets').mockReturnValue(true);
    const ticket = TicketPrivate.create({ secret: 'offline', orderId: 'a', index: 1, total: 1 });
    await new WebshopTicketsStore({ database: manager.database }).putAll([ticket]);
    const patch = TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt: new Date() });
    await manager.tickets.putPatch(patch);
    vi.mocked(manager.tickets.trySavePatches).mockRestore();
    request.mockResolvedValue({ data: [ticket.patch(patch)] });

    scanner.mockReturnValue(false);
    await manager.tickets.trySavePatches();
    expect.soft(request).not.toHaveBeenCalled();
    await expect(manager.tickets.putPatch(patch)).rejects.toMatchObject({ code: 'permission_denied' });
    scanner.mockReturnValue(true);
    await manager.tickets.trySavePatches();
    await manager.tickets.trySavePatches();
    expect(request).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ method: 'PATCH', body: [patch] }));
});

test.each([
    { view: 'seating', stored: false },
    { view: 'seating', stored: true },
    { view: 'statistics', stored: false },
    { view: 'statistics', stored: true },
    { view: 'seating', stored: 'during read' },
    { view: 'statistics', stored: 'during read' },
])('blocks cached orders in $view after webshop access is revoked (stored: $stored)', async ({ view, stored }) => {
    const { manager, context, toasts, request, revokeInAnotherTab } = await openShop();
    if (stored === 'during read') {
        if (view === 'seating') {
            const read = manager.getAllOrdersWithPatchedTickets.bind(manager);
            vi.spyOn(manager, 'getAllOrdersWithPatchedTickets').mockImplementationOnce(async (...args) => {
                const result = await read(...args);
                await revokeInAnotherTab();
                return result;
            });
        } else {
            const stream = manager.orders.stream.bind(manager.orders);
            vi.spyOn(manager.orders, 'stream').mockImplementationOnce(async (options) => {
                const count = await stream(options);
                await revokeInAnotherTab();
                return count;
            });
        }
    } else if (stored) {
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
            stubs: { STNavigationBar: true, IntervalChart: true, LoadingViewTransition: true },
        },
    };
    if (view === 'statistics') {
        render(WebshopStatisticsView, options);
    } else {
        render(WebshopSeatingView, options);
    }
    if (view === 'statistics') {
        await expect.element(page.getByTestId('statistics-failed')).toHaveTextContent(Toast.fromError(manager.orderAccessError()).message);
        await expect.element(page.getByTestId('statistics-orders-count').getByTestId('metric-amount')).not.toBeInTheDocument();
    } else {
        await expect.poll(() => toasts.at(-1)?.message).toBe(Toast.fromError(manager.orderAccessError()).message);
    }
    if (stored !== 'during read') {
        expect(seating).not.toHaveBeenCalled();
        expect(stream).not.toHaveBeenCalled();
    }
});

test('keeps a decoded invalid_scope refusal when reopening offline', async () => {
    const { manager, second, request } = await openShop();
    const denied = new SimpleErrors(new SimpleError({ code: 'invalid_scope', message: 'Missing organization context' }));
    request.mockRejectedValueOnce(denied);
    await expect(manager.checkOrderAccess()).rejects.toBe(denied);
    manager.closeDatabase();
    request.mockRejectedValueOnce(new SimpleError({ code: 'network_error', message: 'Offline' }));
    await expect(second.checkOrderAccess()).rejects.toMatchObject({ code: 'permission_denied' });
});

test('refuses offline access after local read permission was withdrawn without a server denial', async () => {
    const { manager, context, request } = await openShop();
    request.mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
    await manager.checkOrderAccess();
    vi.mocked(context.auth.canAccessWebshop).mockReturnValue(false);
    await expect(manager.checkOrderAccess()).rejects.toMatchObject({ code: 'permission_denied' });
});

test.each(['ticket', 'ticket sync', 'order', 'payment', 'batch', 'stream'])('remembers a direct refusal during %s when reopening offline', async (source) => {
    const { manager, second, request } = await openShop();
    const denied = manager.orderAccessError();
    request.mockRejectedValue(denied);
    vi.mocked(manager.tickets.fetchAllUpdated).mockRestore();
    const read = () => {
        switch (source) {
            case 'ticket': return manager.tickets.fetchBySecret('missing');
            case 'ticket sync': return manager.tickets.fetchAllUpdated();
            case 'order': return manager.orders.fetchById('a', undefined, manager.syncSignal);
            default: {
                const ids = source === 'batch' ? ['a', 'b'] : ['a'];
                for (const id of ids) {
                    manager.database.setUnsavedPayments(id, { baseRevision: 0, payments: new Map() });
                }
                if (source === 'stream') {
                    return manager.streamOrdersWithPatchedTickets({ callback: vi.fn(), signal: manager.syncSignal });
                }
                return manager.orders.refreshInvalidatedCandidates(new Set(ids), manager.syncSignal);
            }
        }
    };
    await expect.soft(read()).rejects.toBe(denied);
    manager.closeDatabase();
    request.mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
    await expect(second.checkOrderAccess()).rejects.toMatchObject({ code: 'permission_denied' });
});

test('clears loaded statistics without interaction when another tab loses access', async () => {
    const { manager, context, revokeInAnotherTab } = await openShop();
    render(WebshopStatisticsView, {
        props: { webshopManager: manager },
        global: {
            provide: { $context: context },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
            stubs: { STNavigationBar: true, IntervalChart: true },
        },
    });
    const count = page.getByTestId('statistics-orders-count').getByTestId('metric-amount');
    await expect.element(count).toHaveTextContent('1');
    await revokeInAnotherTab();
    await expect.element(count).not.toBeInTheDocument();
    await expect.element(page.getByTestId('statistics-failed')).toBeInTheDocument();
});

async function openOrderList(grouped: boolean) {
    const shop = await openShop();
    const { manager, context } = shop;
    let selection!: ReturnType<typeof useTableSelection<PrivateOrderWithTickets>>;
    let table!: TableObjectFetcher<PrivateOrderWithTickets>;
    let counts!: ReturnType<typeof useTableGroupCounts<PrivateOrderWithTickets>>;
    const status = new Column<PrivateOrderWithTickets, OrderStatus>({ name: 'status', getValue: item => item.status });
    const column = getOrderListFields([status]).find(field => field.id === 'status')!;
    const grouping = { column, direction: SortItemDirection.ASC };
    if (grouped) {
        context.platform.config.featureFlags.push('table-list-view');
    } else {
        await new OrdersStore({ database: manager.database }).putAll([PrivateOrder.create({ id: 'b', number: 2, webshopId: manager.preview.id })]);
    }
    const props = { webshopManager: manager };
    render(WebshopOrdersView, {
        props,
        global: {
            provide: {
                $context: context,
                $organizationManager: new OrganizationManager(context),
                navigation_currentComponent: new ComponentWithProperties(WebshopOrdersView, props),
                reactive_navigation_present: vi.fn(),
            },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
            stubs: {
                ModernTableView: defineComponent({
                    props: ['tableObjectFetcher'],
                    setup(options) {
                        table = options.tableObjectFetcher;
                        selection = useTableSelection({ tableObjectFetcher: table, actions: [] }, ref(false), ref(true), vi.fn(), ref(grouped));
                        counts = useTableGroupCounts(() => table, () => grouping);
                        return () => null;
                    },
                }),
            },
        },
    });
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouped ? grouping : null);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    const expected = grouped ? 1 : 2;
    await waitForRows(table, () => [table.objects.length, table.totalCount], [expected, expected]);
    return { ...shop, table, counts, selection };
}

test('clears rows and totals without interaction when another tab loses access', async () => {
    const { table, counts, revokeInAnotherTab } = await openOrderList(true);
    await counts.requestGroupCount(OrderStatus.Created);
    expect(counts.groupCounts.get(OrderStatus.Created)).toBe(1);
    const previous = table.loadSignal;
    await revokeInAnotherTab();
    await waitForRows(table, () => [previous.aborted, table.objects.length, table.totalCount, table.totalFilteredCount], [true, 0, null, null]);
    expect(counts.groupCounts.size).toBe(0);
    expect(table.errorState).toMatchObject({ code: 'permission_denied' });
});

test.each(['Excel menu', 'mail menu', 'Excel dialog'])('blocks a classic action left open in the %s after access loss', async (step) => {
    const { manager, context, table, selection, revokeInAnotherTab } = await openOrderList(false);
    manager.webshop = PrivateWebshop.create({ id: manager.preview.id });
    const row = new VisibleRow<PrivateOrderWithTickets>();
    row.currentIndex = 0;
    row.value = table.objects[0];
    selection.toggleRow(row);
    const snapshot = (await selection.buildMenuSelection())!.selection;
    expect(snapshot.markedRows.size).toBe(1);
    const builder = new OrderActionBuilder({
        webshopManager: manager,
        organizationManager: new OrganizationManager(context),
        platform: context.platform,
        present: vi.fn(),
    });
    const mail = vi.spyOn(builder, 'openMail').mockResolvedValue();
    const action = builder.getActions().find(item => item.icon === (step === 'mail menu' ? 'send' : 'download'))!;
    vi.mocked(exportOrdersToExcel).mockClear();
    if (step === 'Excel dialog') {
        await action.handle(snapshot);
        const dialog = vi.mocked(AsyncComponent).mock.lastCall![1] as { localExporter: (filter: ExcelWorkbookFilter) => Promise<void>; workbook: { getFilter: () => ExcelWorkbookFilter } };
        expect(dialog.localExporter).toBeTypeOf('function');
        await revokeInAnotherTab();
        await expect.soft(dialog.localExporter(dialog.workbook.getFilter())).rejects.toMatchObject({ code: 'permission_denied' });
    } else {
        await revokeInAnotherTab();
        await expect.soft(action.handle(snapshot)).rejects.toMatchObject({ code: 'permission_denied' });
    }
    expect.soft(mail).not.toHaveBeenCalled();
    expect.soft(exportOrdersToExcel).not.toHaveBeenCalled();
    expect(selection.hasSelection.value).toBe(false);
    expect(selection.buildSelectionObject().markedRows.size).toBe(0);
});

test.each(['write', 'retry'])('blocks a scanner %s after another tab lost access', async (step) => {
    const { manager, request, context, revokeInAnotherTab } = await openShop();
    vi.spyOn(context.auth, 'canAccessWebshopTickets').mockReturnValue(true);
    const pending = new WebshopTicketPatchesStore({ database: manager.database });
    const ticket = TicketPrivate.create({ orderId: 'a', secret: 'offline', index: 1, total: 1 });
    const patch = TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt: new Date() });
    if (step === 'retry') {
        await manager.tickets.putPatch(patch);
        vi.mocked(manager.tickets.trySavePatches).mockRestore();
    }
    await revokeInAnotherTab();
    request.mockClear().mockResolvedValue({ data: [ticket.patch(patch)] });
    if (step === 'write') {
        await expect.soft(manager.tickets.putPatch(patch)).rejects.toMatchObject({ code: 'permission_denied' });
    } else {
        await expect.soft(manager.tickets.trySavePatches()).rejects.toMatchObject({ code: 'permission_denied' });
    }
    expect.soft(request).not.toHaveBeenCalled();
    expect(await pending.getAll()).toHaveLength(step === 'retry' ? 1 : 0);
});

test.each(['copy', 'edit', 'close'])('blocks %s from an order detail menu opened before losing access or closing', async (step) => {
    const { manager, context, revokeInAnotherTab } = await openShop();
    manager.webshop = PrivateWebshop.create({ id: manager.preview.id });
    const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    const edit = vi.spyOn(OrderActionBuilder.prototype, 'editOrder').mockResolvedValue();
    onTestFinished(() => {
        copy.mockRestore();
        edit.mockRestore();
    });
    const order = PrivateOrderWithTickets.create({ id: 'a', number: 1, webshopId: manager.preview.id });
    const view = render(OrderView, {
        props: { webshopManager: manager, initialOrder: order, openTicketHandler: vi.fn() },
        global: {
            provide: {
                $context: context,
                $organizationManager: new OrganizationManager(context),
                reactive_navigation_present: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
            },
            config: { globalProperties: { $organization: context.organization, formatPrice: String, formatDate: String, formatDateTime: String, $t: (globalThis as any).$t } as any },
            directives: { copyable: {}, longPress: {}, tooltip: {} },
            stubs: {
                STNavigationBar: defineComponent({
                    inheritAttrs: false,
                    setup(_, { slots }) {
                        return () => slots.right?.();
                    },
                }),
                PriceBreakdownBox: true,
            },
        },
    });
    const menuButton = () => view.container.querySelector<HTMLElement>('button.more');
    await expect.poll(menuButton).not.toBeNull();
    menuButton()!.click();
    const menu = vi.mocked(AsyncComponent).mock.lastCall![1] as {
        actions: TableAction<PrivateOrderWithTickets>[];
        selection: TableActionSelection<PrivateOrderWithTickets>;
    };
    const action = menu.actions.find(item => item.icon === (step === 'edit' ? 'edit' : 'copy'))!;
    if (step === 'close') {
        manager.closeDatabase();
        await expect(action.handle(menu.selection)).rejects.toMatchObject({ name: 'AbortError' });
    } else {
        await revokeInAnotherTab();
        await expect(action.handle(menu.selection)).rejects.toMatchObject({ code: 'permission_denied' });
    }
    expect(copy).not.toHaveBeenCalled();
    expect(edit).not.toHaveBeenCalled();
});

test.each(['write', 'read', 'no webshop'])('shows the customer and notes of an order (%s)', async (mode) => {
    const { manager, context } = await openShop();
    if (mode !== 'no webshop') {
        manager.webshop = PrivateWebshop.create({ id: manager.preview.id });
    }
    vi.mocked(context.auth.canAccessWebshop).mockImplementation((_, level) => mode !== 'read' || level === PermissionLevel.Read);
    const order = PrivateOrderWithTickets.create({ id: 'a', number: 1, webshopId: manager.preview.id });
    order.data.customer.firstName = 'Lotte';
    order.data.comments = 'Bel aan';
    const view = render(OrderView, {
        props: { webshopManager: manager, initialOrder: order, openTicketHandler: vi.fn() },
        global: {
            provide: { $context: context, $organizationManager: new OrganizationManager(context) },
            config: { globalProperties: { $organization: context.organization, formatPrice: String, formatDate: String, formatDateTime: String, $t: (globalThis as any).$t } as any },
            directives: { copyable: {}, longPress: {}, tooltip: {} },
            stubs: { STNavigationBar: true, PriceBreakdownBox: true },
        },
    });
    const get = (id: string) => view.container.querySelector(`[data-testid=${id}]`);

    // The rows do not wait for the full webshop, which can be missing offline
    await expect.poll(() => get('order-customer-row')?.textContent).toContain('Lotte');
    expect(get('order-comments-row')!.textContent).toContain('Bel aan');
    expect(!!get('order-status-button')).toBe(mode === 'write');
    expect(!!view.container.querySelector('h1 .st-tag')).toBe(mode !== 'write');
    expect(!!get('order-comments-row')!.querySelector('button')).toBe(mode === 'write');
});

test.each([
    { view: OrderCustomerView, text: 'Lotte Voorbeeld', reason: 'losing access' },
    { view: OrderCheckoutMethodView, text: 'Lokaal De Kring', reason: 'losing access' },
    { view: OrderCustomerView, text: 'Lotte Voorbeeld', reason: 'the order is deleted' },
])('closes the sheet with $text after $reason', async ({ view: sheet, text, reason }) => {
    const { manager, second, context } = await openShop();
    manager.webshop = PrivateWebshop.create({ id: manager.preview.id });
    const order = PrivateOrder.create({ id: 'a', number: 1, webshopId: manager.preview.id });
    order.data.customer.firstName = 'Lotte';
    order.data.customer.lastName = 'Voorbeeld';
    order.data.checkoutMethod = WebshopTakeoutMethod.create({ name: TranslatedString.create('Lokaal De Kring'), address: Address.createDefault(Country.Belgium) });
    const dismiss = vi.fn().mockResolvedValue(undefined);
    const view = render(sheet, {
        props: { order, webshopManager: manager },
        global: {
            provide: { $context: context, reactive_navigation_dismiss: dismiss },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
            directives: { tooltip: {} },
        },
    });
    await expect.poll(() => view.container.textContent).toContain(text);

    if (reason === 'losing access') {
        await second.rememberOrderDenial(second.syncSignal);
        await expect.poll(() => view.container.textContent).not.toContain(text);
    } else {
        await manager.orders.eventBus.sendEvent('deleted', [PrivateOrder.create({ id: 'b', webshopId: manager.preview.id })]);
        expect(dismiss).not.toHaveBeenCalled();
        await manager.orders.eventBus.sendEvent('deleted', [order]);
    }
    expect(dismiss).toHaveBeenCalledExactlyOnceWith({ force: true });
});

test.each(['status', 'payment'])('the valid ticket %s menu checks its single order after access loss', async (step) => {
    const { manager, context, revokeInAnotherTab } = await openShop();
    manager.webshop = PrivateWebshop.create({ id: manager.preview.id });
    const payment = PrivatePayment.create({ id: crypto.randomUUID(), method: PaymentMethod.PointOfSale, price: 100 });
    const order = PrivateOrder.create({
        id: 'a', number: 1, webshopId: manager.preview.id,
        balanceItems: [BalanceItemWithPrivatePayments.create({
            payments: [BalanceItemPaymentWithPrivatePayment.create({ price: 100, payment })],
        })],
    });
    const ticket = TicketPrivate.create({ secret: 'valid', orderId: order.id, index: 1, total: 1 });
    const markAs = vi.spyOn(OrderActionBuilder.prototype, 'markAs').mockResolvedValue();
    const markPaid = vi.spyOn(OrderActionBuilder.prototype, 'markPaid').mockResolvedValue();
    onTestFinished(() => {
        markAs.mockRestore();
        markPaid.mockRestore();
    });
    const present = vi.fn().mockResolvedValue(undefined);
    const selection = vi.spyOn(OrderActionBuilder.prototype, 'getOrderSelection');
    onTestFinished(() => selection.mockRestore());
    const view = render(ValidTicketView, {
        props: { webshopManager: manager, order, ticket, openTicketHandler: vi.fn() },
        global: {
            provide: {
                $context: context,
                $organizationManager: new OrganizationManager(context),
                reactive_navigation_present: present,
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
            },
            config: { globalProperties: { $organization: context.organization, formatPrice: String, formatDate: String, formatDateTime: String, $t: (globalThis as any).$t } as any },
            directives: { copyable: {}, longPress: {}, tooltip: {} },
            stubs: { STNavigationBar: true, STToolbar: true },
        },
    });
    const button = () => view.container.querySelector<HTMLElement>(step === 'status' ? '[data-testid=order-status-row] button' : '[data-testid=order-payment-row]');
    await expect.poll(button).not.toBeNull();
    vi.mocked(AsyncComponent).mockClear();
    button()!.dispatchEvent(new MouseEvent(step === 'status' ? 'click' : 'contextmenu', { bubbles: true }));
    const menu = vi.mocked(AsyncComponent).mock.lastCall![1] as {
        actions: TableAction<PrivateOrder>[];
        selection: TableActionSelection<PrivateOrder>;
    };
    expect(menu.selection.markedRows.size).toBe(1);
    expect(menu.selection.markedRows.get(order.id)?.id).toBe(order.id);
    expect(present).toHaveBeenCalledOnce();
    // The builder used by the first click must have the same navigation context as the view.
    const builder = selection.mock.contexts[0];
    if (!(builder instanceof OrderActionBuilder)) {
        throw new Error('Expected the ticket menu to use the order action builder');
    }
    await builder.present(present.mock.calls[0][0]);
    expect(present).toHaveBeenCalledTimes(2);
    await revokeInAnotherTab();
    await expect(menu.actions[0].handle(menu.selection)).rejects.toMatchObject({ code: 'permission_denied' });
    expect(markAs).not.toHaveBeenCalled();
    expect(markPaid).not.toHaveBeenCalled();
});

test.each(['open', 'scan', 'undo'])('rechecks a ticket row changed while its window was open (%s)', async (step) => {
    const { manager, context, second, toasts } = await openShop();
    vi.spyOn(context.auth, 'canAccessWebshopTickets').mockReturnValue(true);
    const order = PrivateOrderWithTickets.create({ id: 'a', number: 1, webshopId: manager.preview.id });
    const ticket = TicketPrivate.create({ orderId: order.id, secret: 'shared', index: 1, total: 1 });
    order.tickets = [ticket];
    await new WebshopTicketsStore({ database: manager.database }).putAll([ticket]);
    const open = vi.fn().mockResolvedValue(undefined);
    const view = render(OrderTicketsView, {
        props: { webshopManager: manager, initialOrder: order, openTicketHandler: open },
        global: {
            provide: { $context: context, $organizationManager: new OrganizationManager(context) },
            config: { globalProperties: { $organization: context.organization, $t: (globalThis as any).$t } as any },
            directives: { longPress: {} },
            stubs: { STNavigationBar: true, STToolbar: true },
        },
    });
    const row = () => view.container.querySelector<HTMLElement>('[data-testid="ticket-row"]');
    await expect.poll(row).not.toBeNull();
    const patch = TicketPrivate.patch({ secret: ticket.secret, id: ticket.id, scannedAt: new Date() });
    if (step === 'open') {
        await second.tickets.putPatch(patch);
        row()!.click();
        await expect.poll(() => open.mock.calls.length).toBe(1);
        expect(open.mock.calls[0][0].scannedAt).toEqual(patch.scannedAt);
        return;
    }

    const show = vi.spyOn(ContextMenu.prototype, 'show').mockImplementation(async function (this: ContextMenu) {
        return this;
    });
    onTestFinished(() => show.mockRestore());
    row()!.querySelector<HTMLElement>('button.text')!.click();
    const menu = show.mock.contexts[0];
    if (!(menu instanceof ContextMenu)) {
        throw new Error('Expected the ticket row to open the scan menu');
    }
    const item = menu.items[0][step === 'scan' ? 0 : 1];
    await second.tickets.putPatch(patch);
    await item.action!();
    expect(toasts.at(-1)?.message).toContain('al gescand');
    expect(manager.tickets.trySavePatches).not.toHaveBeenCalled();
});

test.each(['permission_denied', 'not_found', 'ticket_not_found'])('rechecks offline access after a background scan returns %s', async (code) => {
    const { manager, second, request, context } = await openShop();
    vi.spyOn(context.auth, 'canAccessWebshopTickets').mockReturnValue(true);
    const ticket = TicketPrivate.create({ secret: 'offline', orderId: 'a', index: 1, total: 1 });
    await manager.tickets.putPatch(TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt: new Date() }));
    vi.mocked(manager.tickets.trySavePatches).mockRestore();
    const onDenial = vi.fn();
    const unsubscribe = second.onOrderAccessDenied(onDenial);
    onTestFinished(unsubscribe);
    const refusal = new SimpleErrors(new SimpleError({ code, message: 'Rejected scan', field: ticket.id }));
    request.mockRejectedValueOnce(refusal);
    await expect(manager.tickets.trySavePatches()).rejects.toBe(refusal);
    expect(request).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ method: 'PATCH' }));
    manager.closeDatabase();
    request.mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
    if (code === 'permission_denied') {
        await expect.soft(second.checkOrderAccess()).rejects.toMatchObject({ code: 'permission_denied' });
        expect(onDenial).toHaveBeenCalledOnce();
    } else {
        await second.checkOrderAccess();
        expect(onDenial).not.toHaveBeenCalled();
    }
});

test.each(['permission_denied', 'not_found'])('rechecks offline access after an order change returns %s', async (code) => {
    const { manager, second, request } = await openShop();
    const onDenial = vi.fn();
    onTestFinished(second.onOrderAccessDenied(onDenial));
    const patches: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();
    patches.addPatch(PrivateOrder.patch({ id: 'a', status: OrderStatus.Prepared }));
    const refusal = new SimpleErrors(new SimpleError({ code, message: 'Rejected order change' }));
    request.mockRejectedValueOnce(refusal);
    await expect(manager.orders.putPatches(patches)).rejects.toBe(refusal);
    expect(request).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ method: 'PATCH' }));
    manager.closeDatabase();
    request.mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
    if (code === 'permission_denied') {
        await expect.soft(second.checkOrderAccess()).rejects.toMatchObject({ code: 'permission_denied' });
        expect(onDenial).toHaveBeenCalledOnce();
    } else {
        await second.checkOrderAccess();
        expect(onDenial).not.toHaveBeenCalled();
    }
});

test.each(['scan', 'undo'])('rolls back a stale bulk %s after a scan in another tab', async (action) => {
    const { manager, second, context } = await openShop();
    vi.spyOn(context.auth, 'canAccessWebshopTickets').mockReturnValue(true);
    const scannedAt = action === 'undo' ? new Date(1000) : null;
    const tickets = ['first', 'second'].map((secret, index) => TicketPrivate.create({ orderId: 'a', secret, index: index + 1, total: 2, scannedAt }));
    await new WebshopTicketsStore({ database: manager.database }).putAll(tickets);
    const order = PrivateOrderWithTickets.create({ id: 'a', number: 1, webshopId: manager.preview.id, tickets });
    const builder = new OrderActionBuilder({
        webshopManager: manager,
        organizationManager: new OrganizationManager(context),
        platform: context.platform,
        present: vi.fn(),
    });
    const selection = builder.getOrderSelection(order);
    const latest = new Date(3000);
    await second.tickets.putPatch(TicketPrivate.patch({ secret: 'second', id: tickets[1].id, scannedAt: latest }));
    const bulk = builder.getTicketStatusActions()[action === 'scan' ? 0 : 1];
    await expect.soft(bulk.handle(selection)).rejects.toMatchObject({ code: 'ticket_scan_changed' });
    expect((await manager.tickets.get('first'))?.scannedAt).toEqual(scannedAt);
    expect((await manager.tickets.get('second'))?.scannedAt).toEqual(latest);
    expect(manager.tickets.trySavePatches).not.toHaveBeenCalled();
});

test.each(['order', 'ticket'])('keeps a late %s PATCH denial after closing without reopening the database', async (source) => {
    const { manager, second, request, context } = await openShop();
    vi.spyOn(context.auth, 'canAccessWebshopTickets').mockReturnValue(true);
    const denied = vi.fn();
    onTestFinished(second.onOrderAccessDenied(denied));
    if (source === 'ticket') {
        const ticket = TicketPrivate.create({ secret: 'offline', orderId: 'a', index: 1, total: 1 });
        await manager.tickets.putPatch(TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt: new Date() }));
        vi.mocked(manager.tickets.trySavePatches).mockRestore();
    }
    const patches: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();
    patches.addPatch(PrivateOrder.patch({ id: 'a', status: OrderStatus.Prepared }));
    const response = pause();
    const refusal = manager.orderAccessError();
    request.mockImplementationOnce(async () => {
        await response.pending;
        throw refusal;
    });
    const write = source === 'order' ? manager.orders.putPatches(patches) : manager.tickets.trySavePatches();
    const result = write.catch((error: unknown) => error);
    await expect.poll(() => request.mock.calls.length).toBe(1);
    manager.closeDatabase();
    const reopen = vi.spyOn(manager.database, 'get');
    response.resume();
    await result;
    expect.soft(reopen).not.toHaveBeenCalled();
    expect.soft(denied).toHaveBeenCalledOnce();
    expect.soft(await second.settings.get(`orderAccessDenied:${context.user!.id}`)).toBeTypeOf('string');
    request.mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
    await expect(second.checkOrderAccess()).rejects.toMatchObject({ code: 'permission_denied' });
});

test.each([false, true].flatMap(list => ['payment', 'deletion'].flatMap(action => ['close', 'deny', 'close during the selection check'].map(step => ({ list, action, step })))))('stops a confirmed $action after $step (list: $list)', async ({ list, action, step }) => {
    const { manager, second, request, context } = await openShop();
    if (list) {
        context.platform.config.featureFlags.push('table-list-view');
    }
    expect(manualFeatureFlag('table-list-view', context, context.platform)).toBe(list);
    const builder = new OrderActionBuilder({
        webshopManager: manager, organizationManager: new OrganizationManager(context), platform: context.platform, present: vi.fn(),
    });
    const payment = PrivatePayment.create({ id: 'p', method: PaymentMethod.Transfer, price: 100 });
    const order = PrivateOrder.create({
        id: 'a', number: 1, webshopId: manager.preview.id,
        balanceItems: [BalanceItemWithPrivatePayments.create({
            payments: [BalanceItemPaymentWithPrivatePayment.create({ price: 100, payment })],
        })],
    });
    const dialog = pause();
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockImplementation(async () => {
        await dialog.pending;
        return true;
    });
    onTestFinished(() => confirm.mockRestore());
    const stillSelected = vi.fn(async () => {
        const signal = manager.syncSignal;
        manager.closeDatabase();
        signal.throwIfAborted();
        return true;
    });
    const change = action === 'payment' ? builder.markPaid([order], true, stillSelected) : builder.deleteOrders([order], stillSelected);
    await expect.poll(() => confirm.mock.calls.length).toBe(1);
    if (step === 'close') {
        manager.closeDatabase();
    } else if (step === 'deny') {
        await second.rememberOrderDenial(second.syncSignal);
    }
    const reopen = vi.spyOn(manager.database, 'get');
    dialog.resume();
    await change;
    if (step === 'close') {
        expect.soft(reopen).not.toHaveBeenCalled();
    }
    // The selection check reads the local database, so it may only start after the access check.
    expect.soft(stillSelected).toHaveBeenCalledTimes(step === 'close during the selection check' ? 1 : 0);
    expect(request).not.toHaveBeenCalled();
});

test.each(['opening', 'saving', 'saving without access', 'creating'])('tells what happened when the storage of this device fails before %s an order', async (step) => {
    const { manager, context, toasts, request } = await openShop();
    vi.spyOn(context.auth, 'canAccessWebshopTickets').mockReturnValue(true);
    manager.webshop = PrivateWebshop.create({ id: manager.preview.id });
    vi.spyOn(manager, 'loadWebshop').mockResolvedValue(manager.webshop);
    const validate = vi.spyOn(OrderData.prototype, 'validate').mockImplementation(() => {});
    onTestFinished(() => validate.mockRestore());
    const order = PrivateOrder.create({ id: 'a', number: 1, webshopId: manager.preview.id });
    const submit = vi.spyOn(manager.orders.apiClient, 'putPatches').mockResolvedValue([order.clone()]);
    const failStorage = async () => {
        const { version } = await manager.database.get();
        manager.database.close();
        const original = window.indexedDB.open.bind(window.indexedDB);
        const open = vi.spyOn(window.indexedDB, 'open').mockImplementationOnce(name => original(name, version - 1));
        onTestFinished(() => open.mockRestore());
        await expect(manager.database.get()).rejects.toMatchObject({ code: 'not_supported' });
    };
    if (step === 'opening') {
        await failStorage();
    }
    const dismiss = vi.fn().mockResolvedValue(undefined);
    const view = render(EditOrderView, {
        // The same props as OrderActionBuilder.createOrder and editOrder
        props: { webshopManager: manager, mode: 'comments', ...(step === 'creating' ? {} : { initialOrder: order, orderSignal: manager.syncSignal }) },
        global: {
            provide: { $context: context, reactive_navigation_dismiss: dismiss },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
            stubs: { SaveView: { template: '<div><slot /><button @click="$emit(\'save\')">Opslaan</button></div>' }, STNavigationBar: true },
        },
    });
    const visible = () => !!view.container.querySelector('.edit-order-view');
    if (step !== 'opening') {
        await expect.poll(visible).toBe(true);
        await page.getByRole('textbox').fill('Afhalen');
        await failStorage();
        if (step === 'saving without access') {
            vi.mocked(context.auth.canAccessWebshop).mockReturnValue(false);
        }
        await page.getByRole('button', { name: 'Opslaan' }).click();
    }
    if (step === 'saving without access') {
        await expect.poll(visible).toBe(false);
        expect(dismiss).toHaveBeenCalledOnce();
        expect(submit).not.toHaveBeenCalled();
        return;
    }
    if (step === 'creating') {
        // The server stores a new order, also without storage on this device.
        await expect.poll(() => toasts.map(toast => toast.message)).toEqual([expect.stringContaining('De bestelling is opgeslagen')]);
        expect(submit).toHaveBeenCalledOnce();
    } else {
        await expect.poll(() => toasts.map(toast => toast.message)).toEqual([$t('%PU')]);
        expect(submit).not.toHaveBeenCalled();
        expect(dismiss).toHaveBeenCalledTimes(step === 'opening' ? 1 : 0);
        expect(visible()).toBe(step === 'saving');
    }
    if (step === 'saving') {
        await expect.element(page.getByRole('textbox')).toHaveValue('Afhalen');
    }
    // A scan is refused with the same message instead of being kept in memory only.
    const scan = TicketPrivate.patch({ id: 'ticket', secret: 'ticket', scannedAt: new Date() });
    await expect(manager.tickets.putPatch(scan)).rejects.toMatchObject({ human: $t('%PU') });
    expect(request).not.toHaveBeenCalledWith(expect.objectContaining({ method: 'PATCH' }));
});

test.each(['edit', 'sms', 'saving', 'saved', 'sending'])('protects an open classic order action (%s)', async (action) => {
    const sms = action === 'sms' || action === 'sending';
    const { manager, second, context } = await openShop();
    expect(manualFeatureFlag('table-list-view', context, context.platform)).toBe(false);
    manager.webshop = PrivateWebshop.create({ id: manager.preview.id });
    const order = PrivateOrder.create({ id: 'a', number: 1, webshopId: manager.preview.id });
    order.data.customer.phone = '0000000000';
    const present = vi.fn().mockResolvedValue(undefined);
    const builder = new OrderActionBuilder({
        webshopManager: manager, organizationManager: new OrganizationManager(context), platform: context.platform, present,
    });
    if (!sms) {
        await import('./orders/EditOrderView.vue');
        await builder.editOrder(order, 'comments');
    } else {
        await import('@stamhoofd/components/views/SMSView.vue');
        await builder.sms([order]);
    }
    const userAgent = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Android');
    onTestFinished(() => userAgent.mockRestore());
    const popup = present.mock.calls[0][0] as ComponentWithProperties;
    const dismiss = vi.fn().mockResolvedValue(undefined);
    const view = render(popup.component, {
        props: popup.properties,
        global: {
            provide: { $context: context, reactive_navigation_dismiss: dismiss },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
            stubs: { SaveView: { template: '<div><slot /><button @click="$emit(\'save\')">Opslaan</button></div>' }, STNavigationBar: true, STToolbar: { template: '<div><slot name="left" /><slot name="right" /></div>' } },
        },
    });
    const visible = () => !!view.container.querySelector('.sms-view, .edit-order-view');
    await expect.poll(visible).toBe(true);
    if (action === 'saving' || action === 'saved') {
        const validate = vi.spyOn(OrderData.prototype, 'validate').mockImplementation(() => {});
        onTestFinished(() => validate.mockRestore());
        const submit = vi.spyOn(manager.orders.apiClient, 'putPatches').mockImplementationOnce(async () => {
            manager.closeDatabase();
            return [order.clone()];
        });
        const refresh = vi.spyOn(manager, 'loadWebshop').mockResolvedValue(manager.webshop);
        const write = vi.spyOn(manager.orders, 'putPatches');
        await page.getByRole('textbox').fill('Afhalen');
        if (action === 'saving') {
            await second.settings.set(`orderAccessDenied:${context.user!.id}`, 'blocked');
        }
        await page.getByRole('button', { name: 'Opslaan' }).click();
        if (action === 'saved') {
            await expect.poll(() => submit.mock.settledResults[0]?.type).toBe('fulfilled');
            await expect.poll(() => write.mock.settledResults[0]?.type).toBe('fulfilled');
            expect(refresh).not.toHaveBeenCalled();
            expect(dismiss).not.toHaveBeenCalled();
            return;
        }
        await expect.poll(() => submit.mock.calls.length + dismiss.mock.calls.length).toBeGreaterThan(0);
        expect(submit).not.toHaveBeenCalled();
    } else if (action === 'sending') {
        await second.settings.set(`orderAccessDenied:${context.user!.id}`, 'blocked');
        const button = view.container.querySelector<HTMLButtonElement>('button.primary')!;
        expect(button.disabled).toBe(false);
        button.click();
    } else {
        await second.rememberOrderDenial(second.syncSignal);
    }
    await expect.poll(visible).toBe(false);
    expect(dismiss).toHaveBeenCalledExactlyOnceWith({ force: true });
});
