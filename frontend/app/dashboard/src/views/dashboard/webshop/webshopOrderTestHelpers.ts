import { Column } from '@stamhoofd/components/tables/classes/Column';
import { TableObjectFetcher } from '@stamhoofd/components/tables/classes/TableObjectFetcher';
import { useTableGroupCounts } from '@stamhoofd/components/tables/hooks/useTableGroupCounts';
import { useTableSelection } from '@stamhoofd/components/tables/useTableSelection';
import { getOrderListFields } from '@stamhoofd/components/webshops/getOrderListFields';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { PrivateOrderWithTickets } from '@stamhoofd/structures';
import { OrderStatus, PrivateOrder, SortItemDirection, TicketPrivate, WebshopPreview } from '@stamhoofd/structures';
import { onTestFinished, vi } from 'vitest';
import { createApp, reactive, ref } from 'vue';
import { WebshopManager } from './WebshopManager';
import { OrderRequiredFilterHelper } from './orders/OrderRequiredFilterHelper';
import { useOrdersObjectFetcher } from './orders/useOrdersObjectFetcher';
import { OrdersStore } from './repositories/WebshopOrdersRepo';
import { WebshopTicketsStore } from './repositories/WebshopTicketsRepo';

export function createScannerContext(id = 'scanner', request = vi.fn()) {
    return {
        user: { id },
        auth: { canAccessWebshop: () => true, canAccessWebshopTickets: () => true },
        authenticatedServer: { request },
    } as unknown as SessionContext;
}

export async function useTicketOrders(listEnabled = true, secondStatus = OrderStatus.Created) {
    const preview = WebshopPreview.create({ id: crypto.randomUUID() });
    const request = vi.fn();
    const manager = new WebshopManager(createScannerContext('scanner', request), preview);
    vi.spyOn(manager, 'verifyOrderAccess').mockResolvedValue();
    const sync = vi.spyOn(manager, 'syncAll').mockResolvedValue();
    vi.spyOn(manager.tickets, 'trySavePatches').mockResolvedValue();
    const fetcher = useOrdersObjectFetcher(manager, {
        requiredFilter: OrderRequiredFilterHelper.getDefault(preview.id),
    }, flag => listEnabled && flag === 'table-list-view');
    const table = reactive(new TableObjectFetcher({ objectFetcher: fetcher, maxLimit: 10 })) as unknown as TableObjectFetcher<PrivateOrderWithTickets>;
    const status = new Column<PrivateOrderWithTickets, OrderStatus>({ name: 'status', getValue: item => item.status });
    const column = getOrderListFields([status]).find(field => field.id === 'status')!;
    const grouping = { column, direction: SortItemDirection.ASC };
    manager.orders.eventBus.addListener(manager, 'fetched', orders => fetcher.onOrdersChanged(table, orders));
    manager.orders.eventBus.addListener(manager, 'deleted', orders => fetcher.onOrdersDeleted(table, orders));
    manager.orders.eventBus.addListener(manager, 'invalidated', () => fetcher.onOrdersChanged(table));
    manager.tickets.eventBus.addListener(manager, 'fetched', tickets => fetcher.onNewTickets(table, tickets));
    manager.tickets.patchesEventBus.addListener(manager, 'patched', patches => fetcher.onNewTicketPatches(table, patches));
    onTestFinished(async () => {
        manager.orders.eventBus.removeListener(manager);
        manager.tickets.eventBus.removeListener(manager);
        manager.tickets.patchesEventBus.removeListener(manager);
        table.destroy();
        await manager.database.delete();
    });

    const orders = new OrdersStore({ database: manager.database });
    const tickets = new WebshopTicketsStore({ database: manager.database });
    const [ticket, other] = ['1', '2'].map(orderId => TicketPrivate.create({ orderId, secret: 'ticket-' + orderId, index: 1, total: 1 }));
    function order(number: number, status = OrderStatus.Created) {
        const item = PrivateOrder.create({ id: String(number), number, status, webshopId: preview.id });
        item.data.customer.firstName = 'Anne';
        return item;
    }

    async function receiveOrders(added: PrivateOrder[]) {
        await orders.putAll(added);
        await manager.orders.eventBus.sendEvent('fetched', added);
    }

    await orders.putAll([order(1), order(2, secondStatus)]);
    await tickets.putAll([ticket, other]);

    function setTicketFilter(status: 'none' | 'all', grouped = true) {
        table.setFilter({ ticketScanStatus: { $in: [status] } });
        table.setSort([{ key: grouped ? 'number' : 'status', order: SortItemDirection.ASC }], grouped ? grouping : null);
        table.delayFetchUntil = null;
    }

    async function scan(value: TicketPrivate, source: 'fetched' | 'patched' = 'fetched') {
        if (source === 'patched') {
            await manager.tickets.putPatch(TicketPrivate.patch({ id: value.id, secret: value.secret, scannedAt: new Date() }));
            return;
        }

        const scanned = value.clone();
        scanned.scannedAt = new Date();
        await tickets.putAll([scanned]);
        await manager.tickets.eventBus.sendEvent('fetched', [scanned]);
    }

    function disableList() {
        listEnabled = false;
    }

    return { table, orders, preview, ticket, other, sync, fetcher, setTicketFilter, scan, manager, grouping, order, receiveOrders, request, disableList };
}

export async function useTicketTable(listEnabled = true, secondStatus = OrderStatus.Created) {
    const setup = await useTicketOrders(listEnabled, secondStatus);
    const { table, grouping } = setup;
    let counts!: ReturnType<typeof useTableGroupCounts<PrivateOrderWithTickets>>;
    let selection!: ReturnType<typeof useTableSelection<PrivateOrderWithTickets>>;
    const app = createApp({
        setup() {
            selection = useTableSelection({ tableObjectFetcher: table, actions: [] }, ref(false), ref(true), vi.fn(), ref(listEnabled));
            counts = useTableGroupCounts(() => table, () => grouping);
            return () => null;
        },
    });
    app.mount(document.createElement('div'));
    onTestFinished(() => app.unmount());
    return { ...setup, counts, selection };
}

export function pause() {
    let resume!: () => void;
    const pending = new Promise<void>((resolve) => {
        resume = resolve;
    });
    onTestFinished(() => resume());
    return { pending, resume };
}
