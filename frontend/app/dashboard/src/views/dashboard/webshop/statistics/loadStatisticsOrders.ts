import { reportBrowserException } from '@stamhoofd/components/errors/reportCaughtException';
import { PrivateOrderWithTickets, Version, WebshopTicketType } from '@stamhoofd/structures';
import type { TicketPrivate } from '@stamhoofd/structures';
import { WebshopSettingsKeys } from '../repositories/WebshopSettingsStore';
import type { SyncProgress } from '../repositories/syncProgress';
import { isSyncCancelled, syncFailureKind } from '../repositories/syncProgress';
import type { WebshopManager } from '../WebshopManager';
import { countsInStatistics } from './webshopStatistics';

/** How much of a large download is done. The tickets follow after the orders. */
export type StatisticsProgress = SyncProgress & { part: 'orders' | 'tickets' };

/** Changes when an order or ticket is stored, also from another tab. */
export async function getStatisticsVersion({ orders, settings }: WebshopManager) {
    return [await orders.getChangeToken(), await settings.get<string>(WebshopSettingsKeys.TicketsChangeToken) ?? ''].join(' ');
}

/** Differs when an order, a payment or a scan changed. */
export function getFingerprint(orders: PrivateOrderWithTickets[]) {
    const last = orders.reduce((last, order) => Math.max(last, order.updatedAt.getTime()), 0);
    return orders
        .map((order) => {
            const payments = order.balanceItems.flatMap(item => item.payments).map(({ payment, price }) => `${payment.id} ${payment.status} ${payment.method} ${price}`).sort();
            return [
                order.id,
                order.updatedAt.getTime(),
                order.status,
                order.openBalance,
                ...payments,
                ...order.tickets.map(ticket => `${ticket.id} ${ticket.scannedAt?.getTime()}`).sort(),
                // An order can change again in the same second, which does not change its date
                order.updatedAt.getTime() === last ? JSON.stringify(order.data.encode({ version: Version })) : '',
            ].join();
        })
        .sort()
        .join('\n');
}

/**
 * Downloads the new orders and tickets of a webshop and reads all of them from the offline database, so the statistics
 * also work without internet.
 *
 * `onOrders` gets the orders before their tickets are loaded: an error in the tickets only hides the ticket statistics.
 * `onProgress` is only called when there is more than one page to download.
 * `withTickets`: false to only load the orders. `isSynced`: everything was just downloaded, so this only reads it.
 * `knownVersion`: does not read the orders, or call `onOrders`, when nothing changed since that version.
 * Resolves to the sync error if the offline orders were complete enough to use them, and to the version of what was read.
 */
export async function loadStatisticsOrders(manager: WebshopManager, onOrders: (orders: PrivateOrderWithTickets[], options: { withTickets: boolean }) => void, { onProgress, withTickets = true, isSynced = false, knownVersion }: { onProgress?: (progress: StatisticsProgress | null) => void; withTickets?: boolean; isSynced?: boolean; knownVersion?: string } = {}): Promise<{ syncError: Error | null; version: string }> {
    const signal = manager.syncSignal;
    const { orders, tickets, settings } = manager;

    if (!isSynced) {
        await manager.checkOrderAccess();
        signal.throwIfAborted();
    }
    await manager.loadWebshopIfNeeded(false);
    signal.throwIfAborted();

    // Show one sync warning only if the offline cache can still be read in full.
    let syncError = null as Error | null;
    const onSyncError = async (error: unknown, key: WebshopSettingsKeys.OrdersSyncCompleted | WebshopSettingsKeys.TicketsSyncCompleted) => {
        signal.throwIfAborted();
        // Another tab can finish or clear the cache without updating this manager's sync state.
        if (isSyncCancelled(signal, error) || syncFailureKind(error) === 'permanent' || !await settings.get<boolean>(key)) {
            throw error;
        }
        signal.throwIfAborted();
        reportBrowserException('browser.dashboard.webshop_statistics_view', error);
        syncError ??= error as Error;
    };

    if (!isSynced) {
        await orders.fetchAllUpdated({ signal, onProgress: progress => onProgress?.(progress && { ...progress, part: 'orders' }) }).catch(error => onSyncError(error, WebshopSettingsKeys.OrdersSyncCompleted));
        signal.throwIfAborted();
    }
    if (knownVersion !== undefined && await getStatisticsVersion(manager) === knownVersion) {
        await manager.assertCachedOrderAccess(signal);
        return { syncError, version: knownVersion };
    }
    if (!syncError) {
        // An empty incremental sync can leave a payment that another tab recovered in the local queue.
        await orders.refreshInvalidatedCandidates(null, signal);
    }
    signal.throwIfAborted();

    // Before reading: what changes while reading is then a next version
    const ordersToken = await orders.getChangeToken();

    // By id: an order that is updated while streaming can be received twice
    const byId = new Map<string, PrivateOrderWithTickets>();
    await orders.stream({
        signal,
        callback: (order) => {
            const withTickets = PrivateOrderWithTickets.create(order);
            if (countsInStatistics(withTickets) && !byId.has(order.id)) {
                byId.set(order.id, withTickets);
            }
        },
    });
    signal.throwIfAborted();

    const unresolved = syncError && await orders.hasUnresolvedPayments(signal);
    await manager.assertCachedOrderAccess(signal);
    if (syncError && unresolved) {
        throw syncError;
    }
    onOrders([...byId.values()], { withTickets: false });

    let ticketsToken = await settings.get<string>(WebshopSettingsKeys.TicketsChangeToken) ?? '';
    if (withTickets && manager.preview.meta.ticketType !== WebshopTicketType.None) {
        // Store the updated tickets locally first: only the local database also has the scans that still have to be sent.
        if (!isSynced) {
            await tickets.fetchAllUpdated({ signal, onProgress: progress => onProgress?.(progress && { ...progress, part: 'tickets' }) }).catch(error => onSyncError(error, WebshopSettingsKeys.TicketsSyncCompleted));
            signal.throwIfAborted();
        }

        ticketsToken = await settings.get<string>(WebshopSettingsKeys.TicketsChangeToken) ?? '';
        const byOrder = new Map<string, Map<string, TicketPrivate>>();
        await tickets.streamAll((ticket) => {
            if (byId.has(ticket.orderId) && !ticket.deletedAt) {
                const existing = byOrder.get(ticket.orderId) ?? new Map<string, TicketPrivate>();
                byOrder.set(ticket.orderId, existing.set(ticket.id, ticket));
            }
        }, signal);
        for (const [orderId, orderTickets] of byOrder) {
            byId.get(orderId)!.tickets = [...orderTickets.values()];
        }
        await manager.assertCachedOrderAccess(signal);
        onOrders([...byId.values()], { withTickets: true });
    }
    return { syncError, version: [ordersToken, ticketsToken].join(' ') };
}
