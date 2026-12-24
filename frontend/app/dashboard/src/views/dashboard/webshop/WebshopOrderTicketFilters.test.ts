import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { EncodeMedium, ObjectData } from '@stamhoofd/common-encoding';
import { SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import { getWebshopOrderUIFilterBuilders } from '@stamhoofd/components/filters/filter-builders/orders';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { Column } from '@stamhoofd/components/tables/classes/Column';
import type { TableActionSelection } from '@stamhoofd/components/tables/classes/TableAction';
import { InMemoryTableAction } from '@stamhoofd/components/tables/classes/TableAction';
import { useTableViewPreferences } from '@stamhoofd/components/tables/hooks/useTableViewPreferences';
import ModernTableView from '@stamhoofd/components/tables/ModernTableView.vue';
import { VisibleRow } from '@stamhoofd/components/tables/useTableSelection';
import type { SelectableWorkbook } from '@stamhoofd/frontend-excel-export/SelectableWorkbook';
import { OrganizationManager } from '@stamhoofd/frontend-application/OrganizationManager';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { PrivateOrderWithTickets } from '@stamhoofd/structures';
import { Address, CartItem, CountFilteredRequest, DiscountCode, LimitedFilteredRequest, mergeFilters, OrderStatus, Organization, OrganizationPrivateMetaData, PaymentMethod, Platform, PrivateOrder, PrivateWebshop, Product, ProductPrice, ProductType, SortItemDirection, TicketPrivate, UserWithMembers, Version, WebshopTakeoutMethod, WebshopTicketType, WebshopTimeSlot } from '@stamhoofd/structures';
import { MailchimpSettings } from '@stamhoofd/structures/mailchimp/MailchimpSettings.js';
import type { MockInstance } from 'vitest';
import { expect, it, onTestFinished, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, reactive } from 'vue';
import { SheetJsWriterAdapter } from '../../../classes/SheetJsWriterAdapter';
import { IndexBoxDecoder } from './IndexBox';
import { WebshopManager } from './WebshopManager';
import { OrderActionBuilder } from './orders/OrderActionBuilder';
import { OrderRequiredFilterHelper } from './orders/OrderRequiredFilterHelper';
import { useOrdersObjectFetcher } from './orders/useOrdersObjectFetcher';
import { createPrivateOrderIndexBox, OrderIndexedDBIndex, orderIndexesInMemoryFilterCompilers } from './ordersIndexedDBSorters';
import { compileOrderFilter, OrdersStore } from './repositories/WebshopOrdersRepo';
import { WebshopSettingsKeys } from './repositories/WebshopSettingsStore';
import { WebshopTicketPatchesStore, WebshopTicketsStore } from './repositories/WebshopTicketsRepo';
import { createScannerContext, useTicketOrders, useTicketTable, pause } from './webshopOrderTestHelpers';
import { waitForRows } from './webshopTableTestHelpers';

vi.mock('@stamhoofd/components/tables/hooks/useTableViewPreferences', { spy: true });

it.each([false, true])('checks a local scan on an earlier hidden bulk page before patching tickets (undo: %s)', async (undo) => {
    const { manager, table, grouping, fetcher, selection, scan, ticket, other } = await useTicketTable(true, OrderStatus.Prepared);
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    selection.isAllSelected.value = true;
    const menu = (await selection.buildMenuSelection())!;
    menu.selection.filter.limit = 1;
    const pages: string[][] = [];
    const fetch = fetcher.fetch.bind(fetcher);
    vi.spyOn(fetcher, 'fetch').mockImplementation(async (request, options) => {
        if (options?.bulk && pages.length === 1) {
            await scan(ticket, 'patched');
        }
        const page = await fetch(request, options);
        if (options?.bulk) {
            pages.push(page.results.map(order => order.id));
        }
        return page;
    });
    const patches = vi.spyOn(manager.tickets, 'putPatches');
    const builder = new OrderActionBuilder({
        webshopManager: manager, organizationManager: new OrganizationManager({} as SessionContext), platform: Platform.create({}), present: vi.fn(),
    });
    await builder.getTicketStatusActions()[undo ? 1 : 0].handle(menu.selection);
    expect(pages.slice(0, 2)).toEqual([['1'], ['2']]);
    expect(patches.mock.calls.at(-1)![0].map(patch => patch.secret)).toEqual([undo ? ticket.secret : other.secret]);
    expect(!!(await manager.tickets.get(ticket.secret))?.scannedAt).toBe(!undo);
});

it.each(['unchanged', 'deleted', 'canceled'])('checks hidden orders before scanning tickets across pages (%s)', async (change) => {
    const { manager, table, grouping, fetcher, selection, ticket, other, order } = await useTicketTable();
    table.setFilter({ status: { $eq: OrderStatus.Created } });
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['1', '2']);
    for (const [index, item] of table.objects.entries()) {
        const row = new VisibleRow<PrivateOrderWithTickets>();
        row.currentIndex = index;
        row.value = item;
        selection.toggleRow(row, true);
    }
    table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
    await expect.poll(() => table.visibleCount).toBe(0);
    const menu = (await selection.buildMenuSelection())!;
    menu.selection.filter.limit = 1;
    const second = new WebshopManager(createScannerContext(manager.database.userId), manager.preview);
    onTestFinished(() => second.closeDatabase());
    const fetch = fetcher.fetch.bind(fetcher);
    const pages: string[][] = [];
    vi.spyOn(fetcher, 'fetch').mockImplementation(async (request, options) => {
        const page = await fetch(request, options);
        if (options?.bulk) {
            pages.push(page.results.map(order => order.id));
            if (pages.length === 1) {
                const store = new OrdersStore({ database: second.database });
                if (change === 'deleted') {
                    await store.delete('1');
                } else if (change === 'canceled') {
                    await store.putAll([order(1, OrderStatus.Canceled)]);
                }
            }
        }
        return page;
    });
    const patches = vi.spyOn(manager.tickets, 'putPatches').mockResolvedValue();
    const builder = new OrderActionBuilder({
        webshopManager: manager, organizationManager: new OrganizationManager({} as SessionContext), platform: Platform.create({}), present: vi.fn(),
    });
    const action = builder.getTicketStatusActions()[0].handle(menu.selection);
    if (change === 'deleted') {
        await expect(action).rejects.toMatchObject({ code: 'ticket_selection_changed' });
        expect(patches).not.toHaveBeenCalled();
    } else {
        await action;
        expect(patches.mock.calls.map(([items]) => items.map(patch => patch.secret))).toEqual(change === 'canceled' ? [] : [[ticket.secret, other.secret]]);
    }
    expect(pages.slice(0, 2)).toEqual([['1'], ['2']]);
});

it.each(['undo', 'export', 'repeated'])('rechecks hidden scans during a bulk ticket action (%s)', async (mode) => {
    const { manager, table, grouping, fetcher, selection, ticket, other } = await useTicketTable();
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    await expect.poll(() => table.firstPageVersionCheck).toBeDefined();
    expect(table.objects).toEqual([]);
    selection.isAllSelected.value = true;
    const menu = (await selection.buildMenuSelection())!;
    menu.selection.filter.limit = 1;
    const scannedAt = new Date();
    const scan = (item: TicketPrivate, scannedBy: string) => manager.tickets.putPatch(TicketPrivate.patch({
        id: item.id, secret: item.secret, scannedAt, scannedBy,
    }));
    const fetch = fetcher.fetch.bind(fetcher);
    let pages = 0;
    vi.spyOn(fetcher, 'fetch').mockImplementation(async (request, options) => {
        if (options?.bulk && ++pages === 2) {
            await scan(ticket, 'Anne');
        }
        return fetch(request, options);
    });
    const read = manager.tickets.getForOrder.bind(manager.tickets);
    const reads: string[] = [];
    vi.spyOn(manager.tickets, 'getForOrder').mockImplementation(async (id, withPatches, transaction) => {
        const result = await read(id, withPatches, transaction);
        if (transaction?.objectStoreNames.contains(OrdersStore.storeName)) {
            return result;
        }
        reads.push(id);
        if (reads.length === 1) {
            await scan(other, 'Louise');
        } else if (mode === 'repeated') {
            await scan(ticket, 'Eva');
        }
        return result;
    });

    const builder = new OrderActionBuilder({
        webshopManager: manager, organizationManager: new OrganizationManager({} as SessionContext), platform: Platform.create({}), present: vi.fn(),
    });
    const download = vi.spyOn(builder, 'exportToExcel').mockResolvedValue();
    const patches = vi.spyOn(manager.tickets, 'putPatches');
    if (mode === 'export') {
        await builder.getActions().find(action => action.icon === 'download')!.handle(menu.selection);
        expect(download).toHaveBeenCalledOnce();
        expect(download.mock.calls[0][0].map(order => order.tickets[0])).toMatchObject([
            { scannedAt, scannedBy: 'Anne' }, { scannedAt, scannedBy: 'Louise' },
        ]);
    } else {
        const undo = builder.getTicketStatusActions()[1];
        if (mode === 'repeated') {
            await expect(undo.handle(menu.selection)).rejects.toMatchObject({ code: 'ticket_selection_changed' });
            expect(patches.mock.calls.flatMap(([items]) => items).some(item => item.scannedAt === null)).toBe(false);
        } else {
            await undo.handle(menu.selection);
            expect(patches.mock.calls.at(-1)![0].map(item => item.secret)).toEqual([ticket.secret, other.secret]);
        }
    }
    expect(reads).toEqual(['1', '2']);
});

it('rechecks the partial ticket filter before undoing scans on explicit orders', async () => {
    const { manager, table, grouping, fetcher, selection, scan, ticket, other } = await useTicketTable(true, OrderStatus.Prepared);
    const scanned = [ticket, other].map(item => TicketPrivate.create({
        orderId: item.orderId, secret: 'scanned-' + item.orderId, index: 2, total: 2, scannedAt: new Date(),
    }));
    await new WebshopTicketsStore({ database: manager.database }).putAll(scanned);
    table.setFilter({ ticketScanStatus: { $in: ['partial'] } });
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    const selected = selection.buildSelectionObject(await manager.getAllOrdersWithPatchedTickets(), true);
    selected.filter.limit = 1;
    const fetch = fetcher.fetch.bind(fetcher);
    let pages = 0;
    vi.spyOn(fetcher, 'fetch').mockImplementation(async (request, options) => {
        if (options?.bulk && ++pages === 2) {
            await scan(ticket, 'patched');
        }
        return fetch(request, options);
    });
    const patches = vi.spyOn(manager.tickets, 'putPatches');
    const builder = new OrderActionBuilder({
        webshopManager: manager, organizationManager: new OrganizationManager({} as SessionContext), platform: Platform.create({}), present: vi.fn(),
    });
    await builder.getTicketStatusActions()[1].handle(selected);
    expect(pages).toBe(2);
    // An order left the filter in the meantime, so no scan is undone.
    expect(patches.mock.calls.flatMap(([items]) => items).some(item => item.scannedAt === null)).toBe(false);
    for (const { secret } of [ticket, ...scanned]) {
        expect((await manager.tickets.get(secret))?.scannedAt).toBeTruthy();
    }
});

it.each([
    { exclude: false, swap: false },
    { exclude: false, swap: true },
    { exclude: true, swap: false },
    { exclude: true, swap: true },
])('validates retained selections in columns after leaving a group (exclude: $exclude, swap: $swap)', async ({ exclude, swap }) => {
    const { manager, table, orders, order, grouping, selection, ticket, other } = await useTicketTable();
    const matches = exclude ? ['1', '3'] : ['1'];
    if (exclude) {
        await orders.putAll([order(3)]);
    }
    other.scannedAt = new Date();
    await new WebshopTicketsStore({ database: manager.database }).putAll([other]);
    table.setFilter({ ticketScanStatus: { $in: ['none'] } });
    const sort = [{ key: 'number', order: SortItemDirection.ASC }];
    table.setSort(sort, grouping);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), matches);
    await expect.poll(() => table.totalFilteredCount).toBe(matches.length);
    selection.isAllSelected.value = true;
    if (exclude) {
        const excluded = new VisibleRow<PrivateOrderWithTickets>();
        excluded.currentIndex = 1;
        excluded.value = table.objects[1];
        selection.toggleRow(excluded, false);
    }
    table.setSort(sort);
    await waitForRows(table, () => table.objects.map(item => item.id), matches);
    const menu = (await selection.buildMenuSelection())!;
    expect(menu.selection.markedRowsAreSelected).toBe(false);
    expect([...menu.selection.markedRows.keys()]).toEqual(exclude ? ['3'] : []);
    expect(selection.isAllSelected.value).toBe(!exclude);
    expect([...menu.singleSelection!.markedRows.keys()]).toEqual(['1']);
    const builder = new OrderActionBuilder({
        webshopManager: manager, organizationManager: new OrganizationManager({} as SessionContext), platform: Platform.create({}), present: vi.fn(),
    });
    const markAs = vi.spyOn(builder, 'markAs').mockResolvedValue();
    if (swap) {
        const second = new WebshopManager(createScannerContext(manager.database.userId), manager.preview);
        onTestFinished(() => second.closeDatabase());
        vi.spyOn(second.tickets, 'trySavePatches').mockResolvedValue();
        await second.tickets.putPatches([
            TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt: new Date() }),
            TicketPrivate.patch({ id: other.id, secret: other.secret, scannedAt: null }),
        ]);
    }
    expect(table.totalFilteredCount).toBe(matches.length);
    await builder.getStatusActions()[0].handle(menu.selection);
    if (!swap) {
        expect(markAs.mock.calls.map(([items]) => items.map(item => item.id))).toEqual([['1']]);
        return;
    }
    expect(markAs).not.toHaveBeenCalled();
    await waitForRows(table, () => table.objects.map(item => item.id), exclude ? ['2', '3'] : ['2']);
    // A new menu takes the orders that match now, still without the excluded one.
    const reopened = (await selection.buildMenuSelection())!;
    await builder.getStatusActions()[0].handle(reopened.selection);
    expect(markAs.mock.calls.map(([items]) => items.map(item => item.id))).toEqual([['2']]);
});

it.each(['swap', 'unchanged', 'unfiltered', 'late count', 'export swap', 'export unchanged', 'reverse swap', 'reverse unchanged'])('checks the original hidden selection before a bulk action (%s)', async (mode) => {
    const { manager, table, orders, order, grouping, selection, ticket, other, fetcher } = await useTicketTable(true, OrderStatus.Prepared);
    const replacement = TicketPrivate.create({ orderId: '3', secret: 'ticket-3', index: 1, total: 1, scannedAt: new Date() });
    if (mode !== 'unfiltered') {
        await orders.putAll([order(3)]);
        await new WebshopTicketsStore({ database: manager.database }).putAll([replacement]);
        table.setFilter({ ticketScanStatus: { $in: ['none'] } });
    }
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    const hidden = { $not: { status: { $eq: OrderStatus.Created } } };
    table.setCollapsedFilter(hidden);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    await expect.poll(() => table.fetchingData).toBe(false);
    expect(table.firstPageVersionCheck).toBeDefined();
    selection.isAllSelected.value = true;
    const excluded = new VisibleRow<PrivateOrderWithTickets>();
    excluded.currentIndex = 0;
    excluded.value = table.objects[0];
    selection.toggleRow(excluded, false);
    expect(selection.getExpectedSelectionLength()).toBe(1);

    const builder = new OrderActionBuilder({
        webshopManager: manager, organizationManager: new OrganizationManager({} as SessionContext), platform: Platform.create({}), present: vi.fn(),
    });
    const markAs = vi.spyOn(builder, 'markAs').mockResolvedValue();
    const opened = mode.startsWith('export') ? await selection.buildMenuSelection() : undefined;
    const collapse = () => table.setCollapsedFilter({ $and: [hidden, { $not: { status: { $eq: OrderStatus.Prepared } } }] }, { key: OrderStatus.Prepared, start: 0 });
    const delayed = pause();
    const generation = table.groupCountGeneration;
    if (mode === 'late count') {
        const original = table.firstPageVersionCheck;
        const count = fetcher.fetchCount.bind(fetcher);
        const ready = pause();
        vi.spyOn(fetcher, 'fetchCount').mockImplementationOnce(async (...args) => {
            const result = await count(...args);
            ready.resume();
            await delayed.pending;
            return result;
        });
        collapse();
        await ready.pending;
        await expect.poll(() => table.firstPageVersionCheck).not.toBe(original);
        await expect.poll(() => table.fetchingData).toBe(false);
    }

    const swap = mode.endsWith('swap') || mode === 'late count';
    if (swap || mode === 'unfiltered') {
        const second = new WebshopManager(createScannerContext(manager.database.userId), manager.preview);
        onTestFinished(() => second.closeDatabase());
        vi.spyOn(second.tickets, 'trySavePatches').mockResolvedValue();
        const patches = swap
            ? [
                    TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt: new Date() }),
                    TicketPrivate.patch({ id: replacement.id, secret: replacement.secret, scannedAt: null }),
                ]
            : [TicketPrivate.patch({ id: other.id, secret: other.secret, scannedAt: new Date() })];
        await second.tickets.putPatches(patches);
    }
    if (mode.startsWith('export')) {
        const exported = vi.spyOn(builder, 'exportToExcel').mockResolvedValue();
        await builder.getActions().find(action => action.icon === 'download')!.handle(opened!.selection);
        expect(exported.mock.calls.map(([items]) => items.map(item => item.id))).toEqual(swap ? [] : [['1']]);
    } else if (mode.startsWith('reverse')) {
        const original = table.firstPageVersionCheck;
        table.setSort([{ key: 'number', order: SortItemDirection.ASC }], { ...grouping, direction: SortItemDirection.DESC });
        await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
        expect(table.firstPageVersionCheck).not.toBe(original);
    } else {
        if (mode === 'late count') {
            delayed.resume();
            await expect.poll(() => table.groupCountGeneration).toBeGreaterThan(generation);
        } else {
            collapse();
        }
        await expect.poll(() => table.visibleCount).toBe(0);
    }
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    await expect.poll(() => table.fetchingData).toBe(false);
    const menu = (await selection.buildMenuSelection())!;
    await builder.getStatusActions()[0].handle(menu.selection);
    // The export menu was opened before the swap. This menu takes the orders that match now, never the excluded one.
    expect(markAs.mock.calls.map(([items]) => items.map(item => item.id))).toEqual([[swap ? '3' : '1']]);
});

it.each(['send', 'sync'].flatMap(action => [false, true].map(explicit => ({ action, explicit }))))('pins $action recipients to the selected IDs while local scans are pending (explicit: $explicit)', async ({ action, explicit }) => {
    const { manager, table, selection, ticket, other, setTicketFilter } = await useTicketTable();
    const scanned = other.clone();
    scanned.scannedAt = new Date();
    await new WebshopTicketsStore({ database: manager.database }).putAll([scanned]);
    await manager.tickets.putPatches([
        TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt: new Date() }),
        TicketPrivate.patch({ id: other.id, secret: other.secret, scannedAt: null }),
    ]);
    setTicketFilter('none');
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
    await expect.poll(() => table.totalFilteredCount).toBe(1);
    if (explicit) {
        selection.isAllSelected.value = true;
    }
    const menu = (await selection.buildMenuSelection())!;
    expect(menu.selection.markedRowsAreSelected).toBe(explicit ? false : null);
    const filter = await recipientFilter(manager, menu.selection, action);
    expect(filter).toEqual({ $and: [
        { webshopId: manager.preview.id, status: { $neq: OrderStatus.Deleted } },
        { id: { $in: ['2'] } },
    ] });
});

it.each(['send', 'sync'])('blocks %s when an order arrives after the hidden orders could not be read', async (action) => {
    const { manager, table, grouping, selection, orders, order, fetcher } = await useTicketTable(true, OrderStatus.Prepared);
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.setCollapsedFilter({ $not: { status: { $in: [OrderStatus.Created, OrderStatus.Prepared] } } });
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await expect.poll(() => table.visibleCount).toBe(0);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    await expect.poll(() => table.firstPageVersionCheck).toBeDefined();
    selection.isAllSelected.value = true;
    vi.spyOn(fetcher, 'fetchCount').mockRejectedValueOnce(new Error('Read failed'));
    const menu = (await selection.buildMenuSelection())!;
    expect(menu.selection.shownInverseSelection?.count).toBeNull();
    await orders.putAll([order(3)]);
    const organization = Organization.create({ privateMeta: OrganizationPrivateMetaData.create({ mailchimp: MailchimpSettings.create({ audienceId: 'test' }) }) });
    const context = { organization, auth: { hasFullAccess: () => true } } as unknown as SessionContext;
    const platform = Platform.create({});
    platform.config.featureFlags.push('mailchimp', 'table-list-view');
    const builder = new OrderActionBuilder({ webshopManager: manager, organizationManager: new OrganizationManager(context), platform, present: vi.fn() });
    const recipients = vi.spyOn(builder, action === 'send' ? 'openMail' : 'syncWithMailchimp').mockResolvedValue();
    await builder.getActions().find(item => item.icon === action)!.handle(menu.selection);
    expect(recipients).not.toHaveBeenCalled();
});

it.each(['send', 'sync'])('limits %s to selected hidden orders when another order arrives on the server', async (action) => {
    const { manager, table, grouping, selection, order } = await useTicketTable(true, OrderStatus.Prepared);
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    selection.isAllSelected.value = true;
    const excluded = new VisibleRow<PrivateOrderWithTickets>();
    excluded.currentIndex = 0;
    excluded.value = table.objects[0];
    selection.toggleRow(excluded, false);
    const menu = (await selection.buildMenuSelection())!;
    const filter = await recipientFilter(manager, menu.selection, action);
    const onServer = [order(1), order(2, OrderStatus.Prepared), order(3)];
    expect(onServer.filter(compileOrderFilter(filter!)).map(item => item.id)).toEqual(['1']);
});

it('never acts on an excluded order that leaves the filter, collapses, changes view and comes back', async () => {
    const { manager, table, orders, order, grouping, selection, ticket } = await useTicketTable(true, OrderStatus.Prepared);
    const third = TicketPrivate.create({ orderId: '3', secret: 'ticket-3', index: 1, total: 1 });
    await orders.putAll([order(3)]);
    const tickets = new WebshopTicketsStore({ database: manager.database });
    await tickets.putAll([third]);
    const sort = [{ key: 'number', order: SortItemDirection.ASC }];
    table.setFilter({ ticketScanStatus: { $in: ['none'] } });
    table.setSort(sort, grouping);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['1', '3', '2']);
    await expect.poll(() => table.totalFilteredCount).toBe(3);
    selection.isAllSelected.value = true;
    const excluded = new VisibleRow<PrivateOrderWithTickets>();
    excluded.currentIndex = 0;
    excluded.value = table.objects[0];
    selection.toggleRow(excluded, false);

    const builder = new OrderActionBuilder({
        webshopManager: manager, organizationManager: new OrganizationManager({} as SessionContext), platform: Platform.create({}), present: vi.fn(),
    });
    const markAs = vi.spyOn(builder, 'markAs').mockResolvedValue();
    async function changeStatus() {
        await expect.poll(() => table.fetchingData).toBe(false);
        markAs.mockClear();
        await builder.getStatusActions()[0].handle((await selection.buildMenuSelection())!.selection);
        return markAs.mock.calls.map(([items]) => items.map(item => item.id).sort());
    }
    const scan = async (scannedAt: Date | null) => {
        const changed = ticket.clone();
        changed.scannedAt = scannedAt;
        await tickets.putAll([changed]);
        await manager.tickets.eventBus.sendEvent('fetched', [changed]);
        await expect.poll(() => table.totalFilteredCount).toBe(scannedAt ? 2 : 3);
    };
    table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
    await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
    expect(await changeStatus()).toEqual([['2', '3']]);
    await scan(new Date());
    expect(await changeStatus()).toEqual([['2', '3']]);
    await scan(null);
    expect(await changeStatus()).toEqual([['2', '3']]);
    table.setCollapsedFilter(null);
    table.setSort(sort);
    await waitForRows(table, () => table.objects.map(item => item.id), ['1', '2', '3']);
    expect(await changeStatus()).toEqual([['2', '3']]);
    expect(selection.getExpectedSelectionLength()).toBe(2);
});

it.each(['send', 'sync'])('collects unfiltered %s recipients without decoding collapsed orders', async (action) => {
    const { manager, table, grouping, selection, order } = await useTicketTable(true, OrderStatus.Prepared);
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    const decode = vi.spyOn(IndexBoxDecoder.prototype, 'decode');
    onTestFinished(() => decode.mockRestore());
    selection.isAllSelected.value = true;
    const menu = (await selection.buildMenuSelection())!;
    const filter = await recipientFilter(manager, menu.selection, action);
    const onServer = [order(1), order(2, OrderStatus.Prepared), order(3)];
    expect(onServer.filter(compileOrderFilter(filter!)).map(item => item.id)).toEqual(['1', '2']);
    expect(decode.mock.results.map(result => (result.value as PrivateOrder).id)).not.toContain('1');
});

async function recipientFilter(manager: WebshopManager, selection: TableActionSelection<PrivateOrderWithTickets>, action: string) {
    const organization = Organization.create({ privateMeta: OrganizationPrivateMetaData.create({ mailchimp: MailchimpSettings.create({ audienceId: 'test' }) }) });
    const context = { organization, auth: { hasFullAccess: () => true } } as unknown as SessionContext;
    const platform = Platform.create({});
    platform.config.featureFlags.push('mailchimp', 'table-list-view');
    const present = vi.fn();
    const builder = new OrderActionBuilder({ webshopManager: manager, organizationManager: new OrganizationManager(context), platform, present });
    await builder.getActions().find(item => item.icon === action)!.handle(selection);
    expect(present).toHaveBeenCalledOnce();
    const root: ComponentWithProperties = present.mock.calls[0][0].components[0].properties.root;
    const dialog: ComponentWithProperties = await root.properties.promise();
    const request: LimitedFilteredRequest = action === 'send' ? dialog.properties.recipientFilterOptions[0].options[0].value[0] : dialog.properties.request;
    return request.filter;
}

it.each(['send', 'sync', 'status'].flatMap(action => ['collapsed', 'expanded', 'columns', 'after sorting', 'after expanding'].map(layout => ({ action, layout }))))('keeps the same ticket count selection for $action after another tab scans a ticket ($layout)', async ({ action, layout }) => {
    const { manager, table, grouping, selection, ticket, order } = await useTicketTable(true, OrderStatus.Prepared);
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], layout === 'columns' ? null : grouping);
    const collapsed = layout === 'collapsed' || layout === 'after expanding';
    if (collapsed) {
        table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
    }
    table.setFilter({ ticketCount: { $gt: 0 } });
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), collapsed ? ['2'] : ['1', '2']);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    if (layout !== 'after sorting') {
        selection.isAllSelected.value = true;
    }
    if (layout === 'after sorting' || layout === 'after expanding') {
        const original = table.firstPageVersionCheck;
        if (collapsed) {
            table.setCollapsedFilter(null, { key: OrderStatus.Created, start: 0 });
        } else {
            table.setSort([{ key: 'number', order: SortItemDirection.DESC }], grouping);
        }
        await waitForRows(table, () => table.objects.map(item => item.id), ['1', '2']);
        expect(table.firstPageVersionCheck).not.toBe(original);
        if (layout === 'after sorting') {
            selection.isAllSelected.value = true;
        }
    }
    const menu = (await selection.buildMenuSelection())!;
    const second = new WebshopManager(createScannerContext(manager.database.userId), manager.preview);
    onTestFinished(() => second.closeDatabase());
    vi.spyOn(second.tickets, 'trySavePatches').mockResolvedValue();
    await second.tickets.putPatches([TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt: new Date() })]);
    expect((await second.tickets.get(ticket.secret))?.scannedAt).toBeTruthy();
    if (action === 'status') {
        const platform = Platform.create({});
        platform.config.featureFlags.push('table-list-view');
        const builder = new OrderActionBuilder({
            webshopManager: manager, organizationManager: new OrganizationManager({} as SessionContext), platform, present: vi.fn(),
        });
        const markAs = vi.spyOn(builder, 'markAs').mockResolvedValue();
        await builder.getStatusActions()[0].handle(menu.selection);
        expect(markAs.mock.calls.map(([items]) => items.map(item => item.id))).toEqual([['1', '2']]);
    } else {
        const filter = await recipientFilter(manager, menu.selection, action);
        const onServer = [order(1), order(2, OrderStatus.Prepared), order(3)];
        expect(onServer.filter(compileOrderFilter(filter!)).map(item => item.id)).toEqual(['1', '2']);
    }
});

it.each([false, true])('rejects a temporary hidden match while opening the menu (exclude: %s)', async (exclude) => {
    const { manager, table, orders, order, ticket, other, setTicketFilter, selection, fetcher } = await useTicketTable(true, OrderStatus.Prepared);
    const tickets = new WebshopTicketsStore({ database: manager.database });
    const replacement = TicketPrivate.create({ orderId: '3', secret: 'ticket-3', index: 1, total: 1, scannedAt: new Date() });
    await orders.putAll([order(3)]);
    if (!exclude) {
        other.scannedAt = new Date();
    }
    await tickets.putAll([other, replacement]);
    setTicketFilter('none');
    table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
    table.setVisible(0, 9);
    await expect.poll(() => table.totalFilteredCount).toBe(exclude ? 2 : 1);
    await expect.poll(() => table.firstPageVersionCheck).toBeDefined();
    selection.isAllSelected.value = true;
    if (exclude) {
        const row = new VisibleRow<PrivateOrderWithTickets>();
        row.currentIndex = 0;
        row.value = table.objects[0];
        selection.toggleRow(row, false);
    }
    expect(selection.getExpectedSelectionLength()).toBe(1);

    const fetch = fetcher.fetch.bind(fetcher);
    const collected: string[] = [];
    vi.spyOn(fetcher, 'fetch').mockImplementationOnce(async (...args) => {
        const swapped = [ticket.clone(), replacement.clone()];
        swapped[0].scannedAt = new Date();
        swapped[1].scannedAt = null;
        await tickets.putAll(swapped);
        const page = await fetch(...args);
        collected.push(...page.results.map(item => item.id));
        await tickets.putAll([ticket, replacement]);
        return page;
    });
    const menu = (await selection.buildMenuSelection())!;
    expect(collected).toEqual([]);
    expect(menu.singleSelection).toBeUndefined();
    expect(menu.selection.shownInverseSelection).toEqual({ loadedIds: ['1'], count: 1 });
});

it.each(['status', 'send', 'sync'].flatMap(action => [false, true].map(exclude => ({ action, exclude }))))('rejects a temporary hidden match collected for $action before a scan is restored (exclude: $exclude)', async ({ action, exclude }) => {
    const { manager, table, orders, order, setTicketFilter, selection, fetcher } = await useTicketTable(true, OrderStatus.Prepared);
    const extra = TicketPrivate.create({ orderId: '3', secret: 'ticket-3', index: 1, total: 1, scannedAt: new Date() });
    await orders.putAll([order(3), order(4)]);
    await new WebshopTicketsStore({ database: manager.database }).putAll([extra]);
    setTicketFilter('none');
    table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
    await expect.poll(() => table.totalFilteredCount).toBe(3);
    selection.isAllSelected.value = true;
    if (exclude) {
        const row = new VisibleRow<PrivateOrderWithTickets>();
        row.currentIndex = 0;
        row.value = table.objects[0];
        selection.toggleRow(row, false);
    }
    const menu = (await selection.buildMenuSelection())!;
    const second = new WebshopManager(createScannerContext(manager.database.userId), manager.preview);
    onTestFinished(() => second.closeDatabase());
    vi.spyOn(second.tickets, 'trySavePatches').mockResolvedValue();
    const update = (scannedAt: Date | null) => second.tickets.putPatches([TicketPrivate.patch({ id: extra.id, secret: extra.secret, scannedAt })]);
    await update(null);
    const collected: string[] = [];
    if (action === 'status') {
        const fetch = fetcher.fetch.bind(fetcher);
        vi.spyOn(fetcher, 'fetch').mockImplementationOnce(async (...args) => {
            const page = await fetch(...args);
            collected.push(...page.results.map(item => item.id));
            await update(new Date());
            return page;
        });
    } else {
        const count = fetcher.fetchCount.bind(fetcher);
        vi.spyOn(fetcher, 'fetchCount').mockImplementationOnce(async (query, options) => {
            const result = await count(query, {
                ...options,
                onMatch: (id) => {
                    collected.push(id);
                    options?.onMatch?.(id);
                },
            });
            await update(new Date());
            return result;
        });
    }
    const organization = Organization.create({ privateMeta: OrganizationPrivateMetaData.create({ mailchimp: MailchimpSettings.create({ audienceId: 'test' }) }) });
    const context = { organization, auth: { hasFullAccess: () => true } } as unknown as SessionContext;
    const platform = Platform.create({});
    platform.config.featureFlags.push('mailchimp', 'table-list-view');
    const builder = new OrderActionBuilder({ webshopManager: manager, organizationManager: new OrganizationManager(context), platform, present: vi.fn() });
    const markAs = vi.spyOn(builder, 'markAs').mockResolvedValue();
    const recipients = vi.spyOn(builder, action === 'send' ? 'openMail' : 'syncWithMailchimp').mockResolvedValue();
    const command = action === 'status' ? builder.getStatusActions()[0] : builder.getActions().find(item => item.icon === action)!;
    await command.handle(menu.selection);
    expect(collected).toContain('3');
    expect(markAs).not.toHaveBeenCalled();
    expect(recipients).not.toHaveBeenCalled();
});

it.each(['scroll', 'heading', 'send', 'sync'].flatMap(action => [false, true].map(swap => ({ action, swap }))))('keeps the original ticket selection for $action (swap: $swap)', async ({ action, swap }) => {
    const { manager, table, orders, order, grouping, selection, ticket } = await useTicketTable(true, OrderStatus.Prepared);
    const replacement = TicketPrivate.create({ orderId: '3', secret: 'ticket-3', index: 1, total: 1, scannedAt: new Date() });
    await orders.putAll([order(3), order(4, OrderStatus.Prepared), order(5, OrderStatus.Prepared)]);
    await new WebshopTicketsStore({ database: manager.database }).putAll([replacement]);
    table.minimumLimit = 2;
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
    table.setFilter({ ticketScanStatus: { $in: ['none'] } });
    table.delayFetchUntil = null;
    table.setVisible(0, 1);
    await waitForRows(table, () => table.objects.map(item => item.id), ['2', '4']);
    await expect.poll(() => table.totalFilteredCount).toBe(4);
    await expect.poll(() => table.fetchingData).toBe(false);
    selection.isAllSelected.value = true;
    const excluded = new VisibleRow<PrivateOrderWithTickets>();
    excluded.currentIndex = 0;
    excluded.value = table.objects[0];
    selection.toggleRow(excluded, false);
    expect(selection.getExpectedSelectionLength()).toBe(3);
    const recipient = action === 'send' || action === 'sync';
    const opened = recipient ? await selection.buildMenuSelection() : undefined;
    const original = table.firstPageVersionCheck;
    if (swap) {
        const second = new WebshopManager(createScannerContext(manager.database.userId), manager.preview);
        onTestFinished(() => second.closeDatabase());
        vi.spyOn(second.tickets, 'trySavePatches').mockResolvedValue();
        await second.tickets.putPatches([
            TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt: new Date() }),
            TicketPrivate.patch({ id: replacement.id, secret: replacement.secret, scannedAt: null }),
        ]);
    }

    const organization = Organization.create({ privateMeta: OrganizationPrivateMetaData.create({ mailchimp: MailchimpSettings.create({ audienceId: 'test' }) }) });
    const context = { organization, auth: { hasFullAccess: () => true } } as unknown as SessionContext;
    const platform = Platform.create({});
    platform.config.featureFlags.push('mailchimp', 'table-list-view');
    const builder = new OrderActionBuilder({ webshopManager: manager, organizationManager: new OrganizationManager(context), platform, present: vi.fn() });
    if (recipient) {
        const recipients = vi.spyOn(builder, action === 'send' ? 'openMail' : 'syncWithMailchimp').mockResolvedValue();
        await builder.getActions().find(item => item.icon === action)!.handle(opened!.selection);
        expect(recipients).toHaveBeenCalledTimes(swap ? 0 : 1);
    } else {
        if (action === 'scroll') {
            table.setVisible(1, 2);
            await waitForRows(table, () => table.objects.map(item => item.id), ['2', '4', '5']);
        } else {
            await table.fetchGroupCount({ status: { $eq: OrderStatus.Created } }, new AbortController().signal);
        }
        if (swap) {
            await expect.poll(() => table.firstPageVersionCheck).not.toBe(original);
        }
        await expect.poll(() => table.fetchingData).toBe(false);
        await expect.poll(() => table.totalFilteredCount).toBe(4);
        const menu = (await selection.buildMenuSelection())!;
        const markAs = vi.spyOn(builder, 'markAs').mockResolvedValue();
        await builder.getStatusActions()[0].handle(menu.selection);
        expect(markAs.mock.calls.map(([items]) => items.map(item => item.id))).toEqual([[swap ? '3' : '1', '4', '5']]);
    }
});

it.each([false, true].flatMap(swap => [
    { exclude: true, changeFilter: false, swap },
    { exclude: false, changeFilter: false, swap },
    { exclude: false, changeFilter: true, swap },
]))('checks hidden exclusions after a ticket sync while collapsing offline (exclude: $exclude, change filter: $changeFilter, swap: $swap)', async ({ exclude, changeFilter, swap }) => {
    const { manager, table, orders, order, grouping, selection, ticket, sync, fetcher } = await useTicketTable(true, OrderStatus.Prepared);
    const replacement = TicketPrivate.create({ orderId: '3', secret: 'ticket-3', index: 1, total: 1, scannedAt: new Date() });
    const tickets = new WebshopTicketsStore({ database: manager.database });
    await orders.putAll([order(3)]);
    await tickets.putAll([replacement]);
    if (changeFilter) {
        table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
        table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
        table.delayFetchUntil = null;
        table.setVisible(0, 9);
        await expect.poll(() => table.totalFilteredCount).toBe(3);
        await expect.poll(() => table.fetchingData).toBe(false);
        selection.isAllSelected.value = true;
        fetcher.reset();
        sync.mockClear();
    }
    sync.mockRejectedValueOnce(new SimpleError({ code: 'network_error', message: 'Offline' }));
    table.setFilter({ ticketScanStatus: { $in: ['none'] } });
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    const hidden = { $not: { status: { $eq: OrderStatus.Created } } };
    table.setCollapsedFilter(hidden);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    await expect.poll(() => table.fetchingData).toBe(false);
    expect(fetcher.isOffline).toBe(true);
    if (!changeFilter) {
        selection.isAllSelected.value = true;
    }
    if (exclude) {
        const excluded = new VisibleRow<PrivateOrderWithTickets>();
        excluded.currentIndex = 0;
        excluded.value = table.objects[0];
        selection.toggleRow(excluded, false);
    }
    expect(selection.getExpectedSelectionLength()).toBe(exclude ? 1 : 2);
    const original = table.firstPageVersionCheck;
    sync.mockImplementationOnce(async () => {
        const changes = [ticket.clone(), replacement.clone()];
        if (swap) {
            changes[0].scannedAt = new Date();
            changes[1].scannedAt = null;
            await tickets.putAll(changes);
        }
        await manager.tickets.eventBus.sendEvent('fetched', changes);
    });
    table.setCollapsedFilter({ $and: [hidden, { $not: { status: { $eq: OrderStatus.Prepared } } }] }, { key: OrderStatus.Prepared, start: 0 });
    await expect.poll(() => sync.mock.calls.length).toBe(2);
    await expect.poll(() => table.firstPageVersionCheck).not.toBe(original);
    await expect.poll(() => table.fetchingData).toBe(false);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    expect(table.objects).toEqual([]);
    const menu = (await selection.buildMenuSelection())!;
    const builder = new OrderActionBuilder({
        webshopManager: manager, organizationManager: new OrganizationManager({} as SessionContext), platform: Platform.create({}), present: vi.fn(),
    });
    const markAs = vi.spyOn(builder, 'markAs').mockResolvedValue();
    await builder.getStatusActions()[0].handle(menu.selection);
    expect(markAs.mock.calls.map(([items]) => items.map(item => item.id).sort())).toEqual([[...(swap ? [] : ['1']), ...(exclude ? [] : ['2']), ...(swap ? ['3'] : [])]]);
});

it.each([false, true])('preserves hidden membership when excluding a visible row during a recount (swap: %s)', async (swap) => {
    const { manager, table, orders, order, grouping, selection, ticket, fetcher } = await useTicketTable(true, OrderStatus.Prepared);
    const replacement = TicketPrivate.create({ orderId: '3', secret: 'ticket-3', index: 1, total: 1, scannedAt: new Date() });
    const tickets = new WebshopTicketsStore({ database: manager.database });
    await orders.putAll([order(3)]);
    await tickets.putAll([replacement]);
    table.setFilter({ ticketScanStatus: { $in: ['none'] } });
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    const hidden = { $not: { status: { $eq: OrderStatus.Created } } };
    table.setCollapsedFilter(hidden);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    await expect.poll(() => table.fetchingData).toBe(false);
    await expect.poll(() => table.visibleCount).toBe(1);
    selection.isAllSelected.value = true;
    const original = table.firstPageVersionCheck;
    const gate = pause();
    const started = pause();
    const count = fetcher.fetchCount.bind(fetcher);
    vi.spyOn(fetcher, 'fetchCount').mockImplementation(async (request, options) => {
        const total = await count(request, options);
        if (options?.onMatch) {
            started.resume();
            await gate.pending;
        }
        return total;
    });
    const changes = [ticket.clone(), replacement.clone()];
    if (swap) {
        changes[0].scannedAt = new Date();
        changes[1].scannedAt = null;
        await tickets.putAll(changes);
    }
    await manager.tickets.eventBus.sendEvent('fetched', changes);
    await expect.poll(() => table.firstPageVersionCheck).not.toBe(original);
    await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    await expect.poll(() => table.fetchingData).toBe(false);
    const excluded = new VisibleRow<PrivateOrderWithTickets>();
    excluded.currentIndex = 0;
    excluded.value = table.objects[0];
    selection.toggleRow(excluded, false);
    const pending = selection.buildMenuSelection();
    await started.pending;
    gate.resume();
    const menu = (await pending)!;
    const builder = new OrderActionBuilder({
        webshopManager: manager, organizationManager: new OrganizationManager({} as SessionContext), platform: Platform.create({}), present: vi.fn(),
    });
    const markAs = vi.spyOn(builder, 'markAs').mockResolvedValue();
    await builder.getStatusActions()[0].handle(menu.selection);
    expect(markAs.mock.calls.map(([items]) => items.map(item => item.id))).toEqual([[swap ? '3' : '1']]);
});

it.each([
    { exclude: true, reset: false, expected: ['1'] },
    { exclude: true, reset: true, expected: ['1', '2', '4'] },
    { exclude: false, reset: false, expected: ['2', '3', '4'] },
    { exclude: false, reset: true, expected: ['3'] },
])('preserves earlier choices while shrinking a Shift range with a collapsed order (exclude: $exclude, reset: $reset)', async ({ exclude, reset, expected }) => {
    const { manager, table, orders, order, grouping, selection } = await useTicketTable(true, OrderStatus.Prepared);
    await orders.putAll([order(3, OrderStatus.Prepared), order(4, OrderStatus.Prepared)]);
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['2', '3', '4']);
    await expect.poll(() => table.totalFilteredCount).toBe(4);
    const row = (index: number) => {
        const visible = new VisibleRow<PrivateOrderWithTickets>();
        visible.currentIndex = index;
        visible.value = table.objects[index];
        return visible;
    };
    selection.isAllSelected.value = exclude;
    selection.toggleRow(row(2), !exclude);
    selection.toggleRow(row(0), !exclude);
    await selection.onClickRow(row(2), new MouseEvent('click', { shiftKey: true }));
    expect(selection.getExpectedSelectionLength()).toBe(exclude ? 1 : 3);
    if (reset) {
        selection.isAllSelected.value = false;
        if (exclude) {
            selection.isAllSelected.value = true;
        }
    }
    await selection.onClickRow(row(1), new MouseEvent('click', { shiftKey: true }));
    const menu = (await selection.buildMenuSelection())!;
    const builder = new OrderActionBuilder({
        webshopManager: manager, organizationManager: new OrganizationManager({} as SessionContext), platform: Platform.create({}), present: vi.fn(),
    });
    const markAs = vi.spyOn(builder, 'markAs').mockResolvedValue();
    await builder.getStatusActions()[0].handle(menu.selection);
    expect(markAs.mock.calls.map(([items]) => items.map(item => item.id))).toEqual([expected]);
});

it('keeps classic Shift range adjustment when the list flag is disabled', async () => {
    const { table, orders, order, selection } = await useTicketTable(false);
    await orders.putAll([order(3), order(4)]);
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }]);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['1', '2', '3', '4']);
    const rows = table.objects.map((item, index) => {
        const row = new VisibleRow<PrivateOrderWithTickets>();
        row.currentIndex = index;
        row.value = item;
        return row;
    });
    selection.toggleRow(rows[3], true);
    selection.toggleRow(rows[0], true);
    await selection.onClickRow(rows[3], new MouseEvent('click', { shiftKey: true }));
    await selection.onClickRow(rows[1], new MouseEvent('click', { shiftKey: true }));
    expect([...selection.buildSelectionObject().markedRows.keys()]).toEqual(['1', '2']);
});

it('blocks retrying a stale selection after a bulk action moves a row into a collapsed group', async () => {
    const { manager, table, grouping, selection, orders, order } = await useTicketTable(true, OrderStatus.Prepared);
    await orders.putAll([order(3, OrderStatus.Prepared), order(4, OrderStatus.Completed)]);
    table.setFilter({ status: { $in: [OrderStatus.Created, OrderStatus.Prepared] } });
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['2', '3']);
    await expect.poll(() => table.totalFilteredCount).toBe(3);
    selection.isAllSelected.value = true;
    const excluded = new VisibleRow<PrivateOrderWithTickets>();
    excluded.currentIndex = 0;
    excluded.value = table.objects[0];
    selection.toggleRow(excluded, false);
    const menu = (await selection.buildMenuSelection())!;
    const second = new WebshopManager(createScannerContext(manager.database.userId), manager.preview);
    onTestFinished(() => second.closeDatabase());
    await new OrdersStore({ database: second.database }).putAll([order(1, OrderStatus.Completed), order(3), order(4)]);
    const builder = new OrderActionBuilder({
        webshopManager: manager, organizationManager: new OrganizationManager({} as SessionContext), platform: Platform.create({}), present: vi.fn(),
    });
    const markAs = vi.spyOn(builder, 'markAs').mockResolvedValue();
    const change = builder.getStatusActions()[0];
    await change.handle(menu.selection);
    expect(markAs).not.toHaveBeenCalled();
    await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
    await expect.poll(() => table.totalFilteredCount).toBe(3);
    await change.handle(menu.selection);
    expect(markAs).not.toHaveBeenCalled();
    const reopened = (await selection.buildMenuSelection())!;
    await change.handle(reopened.selection);
    expect(markAs.mock.calls.map(([items]) => items.map(item => item.id))).toEqual([['3', '4']]);
});

it('keeps the ticket refresh callback off the live column array', async () => {
    const { manager, table, selection } = await useTicketTable();
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }]);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.length, 2);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    const selected = (await selection.buildMenuSelection())!.selection;
    expect(selected.cachedAllValues).toBe(table.objects);
    const platform = Platform.create({});
    platform.config.featureFlags.push('table-list-view');
    const builder = new OrderActionBuilder({
        webshopManager: manager, organizationManager: new OrganizationManager({} as SessionContext), platform, present: vi.fn(),
    });
    const exported = vi.spyOn(builder, 'exportToExcel').mockResolvedValue();
    await builder.getActions().find(action => action.icon === 'download')!.handle(selected);
    expect(exported.mock.calls[0][0]).not.toBe(table.objects);
    expect(exported.mock.calls[0][0].map(item => item.id)).toEqual(['1', '2']);
});

it.each([false, true])('blocks a cached ticket action after another tab deletes the hidden order (undo: %s)', async (undo) => {
    const { manager, table, grouping, selection, ticket } = await useTicketTable(true, OrderStatus.Prepared);
    if (undo) {
        const scanned = ticket.clone();
        scanned.scannedAt = new Date();
        await new WebshopTicketsStore({ database: manager.database }).putAll([scanned]);
    }
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    selection.isAllSelected.value = true;
    const excluded = new VisibleRow<PrivateOrderWithTickets>();
    excluded.currentIndex = 0;
    excluded.value = table.objects[0];
    selection.toggleRow(excluded, false);
    const detail = (await selection.buildMenuSelection())!.singleSelection!.markedRows.get('1')!;
    expect(detail.tickets[0].secret).toBe(ticket.secret);
    const platform = Platform.create({});
    platform.config.featureFlags.push('table-list-view');
    const builder = new OrderActionBuilder({
        webshopManager: manager, organizationManager: new OrganizationManager({} as SessionContext), platform, present: vi.fn(),
    });
    const current = builder.getOrderSelection(detail);
    const second = new WebshopManager(createScannerContext(manager.database.userId), manager.preview);
    onTestFinished(() => second.closeDatabase());
    await new OrdersStore({ database: second.database }).delete('1');
    expect((await manager.tickets.get(ticket.secret))?.orderId).toBe('1');
    const patches = vi.spyOn(manager.tickets, 'putPatches').mockResolvedValue();
    await expect(builder.getTicketStatusActions()[undo ? 1 : 0].handle(current)).rejects.toMatchObject({ code: 'ticket_selection_changed' });
    expect(patches).not.toHaveBeenCalled();
});

it.each([
    { toggleAgain: false, replace: false },
    { toggleAgain: true, replace: false },
    { toggleAgain: true, replace: true },
])('keeps reselected orders after a grouped export and a sync (toggle again: $toggleAgain, replace: $replace)', async ({ toggleAgain, replace }) => {
    const { manager, table, orders, order, grouping, selection, receiveOrders } = await useTicketTable(true, OrderStatus.Prepared);
    await orders.putAll([order(3, OrderStatus.Prepared)]);
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['2', '3']);
    await expect.poll(() => table.totalFilteredCount).toBe(3);
    selection.isAllSelected.value = true;
    const visible = table.objects.map((item, index) => {
        const row = new VisibleRow<PrivateOrderWithTickets>();
        row.currentIndex = index;
        row.value = item;
        selection.toggleRow(row, false);
        return row;
    });
    const detail = (await selection.buildMenuSelection())!;
    expect([...detail.singleSelection!.markedRows.keys()]).toEqual(['1']);
    selection.toggleRow(visible[1], true);
    const platform = Platform.create({});
    platform.config.featureFlags.push('table-list-view');
    const builder = new OrderActionBuilder({
        webshopManager: manager, organizationManager: new OrganizationManager({} as SessionContext), platform, present: vi.fn(),
    });
    const exported = vi.spyOn(builder, 'exportToExcel').mockResolvedValue();
    await builder.getActions().find(action => action.icon === 'download')!.handle((await selection.buildMenuSelection())!.selection);
    expect(exported.mock.calls[0][0].map(item => item.id)).toEqual(['1', '3']);
    if (toggleAgain) {
        await expect.poll(() => table.fetchingData).toBe(false);
        await selection.buildMenuSelection();
        selection.toggleRow(visible[1], false);
        selection.toggleRow(visible[1], true);
    }
    selection.toggleRow(visible[0], true);
    if (!toggleAgain) {
        table.setCollapsedFilter(null);
        await waitForRows(table, () => table.objects.length, 3);
    }
    if (replace) {
        await orders.delete('1');
    }
    await receiveOrders([order(replace ? 4 : 1)]);
    await waitForRows(table, () => table.objects.length, toggleAgain ? 2 : 3);
    await expect.poll(() => table.fetchingData).toBe(false);
    const menu = (await selection.buildMenuSelection())!;
    expect(selection.getExpectedSelectionLength()).toBe(3);
    const markAs = vi.spyOn(builder, 'markAs').mockResolvedValue();
    await builder.getStatusActions()[0].handle(menu.selection);
    expect(markAs.mock.calls[0][0].map(item => item.id).sort()).toEqual(replace ? ['2', '3', '4'] : ['1', '2', '3']);
});

it.each([false, true])('stops Excel when another tab loses access during column selection (explicit: %s)', async (explicit) => {
    const { preview, table, selection, setTicketFilter } = await useTicketTable();
    setTicketFilter('none', false);
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.length, 2);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    if (explicit) {
        selection.isAllSelected.value = true;
    }
    const selected = (await selection.buildMenuSelection())!.selection;
    const context = { ...createScannerContext(), user: UserWithMembers.create({ email: 'manager@example.com' }), organization: Organization.create({}) } as SessionContext;
    const manager = new WebshopManager(context, preview);
    manager.webshop = PrivateWebshop.create({ id: preview.id });
    const second = new WebshopManager(context, preview);
    const platform = Platform.create({});
    platform.config.featureFlags.push('webshop-orders-excel-export-ui', 'table-list-view');
    const present = vi.fn();
    const builder = new OrderActionBuilder({ webshopManager: manager, organizationManager: new OrganizationManager(context), platform, present });
    const rows = vi.spyOn(SheetJsWriterAdapter.prototype, 'addRow');
    const close = vi.spyOn(SheetJsWriterAdapter.prototype, 'close').mockResolvedValue();
    onTestFinished(() => {
        rows.mockRestore();
        close.mockRestore();
        second.closeDatabase();
        manager.closeDatabase();
    });
    await builder.getActions().find(action => action.icon === 'download')!.handle(selected);
    const root: ComponentWithProperties = present.mock.calls[0][0].components[0].properties.root;
    const dialog: ComponentWithProperties = await root.properties.promise();
    const workbook: SelectableWorkbook = dialog.properties.workbook;
    await second.rememberOrderDenial(second.syncSignal);
    await expect(dialog.properties.localExporter(workbook.getFilter())).rejects.toMatchObject({ code: 'permission_denied' });
    expect(rows).not.toHaveBeenCalled();
});

it('refreshes automatic column exports after a scan keeps the same matches', async () => {
    const { manager, table, selection, ticket } = await useTicketTable();
    table.setFilter({ ticketCount: { $gt: 0 } });
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }]);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['1', '2']);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    const menu = (await selection.buildMenuSelection())!;
    expect(menu.selection.markedRowsAreSelected).toBeNull();
    const second = new WebshopManager(createScannerContext(manager.database.userId), manager.preview);
    onTestFinished(() => second.closeDatabase());
    vi.spyOn(second.tickets, 'trySavePatches').mockResolvedValue();
    const scannedAt = new Date();
    await second.tickets.putPatches([TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt, scannedBy: 'Anne' })]);
    const platform = Platform.create({});
    platform.config.featureFlags.push('table-list-view');
    const builder = new OrderActionBuilder({
        webshopManager: manager, organizationManager: new OrganizationManager({} as SessionContext), platform, present: vi.fn(),
    });
    const exported = vi.spyOn(builder, 'exportToExcel').mockResolvedValue();
    await builder.getActions().find(item => item.icon === 'download')!.handle(menu.selection);
    expect(exported.mock.calls[0][0][0].tickets[0]).toMatchObject({ scannedAt, scannedBy: 'Anne' });
});

it.each(['before', 'during', 'unchanged', 'order in columns', 'order in collapsed group', 'status only', 'search only'])('exports the current automatic filter after a swap (%s)', async (timing) => {
    const { manager, table, selection, ticket, other, setTicketFilter, grouping, order } = await useTicketTable(true, OrderStatus.Prepared);
    manager.webshop = PrivateWebshop.create({ id: manager.preview.id });
    const collapsed = timing === 'order in collapsed group' || timing === 'status only';
    const orderOnly = timing.startsWith('order in') || timing.endsWith('only');
    if (orderOnly) {
        if (timing === 'search only') {
            const renamed = order(2, OrderStatus.Prepared);
            renamed.data.customer.firstName = 'Bob';
            await new OrdersStore({ database: manager.database }).putAll([renamed]);
            table.setSearchQuery('Anne');
        } else if (timing === 'status only') {
            table.setFilter({ status: { $eq: OrderStatus.Created } });
        } else {
            table.setFilter({ ticketScanStatus: { $in: ['none'] }, status: { $eq: OrderStatus.Created } });
        }
        table.setSort([{ key: 'number', order: SortItemDirection.ASC }], collapsed ? grouping : null);
        if (collapsed) {
            table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
        }
        table.delayFetchUntil = null;
    } else {
        other.scannedAt = new Date();
        await new WebshopTicketsStore({ database: manager.database }).putAll([other]);
        setTicketFilter('none', false);
    }
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), collapsed ? [] : [ticket.orderId]);
    await expect.poll(() => table.totalFilteredCount).toBe(1);
    await expect.poll(() => table.firstPageVersionCheck).toBeDefined();
    const selected = (await selection.buildMenuSelection())!.selection;
    expect(selected.markedRowsAreSelected).toBeNull();
    const second = new WebshopManager(createScannerContext(manager.database.userId), manager.preview);
    onTestFinished(() => second.closeDatabase());
    vi.spyOn(second.tickets, 'trySavePatches').mockResolvedValue();
    const swap = () => second.tickets.putPatches([
        TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt: new Date() }),
        TicketPrivate.patch({ id: other.id, secret: other.secret, scannedAt: null }),
    ]);
    const platform = Platform.create({});
    platform.config.featureFlags.push('webshop-orders-excel-export-ui', 'table-list-view');
    const present = vi.fn();
    const context = { organization: Organization.create({}) } as SessionContext;
    const builder = new OrderActionBuilder({ webshopManager: manager, organizationManager: new OrganizationManager(context), platform, present });
    const rows = vi.spyOn(SheetJsWriterAdapter.prototype, 'addRow');
    const close = vi.spyOn(SheetJsWriterAdapter.prototype, 'close').mockResolvedValue();
    onTestFinished(() => {
        rows.mockRestore();
        close.mockRestore();
    });
    if (timing === 'before') {
        await swap();
    }
    await builder.getActions().find(action => action.icon === 'download')!.handle(selected);
    expect(present).toHaveBeenCalledOnce();
    const root: ComponentWithProperties = present.mock.calls[0][0].components[0].properties.root;
    const dialog: ComponentWithProperties = await root.properties.promise();
    const workbook: SelectableWorkbook = dialog.properties.workbook;
    workbook.disableAll();
    const sheet = workbook.sheets.find(sheet => sheet.id === 'tickets')!;
    for (const column of sheet.columns) {
        column.enabled = column.id === 'secret';
    }
    if (timing === 'during') {
        await swap();
    } else if (timing === 'search only') {
        const renamed = order(1);
        renamed.data.customer.firstName = 'Bob';
        await new OrdersStore({ database: second.database }).putAll([renamed, order(2, OrderStatus.Prepared)]);
    } else if (orderOnly) {
        await new OrdersStore({ database: second.database }).putAll([order(1, OrderStatus.Prepared), order(2)]);
    }
    await dialog.properties.localExporter(workbook.getFilter());
    const expected = timing === 'unchanged' ? ticket : other;
    expect(rows.mock.calls.slice(2).map(([, values]) => values[0].value)).toEqual([expected.secret]);
    await waitForRows(table, () => table.objects.map(item => item.id), collapsed ? [] : [expected.orderId]);
    await expect.poll(() => table.totalFilteredCount).toBe(1);
});

it.each([false, true])('verifies explicit select-all before opening a ticket export (swap: %s)', async (swap) => {
    const { manager, table, orders, order, grouping, selection, ticket } = await useTicketTable(true, OrderStatus.Prepared);
    const replacement = TicketPrivate.create({ orderId: '3', secret: 'ticket-3', index: 1, total: 1, scannedAt: new Date() });
    await orders.putAll([order(3)]);
    await new WebshopTicketsStore({ database: manager.database }).putAll([replacement]);
    table.setFilter({ ticketScanStatus: { $in: ['none'] } });
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    selection.isAllSelected.value = true;
    const menu = (await selection.buildMenuSelection())!;
    menu.selection.isRowCollapsed = row => row.status === OrderStatus.Created;
    expect(menu.selection.markedRows.size).toBe(0);
    expect(menu.selection.markedRowsAreSelected).toBe(false);
    if (swap) {
        const second = new WebshopManager(createScannerContext(manager.database.userId), manager.preview);
        onTestFinished(() => second.closeDatabase());
        vi.spyOn(second.tickets, 'trySavePatches').mockResolvedValue();
        await second.tickets.putPatches([
            TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt: new Date() }),
            TicketPrivate.patch({ id: replacement.id, secret: replacement.secret, scannedAt: null }),
        ]);
    }
    const builder = new OrderActionBuilder({
        webshopManager: manager, organizationManager: new OrganizationManager({} as SessionContext), platform: Platform.create({}), present: vi.fn(),
    });
    const exported = vi.spyOn(builder, 'exportToExcel').mockResolvedValue();
    const markAs = vi.spyOn(builder, 'markAs').mockResolvedValue();
    await builder.getActions().find(action => action.icon === 'download')!.handle(menu.selection);
    expect(exported.mock.calls.map(([items]) => items.map(item => item.id))).toEqual(swap ? [] : [['1', '2']]);
    const next = (await selection.buildMenuSelection())!;
    await builder.getStatusActions()[0].handle(next.selection);
    expect(markAs.mock.calls.map(([items]) => items.map(item => item.id).sort())).toEqual([swap ? ['2', '3'] : ['1', '2']]);
});

it.each([
    { source: 'external', exclude: false, swap: true },
    { source: 'external', exclude: true, swap: true },
    { source: 'patch', exclude: false, swap: true },
    { source: 'download', exclude: false, swap: true },
    { source: 'patch', exclude: false, swap: false },
    { source: 'download', exclude: false, swap: false },
    { source: 'download', exclude: true, swap: false },
    { source: 'cancel', exclude: false, swap: true },
    { source: 'cancel', exclude: true, swap: false },
    { source: 'search', exclude: false, swap: false },
    { source: 'search', exclude: true, swap: false },
    { source: 'status', exclude: false, swap: true },
    { source: 'status', exclude: true, swap: true },
])('keeps the selected sheets and protects the next status action when a variant leaves the ticket filter ($source, exclude: $exclude, swap: $swap)', async ({ source, exclude, swap }) => {
    const { manager, table, orders, order, grouping, selection, ticket } = await useTicketTable(true, OrderStatus.Prepared);
    manager.webshop = PrivateWebshop.create({ id: manager.preview.id });
    const variant = order(1);
    const plain = order(4);
    const product = Product.create({ name: 'Menu', prices: [ProductPrice.create({ name: 'Groot' }), ProductPrice.create({ name: 'Klein' })] });
    variant.data.cart.items = [CartItem.create({ product, productPrice: product.prices[0] })];
    const drink = Product.create({ name: 'Water' });
    plain.data.cart.items = [CartItem.create({ product: drink, productPrice: drink.prices[0] })];
    await orders.putAll([variant, order(3, source === 'status' ? OrderStatus.Completed : OrderStatus.Created), plain]);
    const replacement = TicketPrivate.create({ orderId: '3', secret: 'ticket-3', index: 1, total: 1, scannedAt: new Date() });
    const remaining = TicketPrivate.create({ orderId: '4', secret: 'ticket-4', index: 1, total: 1 });
    await new WebshopTicketsStore({ database: manager.database }).putAll([replacement, remaining]);
    if (source === 'search') {
        table.setSearchQuery('Anne');
    }
    table.setFilter(source === 'status'
        ? { status: { $in: [OrderStatus.Created, OrderStatus.Prepared] } }
        : { ticketScanStatus: { $in: ['none'] } });
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
    await expect.poll(() => table.totalFilteredCount).toBe(3);
    selection.isAllSelected.value = true;
    if (exclude) {
        const excluded = new VisibleRow<PrivateOrderWithTickets>();
        excluded.currentIndex = 0;
        excluded.value = table.objects[0];
        selection.toggleRow(excluded, false);
    }
    const selected = (await selection.buildMenuSelection())!.selection;
    selected.isRowCollapsed = row => row.status === OrderStatus.Created;
    const platform = Platform.create({});
    platform.config.featureFlags.push('webshop-orders-excel-export-ui', 'table-list-view');
    const present = vi.fn();
    const context = { organization: Organization.create({}) } as SessionContext;
    const builder = new OrderActionBuilder({ webshopManager: manager, organizationManager: new OrganizationManager(context), platform, present });
    const rows = vi.spyOn(SheetJsWriterAdapter.prototype, 'addRow');
    const close = vi.spyOn(SheetJsWriterAdapter.prototype, 'close').mockResolvedValue();
    onTestFinished(() => {
        rows.mockRestore();
        close.mockRestore();
    });
    await builder.getActions().find(action => action.icon === 'download')!.handle(selected);
    const root: ComponentWithProperties = present.mock.calls[0][0].components[0].properties.root;
    const dialog: ComponentWithProperties = await root.properties.promise();
    const workbook: SelectableWorkbook = dialog.properties.workbook;
    workbook.disableAll();
    workbook.sheets.find(sheet => sheet.id === 'tickets')!.columns.find(column => column.id === 'secret')!.enabled = true;
    if (!exclude) {
        workbook.sheets.find(sheet => sheet.id === 'products')!.columns.find(column => column.id === 'product')!.enabled = true;
    }
    const changes = [ticket.clone()];
    changes[0].scannedAt = new Date();
    if (swap) {
        changes.push(replacement.clone());
        changes[1].scannedAt = null;
    }
    if (source === 'status' || source === 'search') {
        const second = new WebshopManager(createScannerContext(manager.database.userId), manager.preview);
        onTestFinished(() => second.closeDatabase());
        const updated = variant.clone();
        const store = new OrdersStore({ database: second.database });
        if (source === 'status') {
            updated.status = OrderStatus.Completed;
            await store.putAll([updated, order(3)]);
        } else {
            updated.data.customer.firstName = 'Bob';
            await store.putAll([updated]);
        }
    } else if (source === 'download' || source === 'cancel') {
        await new WebshopTicketsStore({ database: manager.database }).putAll(changes);
        await manager.tickets.eventBus.sendEvent('fetched', changes);
    } else {
        const writer = source === 'patch' ? manager : new WebshopManager(createScannerContext(manager.database.userId), manager.preview);
        if (writer !== manager) {
            onTestFinished(() => writer.closeDatabase());
            vi.spyOn(writer.tickets, 'trySavePatches').mockResolvedValue();
        }
        await writer.tickets.putPatches(changes.map(item => TicketPrivate.patch({ id: item.id, secret: item.secret, scannedAt: item.scannedAt })));
    }
    if (source !== 'cancel') {
        await dialog.properties.localExporter(workbook.getFilter());
        expect(close).toHaveBeenCalledOnce();
        const values = rows.mock.calls.map(([, cells]) => cells[0].value);
        expect(values.filter(value => String(value).startsWith('ticket-')).sort()).toEqual(exclude ? ['ticket-4'] : ['ticket-2', 'ticket-4']);
        if (!exclude) {
            expect(values).toContain('Water');
            expect(values).not.toContain('Menu');
        }
    }
    await expect.poll(() => table.totalFilteredCount).toBe(swap ? 3 : 2);
    await expect.poll(() => table.fetchingData).toBe(false);
    const next = (await selection.buildMenuSelection())!;
    const markAs = vi.spyOn(builder, 'markAs').mockResolvedValue();
    await builder.getStatusActions()[0].handle(next.selection);
    expect(markAs.mock.calls.map(([items]) => items.map(item => item.id).sort())).toEqual([[...(exclude ? [] : ['2']), ...(swap ? ['3'] : []), '4']]);
});

it.each([
    { swap: false, failed: false, delayed: false },
    { swap: true, failed: false, delayed: false },
    { swap: false, failed: true, delayed: false },
    { swap: true, failed: true, delayed: false },
    { swap: true, failed: false, delayed: true },
    { swap: true, failed: true, delayed: true },
])('validates exclusions after a ticket filter settles and then syncs (swap: $swap, failed count: $failed, delayed: $delayed)', async ({ swap, failed, delayed }) => {
    const { manager, table, orders, order, grouping, selection, ticket, fetcher } = await useTicketTable(true, OrderStatus.Prepared);
    const replacement = TicketPrivate.create({ orderId: '3', secret: 'ticket-3', index: 1, total: 1, scannedAt: new Date() });
    const tickets = new WebshopTicketsStore({ database: manager.database });
    if (delayed) {
        await orders.putAll([order(3, OrderStatus.Prepared)]);
        await tickets.putAll([replacement]);
        table.setFilter({ ticketScanStatus: { $in: ['none'] } });
    } else {
        await orders.putAll([order(3), order(4)]);
        await tickets.putAll([replacement, TicketPrivate.create({ orderId: '4', secret: 'ticket-4', index: 1, total: 1 })]);
    }
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
    await expect.poll(() => table.totalFilteredCount).toBe(delayed ? 2 : 4);
    selection.isAllSelected.value = true;
    const excluded = new VisibleRow<PrivateOrderWithTickets>();
    excluded.currentIndex = 0;
    excluded.value = table.objects[0];
    selection.toggleRow(excluded, false);
    if (!delayed) {
        table.setFilter({ ticketScanStatus: { $in: ['none'] } });
        await expect.poll(() => table.totalFilteredCount).toBe(3);
        await expect.poll(() => table.fetchingData).toBe(false);
        expect((await selection.buildMenuSelection())!.selection.markedRowsAreSelected).toBe(false);
    }
    expect(selection.getExpectedSelectionLength()).toBe(delayed ? 1 : 2);

    const version = table.firstPageVersionCheck;
    const fetchCount = fetcher.fetchCount.bind(fetcher);
    const gate = pause();
    const recounted = vi.fn();
    vi.spyOn(fetcher, 'fetchCount').mockImplementation(async (request, options) => {
        if (options?.signal && !options.onMatch && JSON.stringify(request.filter).includes('"id":{"$in":["2"]}')) {
            recounted();
            if (delayed) {
                await gate.pending;
            }
            if (failed) {
                throw new Error('Selection count unavailable');
            }
        }
        return await fetchCount(request, options);
    });
    const changes = [ticket.clone(), replacement.clone()];
    if (swap) {
        changes[0].scannedAt = new Date();
        changes[1].scannedAt = null;
        await tickets.putAll(changes);
    }
    await manager.tickets.eventBus.sendEvent('fetched', changes);
    await expect.poll(() => table.firstPageVersionCheck).not.toBe(version);
    await expect.poll(() => table.fetchingData).toBe(false);
    await expect.poll(() => table.totalFilteredCount).toBe(delayed ? 2 : 3);
    if (delayed) {
        expect(table.objects.map(item => item.id)).toEqual(['2', '3']);
    }
    const pending = selection.buildMenuSelection();
    gate.resume();
    const menu = (await pending)!;
    expect(recounted).toHaveBeenCalled();
    const builder = new OrderActionBuilder({
        webshopManager: manager, organizationManager: new OrganizationManager({} as SessionContext), platform: Platform.create({}), present: vi.fn(),
    });
    const markAs = vi.spyOn(builder, 'markAs').mockResolvedValue();
    await builder.getStatusActions()[0].handle(menu.selection);
    expect(markAs.mock.calls.map(([items]) => items.map(item => item.id).sort())).toEqual([[swap ? '3' : '1', ...(delayed ? [] : ['4'])]]);
});

it.each([false, true])('retains the fully loaded selection after excluding a row, collapsing and syncing (swap: %s)', async (swap) => {
    const { table, orders, order, grouping, selection, receiveOrders } = await useTicketTable(true, OrderStatus.Prepared);
    await orders.putAll([order(3, OrderStatus.Prepared)]);
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['1', '2', '3']);
    await expect.poll(() => table.totalFilteredCount).toBe(3);
    selection.isAllSelected.value = true;
    const excluded = new VisibleRow<PrivateOrderWithTickets>();
    excluded.currentIndex = 1;
    excluded.value = table.objects[1];
    selection.toggleRow(excluded, false);
    table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
    await waitForRows(table, () => table.objects.map(item => item.id), ['2', '3']);
    const version = table.firstPageVersionCheck;
    if (swap) {
        await orders.delete('1');
    }
    await receiveOrders([order(swap ? 4 : 1)]);
    await expect.poll(() => table.firstPageVersionCheck).not.toBe(version);
    await expect.poll(() => table.fetchingData).toBe(false);
    const menu = (await selection.buildMenuSelection())!;
    expect(selection.getExpectedSelectionLength()).toBe(2);
    const handler = vi.fn();
    await new InMemoryTableAction<PrivateOrderWithTickets>({ handler }).handle(menu.selection);
    expect(handler.mock.calls[0][0].map((item: PrivateOrderWithTickets) => item.id).sort()).toEqual(swap ? ['3', '4'] : ['1', '3']);
});

it.each([false, true])('checks all visible search matches after excluding a row and syncing (swap: %s)', async (swap) => {
    const { table, orders, order, grouping, selection, receiveOrders } = await useTicketTable(true, OrderStatus.Completed);
    const customer = (number: number, firstName: string) => {
        const item = order(number, number === 2 ? OrderStatus.Completed : OrderStatus.Created);
        item.data.customer.firstName = firstName;
        item.data.customer.lastName = 'Peeters';
        return item;
    };
    await orders.putAll([customer(1, 'Bob'), customer(2, 'Jane'), order(3)]);
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.length, 3);
    await expect.poll(() => table.totalFilteredCount).toBe(3);
    selection.isAllSelected.value = true;
    const excluded = new VisibleRow<PrivateOrderWithTickets>();
    excluded.currentIndex = table.objects.findIndex(item => item.id === '3');
    excluded.value = table.objects[excluded.currentIndex];
    selection.toggleRow(excluded, false);
    table.setSearchQuery('Peeters');
    await waitForRows(table, () => table.objects.map(item => item.id), ['1', '2']);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    expect((await selection.buildMenuSelection())!.selection.markedRowsAreSelected).toBe(false);
    const version = table.firstPageVersionCheck;
    if (swap) {
        await orders.delete('1');
    }
    await receiveOrders([swap ? customer(4, 'Piet') : customer(1, 'Bob')]);
    await expect.poll(() => table.firstPageVersionCheck).not.toBe(version);
    await waitForRows(table, () => table.objects.length, 2);
    await expect.poll(() => table.fetchingData).toBe(false);
    const menu = (await selection.buildMenuSelection())!;
    expect(selection.getExpectedSelectionLength()).toBe(2);
    expect(menu.selection.markedRowsAreSelected).toBe(false);
    expect(menu.selection.shownInverseSelection?.loadedIds.toSorted()).toEqual(['2', swap ? '4' : '1'].sort());
});

it.each([false, true])('exports the current product and price when another tab replaces a hidden ticket item (before detail export: %s)', async (before) => {
    const { manager, table, orders, order, grouping, selection, ticket } = await useTicketTable(true, OrderStatus.Prepared);
    manager.webshop = PrivateWebshop.create({ id: manager.preview.id });
    function ticketOrder(name: string, unitPrice: number) {
        const item = order(1);
        const product = Product.create({ name, type: ProductType.Ticket });
        item.data.cart.items = [CartItem.create({ product, productPrice: product.prices[0], unitPrice })];
        return item;
    }
    const original = ticketOrder('Matinee', 100_000);
    await orders.putAll([original]);
    ticket.itemId = original.data.cart.items[0].id;
    await new WebshopTicketsStore({ database: manager.database }).putAll([ticket]);
    table.setFilter({ status: { $eq: OrderStatus.Created } });
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await expect.poll(() => table.totalFilteredCount).toBe(1);
    await expect.poll(() => table.visibleCount).toBe(0);
    await expect.poll(() => table.firstPageVersionCheck).toBeDefined();
    selection.isAllSelected.value = true;
    const menu = (await selection.buildMenuSelection())!;
    const selected = before ? menu.singleSelection! : menu.selection;
    if (before) {
        selected.fetcher = {} as typeof selected.fetcher;
        selected.filter = new LimitedFilteredRequest({ filter: { id: original.id }, limit: 2 });
        selected.explicitGroupSelection = false;
    }
    selected.isRowCollapsed = row => row.status === OrderStatus.Created;
    const platform = Platform.create({});
    platform.config.featureFlags.push('webshop-orders-excel-export-ui', 'table-list-view');
    const present = vi.fn();
    const context = { organization: Organization.create({}) } as SessionContext;
    const builder = new OrderActionBuilder({ webshopManager: manager, organizationManager: new OrganizationManager(context), platform, present });
    const rows = vi.spyOn(SheetJsWriterAdapter.prototype, 'addRow');
    const close = vi.spyOn(SheetJsWriterAdapter.prototype, 'close').mockResolvedValue();
    onTestFinished(() => {
        rows.mockRestore();
        close.mockRestore();
    });
    async function replaceItem() {
        const second = new WebshopManager(createScannerContext(manager.database.userId), manager.preview);
        onTestFinished(() => second.closeDatabase());
        const replacement = ticketOrder('Avond', 250_000);
        await new OrdersStore({ database: second.database }).putAll([replacement]);
        const removed = ticket.clone();
        removed.deletedAt = new Date();
        await new WebshopTicketsStore({ database: second.database }).putAll([
            removed,
            TicketPrivate.create({ orderId: '1', itemId: replacement.data.cart.items[0].id, secret: 'new-ticket', index: 1, total: 1 }),
        ]);
    }
    if (before) {
        await replaceItem();
    }
    await builder.getActions().find(action => action.icon === 'download')!.handle(selected);
    const root: ComponentWithProperties = present.mock.calls[0][0].components[0].properties.root;
    const dialog: ComponentWithProperties = await root.properties.promise();
    const workbook: SelectableWorkbook = dialog.properties.workbook;
    workbook.disableAll();
    for (const column of workbook.sheets.find(sheet => sheet.id === 'tickets')!.columns) {
        column.enabled = column.id === 'product' || column.id === 'price';
    }
    if (!before) {
        await replaceItem();
    }
    await dialog.properties.localExporter(workbook.getFilter());
    expect(close).toHaveBeenCalledOnce();
    expect(rows.mock.calls.slice(2).map(([, cells]) => cells.map(cell => cell.value))).toEqual([['Avond', 25]]);
});

it.each([false, true])('verifies a single hidden selection after opening its details and syncing orders (swap: %s)', async (swap) => {
    const { manager, table, orders, order, grouping, selection, receiveOrders } = await useTicketTable(true, OrderStatus.Prepared);
    await orders.putAll([order(3, OrderStatus.Prepared)]);
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['2', '3']);
    await expect.poll(() => table.totalFilteredCount).toBe(3);
    selection.isAllSelected.value = true;
    for (const [index, item] of table.objects.entries()) {
        const excluded = new VisibleRow<PrivateOrderWithTickets>();
        excluded.currentIndex = index;
        excluded.value = item;
        selection.toggleRow(excluded, false);
    }
    const opened = (await selection.buildMenuSelection())!;
    expect([...opened.singleSelection!.markedRows.keys()]).toEqual(['1']);
    const original = table.firstPageVersionCheck;
    await receiveOrders(swap ? [order(1, OrderStatus.Deleted), order(4)] : [order(1)]);
    await expect.poll(() => table.firstPageVersionCheck).not.toBe(original);
    await expect.poll(() => table.fetchingData).toBe(false);
    await expect.poll(() => table.totalFilteredCount).toBe(3);
    const next = (await selection.buildMenuSelection())!;
    expect([...next.singleSelection!.markedRows.keys()]).toEqual([swap ? '4' : '1']);
    if (swap) {
        return;
    }
    const included = new VisibleRow<PrivateOrderWithTickets>();
    included.currentIndex = 0;
    included.value = table.objects[0];
    const pending = selection.buildMenuSelection();
    selection.toggleRow(included, true);
    expect(await pending).toBeUndefined();
    const builder = new OrderActionBuilder({
        webshopManager: manager, organizationManager: new OrganizationManager({} as SessionContext), platform: Platform.create({}), present: vi.fn(),
    });
    const exported = vi.spyOn(builder, 'exportToExcel').mockResolvedValue();
    const menu = (await selection.buildMenuSelection())!;
    await builder.getActions().find(action => action.icon === 'download')!.handle(menu.selection);
    expect(exported.mock.calls.map(([items]) => items.map(item => item.id).sort())).toEqual([['1', '2']]);
});

it('omits canceled tickets from Excel without excluding them from the next status action', async () => {
    const { manager, table, orders, order, grouping, selection, ticket } = await useTicketTable(true, OrderStatus.Prepared);
    manager.webshop = PrivateWebshop.create({ id: manager.preview.id });
    await orders.putAll([order(3, OrderStatus.Canceled)]);
    await new WebshopTicketsStore({ database: manager.database }).putAll([
        TicketPrivate.create({ orderId: '3', secret: 'ticket-3', index: 1, total: 1 }),
    ]);
    table.setFilter({ ticketScanStatus: { $in: ['none'] } });
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Canceled } } });
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id).sort(), ['1', '2']);
    await expect.poll(() => table.totalFilteredCount).toBe(3);
    selection.isAllSelected.value = true;
    const selected = (await selection.buildMenuSelection())!.selection;
    selected.isRowCollapsed = row => row.status === OrderStatus.Canceled;
    const platform = Platform.create({});
    platform.config.featureFlags.push('webshop-orders-excel-export-ui', 'table-list-view');
    const present = vi.fn();
    const context = { organization: Organization.create({}) } as SessionContext;
    const builder = new OrderActionBuilder({ webshopManager: manager, organizationManager: new OrganizationManager(context), platform, present });
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
    const rows = vi.spyOn(SheetJsWriterAdapter.prototype, 'addRow');
    const close = vi.spyOn(SheetJsWriterAdapter.prototype, 'close').mockResolvedValue();
    onTestFinished(() => {
        confirm.mockRestore();
        rows.mockRestore();
        close.mockRestore();
    });
    await builder.getActions().find(action => action.icon === 'download')!.handle(selected);
    expect(confirm).toHaveBeenCalledOnce();
    const root: ComponentWithProperties = present.mock.calls[0][0].components[0].properties.root;
    const dialog: ComponentWithProperties = await root.properties.promise();
    const workbook: SelectableWorkbook = dialog.properties.workbook;
    workbook.disableAll();
    workbook.sheets.find(sheet => sheet.id === 'tickets')!.columns.find(column => column.id === 'secret')!.enabled = true;
    const second = new WebshopManager(createScannerContext(manager.database.userId), manager.preview);
    onTestFinished(() => second.closeDatabase());
    vi.spyOn(second.tickets, 'trySavePatches').mockResolvedValue();
    await second.tickets.putPatch(TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt: new Date() }));
    await dialog.properties.localExporter(workbook.getFilter());
    expect(close).toHaveBeenCalledOnce();
    expect(rows.mock.calls.slice(2).map(([, cells]) => cells[0].value)).toEqual(['ticket-2']);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    await expect.poll(() => table.fetchingData).toBe(false);
    const next = (await selection.buildMenuSelection())!;
    const markAs = vi.spyOn(builder, 'markAs').mockResolvedValue();
    await builder.getStatusActions()[0].handle(next.selection);
    expect(markAs.mock.calls.map(([items]) => items.map(item => item.id).sort())).toEqual([['2', '3']]);
});

it('keeps the column page when retained exclusions are fetched in a different order', async () => {
    const { table, orders, order, grouping, selection } = await useTicketTable();
    await orders.putAll([order(3)]);
    const sort = [{ key: 'number', order: SortItemDirection.DESC }];
    table.setSort(sort, grouping);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['3', '2', '1']);
    await expect.poll(() => table.totalFilteredCount).toBe(3);
    selection.isAllSelected.value = true;
    const excluded = new VisibleRow<PrivateOrderWithTickets>();
    excluded.currentIndex = 1;
    excluded.value = table.objects[1];
    selection.toggleRow(excluded, false);
    table.setSort(sort);
    await waitForRows(table, () => table.objects.map(item => item.id), ['3', '2', '1']);
    const menu = (await selection.buildMenuSelection())!;
    const reset = vi.spyOn(table, 'reset');
    const handler = vi.fn();
    await new InMemoryTableAction<PrivateOrderWithTickets>({ handler, allowAutoSelectAll: false }).handle(menu.selection);
    expect(handler).toHaveBeenCalledOnce();
    expect(handler.mock.calls[0][0].map((item: PrivateOrderWithTickets) => item.id).sort()).toEqual(['1', '3']);
    expect(reset).not.toHaveBeenCalled();
});

it('allows a status change after another tab scanned an excluded order without a ticket filter', async () => {
    const { manager, table, grouping, selection, other } = await useTicketTable(true, OrderStatus.Prepared);
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    selection.isAllSelected.value = true;
    const row = new VisibleRow<PrivateOrderWithTickets>();
    row.currentIndex = 0;
    row.value = table.objects[0];
    selection.toggleRow(row, false);
    const menu = await selection.buildMenuSelection();
    expect([...menu!.selection.markedRows.keys()]).toEqual(['2']);
    const second = new WebshopManager(createScannerContext(manager.database.userId), manager.preview);
    onTestFinished(() => second.closeDatabase());
    vi.spyOn(second.tickets, 'trySavePatches').mockResolvedValue();
    await second.tickets.putPatch(TicketPrivate.patch({ id: other.id, secret: other.secret, scannedAt: new Date() }));
    const builder = new OrderActionBuilder({
        webshopManager: manager, organizationManager: new OrganizationManager({} as SessionContext), platform: Platform.create({}), present: vi.fn(),
    });
    const markAs = vi.spyOn(builder, 'markAs').mockResolvedValue();
    await builder.getStatusActions()[0].handle(menu!.selection);
    expect(markAs.mock.calls.map(([orders]) => orders.map(order => order.id))).toEqual([['1']]);
});

it.each([
    { key: 'checkoutMethod', emptyFirst: true },
    { key: 'checkoutMethod', emptyFirst: false },
    { key: 'timeSlotTime', emptyFirst: true },
    { key: 'timeSlotTime', emptyFirst: false },
])('skips hidden records in a cold exact search by $key (empty first: $emptyFirst)', async ({ key, emptyFirst }) => {
    const { fetcher, orders, order } = await useTicketOrders();
    const hidden = order(3);
    const slot = WebshopTimeSlot.create({ date: new Date(), startTime: 480 });
    const method = WebshopTakeoutMethod.create({ address: Address.create({}) });
    hidden.data.timeSlot = slot;
    hidden.data.checkoutMethod = method;
    await orders.putAll([hidden]);

    const empty = { $not: { [key]: { $eq: null } } };
    const specific = { $not: { [key]: { $eq: key === 'timeSlotTime' ? slot.timeIndex : method.type } } };
    const filter = { $and: emptyFirst ? [empty, specific] : [specific, empty] };
    const sort = fetcher.extendSort!([{ key, order: SortItemDirection.ASC }, { key: 'number', order: SortItemDirection.ASC }]);
    const reads = vi.spyOn(IDBObjectStore.prototype, 'get');
    onTestFinished(() => reads.mockRestore());
    const page = await fetcher.fetch(new LimitedFilteredRequest({ filter, search: '3', sort, limit: 3 }));
    expect(page.results).toEqual([]);
    expect(await fetcher.fetchCount(new CountFilteredRequest({ filter: empty.$not, search: '3' }))).toBe(0);
    expect(reads.mock.contexts.filter(store => (store as IDBObjectStore).name === OrdersStore.storeName)).toHaveLength(0);
});

it('bounds exact empty group searches across 10,000 orders', { timeout: 30_000 }, async () => {
    const { fetcher, orders, order } = await useTicketOrders();
    const extra = Array.from({ length: 9_998 }, (_, i) => order(i + 3));
    const slot = WebshopTimeSlot.create({ date: new Date(), startTime: 480 });
    const method = WebshopTakeoutMethod.create({ address: Address.create({}) });
    for (const item of extra.slice(0, -1)) {
        item.data.timeSlot = slot;
        item.data.checkoutMethod = method;
    }
    await orders.putAll(extra);
    let visited = 0;
    const open = IDBIndex.prototype.openKeyCursor;
    const cursors = vi.spyOn(IDBIndex.prototype, 'openKeyCursor').mockImplementation(function (this: IDBIndex, ...args) {
        const request = open.apply(this, args);
        request.addEventListener('success', () => {
            if (request.result) {
                visited++;
            }
        });
        return request;
    });
    const keys = vi.spyOn(IDBIndex.prototype, 'getAllKeys');
    const first = vi.spyOn(IDBIndex.prototype, 'getKey');
    onTestFinished(() => {
        cursors.mockRestore();
        keys.mockRestore();
        first.mockRestore();
    });
    for (const key of ['checkoutMethod', 'timeSlotTime']) {
        const group = { [key]: { $eq: null } };
        const filter = { $not: group };
        const search = '10000';
        const sort = fetcher.extendSort!([{ key, order: SortItemDirection.ASC }, { key: 'number', order: SortItemDirection.ASC }]);
        expect((await fetcher.fetch(new LimitedFilteredRequest({ filter, search, sort, limit: 3 }))).results).toEqual([]);
        expect(await fetcher.fetchCount(new CountFilteredRequest({ filter: group, search }))).toBe(1);
    }
    const fetched = keys.mock.results.reduce((count, call) => count + (call.type === 'return' ? call.value.result.length : 0), 0);
    expect(visited + fetched + first.mock.calls.length).toBeLessThanOrEqual(20);
});

it.each(['mixed batch', 'mixed batch with newer scan', 'external columns', 'external detail', 'external detail before', 'external 10,000', 'external 10,000 unscanned', 'local', 'external', 'retry', 'external retry', 'external visible', 'local then external', 'external then local', 'external then local filtered'])('updates the ticket sheet after scanning visible and hidden orders during column selection (%s)', { timeout: 60_000 }, async (mode) => {
    const filteredLarge = mode === 'external 10,000 unscanned';
    const { manager, table, grouping, selection, ticket, other, orders, order, request } = await useTicketTable(true, filteredLarge ? OrderStatus.Created : OrderStatus.Prepared);
    const large = filteredLarge || mode === 'external 10,000';
    if (large) {
        table.maxLimit = 500;
        const extra = Array.from({ length: 9_998 }, (_, i) => order(i + 3));
        await orders.putAll(extra);
        await new WebshopTicketsStore({ database: manager.database }).putAll(extra.map(item => TicketPrivate.create({
            orderId: item.id, secret: 'ticket-' + item.id, index: 1, total: 1,
        })));
    }
    manager.webshop = PrivateWebshop.create({ id: manager.preview.id });
    const retry = mode.includes('retry');
    const visibleOnly = mode === 'external visible';
    const separate = mode.includes(' then ');
    const partial = mode.endsWith('filtered');
    if (partial) {
        await new WebshopTicketsStore({ database: manager.database }).putAll([TicketPrivate.create({
            orderId: ticket.orderId, secret: 'unscanned', index: 2, total: 2,
        })]);
    }
    if (separate) {
        table.setFilter({ ticketScanStatus: { $in: ['none', 'all'] } });
    }
    if (retry || visibleOnly || filteredLarge) {
        table.setFilter({ ticketScanStatus: { $in: ['none'] } });
    }
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), filteredLarge ? [] : ['2']);
    if (filteredLarge) {
        await expect.poll(() => table.totalFilteredCount, { timeout: 15_000 }).toBe(10_000);
        await expect.poll(() => table.firstPageVersionCheck).toBeDefined();
        await expect.poll(() => table.visibleCount).toBe(0);
    } else {
        await expect.poll(() => table.totalFilteredCount).toBe(large ? 10_000 : 2);
    }
    selection.isAllSelected.value = true;
    const columns = mode === 'external columns';
    const detail = mode.startsWith('external detail');
    const before = mode === 'external detail before';
    if (columns) {
        const row = new VisibleRow<PrivateOrderWithTickets>();
        row.currentIndex = 0;
        row.value = table.objects[0];
        selection.toggleRow(row, false);
        table.setCollapsedFilter(null);
        table.setSort([{ key: 'number', order: SortItemDirection.ASC }]);
        await waitForRows(table, () => table.objects.map(item => item.id), ['1', '2']);
    }
    const platform = Platform.create({});
    platform.config.featureFlags.push('webshop-orders-excel-export-ui', 'table-list-view');
    const present = vi.fn();
    const context = { organization: Organization.create({}) } as SessionContext;
    const builder = new OrderActionBuilder({ webshopManager: manager, organizationManager: new OrganizationManager(context), platform, present });
    const rows = vi.spyOn(SheetJsWriterAdapter.prototype, 'addRow');
    const close = vi.spyOn(SheetJsWriterAdapter.prototype, 'close').mockResolvedValue();
    onTestFinished(() => {
        rows.mockRestore();
        close.mockRestore();
    });
    const selected = retry
        ? selection.buildSelectionObject((await manager.getAllOrdersWithPatchedTickets()).filter(order => order.id === ticket.orderId), true)
        : (await selection.buildMenuSelection())!.selection;
    selected.isRowCollapsed = row => !columns && row.status === OrderStatus.Created;
    const generation = table.groupCountGeneration;
    if (detail) {
        const [hidden] = await manager.getAllOrdersWithPatchedTickets();
        selected.fetcher = {} as typeof selected.fetcher;
        selected.filter = new LimitedFilteredRequest({ filter: { id: hidden.id }, limit: 2 });
        selected.markedRows = new Map([[hidden.id, hidden]]);
        selected.markedRowsAreSelected = true;
        selected.explicitGroupSelection = false;
    }
    const scannedAt = new Date();
    const owner = mode.includes('external') ? new WebshopManager(createScannerContext(manager.database.userId), manager.preview) : manager;
    if (owner !== manager) {
        vi.spyOn(owner.tickets, 'trySavePatches').mockResolvedValue();
        onTestFinished(() => owner.closeDatabase());
    }
    const patches = (visibleOnly || filteredLarge ? [other] : [ticket, other]).map(item => TicketPrivate.patch({
        id: item.id, secret: item.secret, scannedAt, scannedBy: 'Scanner ' + item.orderId,
    }));
    if (before) {
        await owner.tickets.putPatch(patches[0]);
    } else if (mode.startsWith('mixed batch')) {
        await manager.tickets.putPatches(patches);
        if (mode === 'mixed batch with newer scan') {
            await manager.tickets.putPatch(TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt, scannedBy: 'Scanner 3' }));
        }
    }
    await builder.getActions().find(action => action.icon === 'download')!.handle(selected);
    const root: ComponentWithProperties = present.mock.calls[0][0].components[0].properties.root;
    const dialog: ComponentWithProperties = await root.properties.promise();
    const workbook: SelectableWorkbook = dialog.properties.workbook;
    workbook.disableAll();
    const sheet = workbook.sheets.find(sheet => sheet.id === 'tickets')!;
    for (const column of sheet.columns) {
        column.enabled = filteredLarge
            ? column.id === 'secret'
            : column.id === 'scannedAt' || column.id === 'scannedBy';
    }
    if (mode === 'mixed batch with newer scan') {
        const db = await manager.database.get();
        await new WebshopTicketsStore({ database: manager.database }).confirmPartialBatch({ db, patches }, 0, new Set([ticket.id]));
        const pending = await new WebshopTicketPatchesStore({ database: manager.database }).get(ticket.secret);
        expect(pending?.scannedBy).toBe('Scanner 3');
    } else if (mode === 'mixed batch') {
        const missing = new SimpleErrors(new SimpleError({ code: 'ticket_not_found', field: ticket.id, message: 'Missing ticket' }));
        request.mockRejectedValueOnce(missing);
        vi.mocked(manager.tickets.trySavePatches).mockRestore();
        await expect(manager.tickets.trySavePatches()).rejects.toBe(missing);
    } else if (separate) {
        const writers = mode === 'local then external' ? [manager, owner] : [owner, manager];
        await writers[0].tickets.putPatch(patches[0]);
        await writers[1].tickets.putPatch(patches[1]);
    } else if (!before) {
        await owner.tickets.putPatches(patches);
    }
    if (retry) {
        for (let attempt = 0; attempt < 2; attempt++) {
            await expect(dialog.properties.localExporter(workbook.getFilter())).rejects.toMatchObject({ code: 'ticket_selection_changed' });
        }
        expect(close).not.toHaveBeenCalled();
        return;
    }
    if (large) {
        expect(table.groupCountGeneration).toBe(generation);
        const reads = [
            vi.spyOn(IDBIndex.prototype, 'openCursor'), vi.spyOn(IDBIndex.prototype, 'getAll'),
            vi.spyOn(IDBObjectStore.prototype, 'get'), vi.spyOn(IDBObjectStore.prototype, 'getAll'),
            vi.spyOn(IDBObjectStore.prototype, 'openCursor'),
        ];
        onTestFinished(() => reads.forEach(read => read.mockRestore()));
        const decode = vi.spyOn(IndexBoxDecoder.prototype, 'decode');
        onTestFinished(() => decode.mockRestore());
        await dialog.properties.localExporter(workbook.getFilter());
        if (filteredLarge) {
            const secrets = rows.mock.calls.slice(2).map(([, values]) => values[0].value);
            expect(secrets).toHaveLength(9_999);
            expect(secrets).not.toContain(other.secret);
            await expect.poll(() => table.totalFilteredCount, { timeout: 15_000 }).toBe(9_999);
            expect(decode.mock.calls.length).toBe(0);
            const ticketReads = reads.flatMap(read => read.mock.contexts.map(context => (context as IDBIndex | IDBObjectStore).name))
                .filter(name => name === 'orderId' || name === WebshopTicketsStore.storeName || name === WebshopTicketPatchesStore.storeName);
            expect(ticketReads.length).toBeLessThanOrEqual(6);
            return;
        }
        expect(rows.mock.calls).toHaveLength(10_002);
        expect(rows.mock.calls.slice(2).filter(([, values]) => values[0].value).map(([, values]) => values[1].value).sort()).toEqual(['Scanner 1', 'Scanner 2']);
        const stores = reads.flatMap(read => read.mock.contexts.map(context => (context as IDBIndex | IDBObjectStore).name));
        expect(stores.length, stores.slice(0, 20).join(', ')).toBeLessThanOrEqual(10);
        return;
    }
    await dialog.properties.localExporter(workbook.getFilter());
    expect(close).toHaveBeenCalledOnce();
    if (mode.startsWith('mixed batch')) {
        expect(rows.mock.calls.slice(2).map(([, values]) => values.map(cell => cell.value))).toEqual([[scannedAt, 'Scanner 2']]);
        return;
    }
    if (columns || detail) {
        expect.soft(rows.mock.calls.slice(2).map(([, values]) => values.map(cell => cell.value))).toEqual([[scannedAt, 'Scanner 1']]);
        if (before) {
            await builder.getTicketStatusActions()[0].handle(selected);
            const stored = await manager.tickets.get(ticket.secret);
            expect(stored?.scannedBy).toBe('Scanner 1');
            expect(stored?.scannedAt).toEqual(scannedAt);
        }
        return;
    }
    if (partial) {
        expect(rows.mock.calls.slice(2).map(([, values]) => values.map(cell => cell.value))).toEqual([[scannedAt, 'Scanner 2']]);
        await expect.poll(() => table.totalFilteredCount).toBe(1);
        await waitForRows(table, () => table.objects.map(item => item.id), [other.orderId]);
        await expect.poll(() => selection.getExpectedSelectionLength()).toBe(1);
        return;
    }
    if (visibleOnly) {
        expect(rows.mock.calls.slice(2).map(([, values]) => values.map(cell => cell.value))).toEqual([['', '']]);
        await expect.poll(() => table.totalFilteredCount).toBe(1);
        await waitForRows(table, () => table.objects.map(item => item.id), []);
        await expect.poll(() => selection.getExpectedSelectionLength()).toBe(1);
        const menu = await selection.buildMenuSelection();
        expect([...menu!.singleSelection!.markedRows.keys()]).toEqual([ticket.orderId]);
        return;
    }
    expect(rows.mock.calls.slice(-2).map(([, values]) => values.map(cell => cell.value))).toEqual([
        [scannedAt, 'Scanner 1'], [scannedAt, 'Scanner 2'],
    ]);
});

it('refreshes an offline hidden menu after another tab removes its only match', async () => {
    const { manager, table, fetcher, selection, ticket, other, setTicketFilter, sync } = await useTicketTable();
    const scanned = other.clone();
    scanned.scannedAt = new Date();
    await new WebshopTicketsStore({ database: manager.database }).putAll([scanned]);
    setTicketFilter('none');
    table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
    table.setVisible(0, 9);
    await expect.poll(() => table.totalFilteredCount).toBe(1);
    await expect.poll(() => table.firstPageVersionCheck).toBeDefined();
    selection.isAllSelected.value = true;
    const second = new WebshopManager(createScannerContext(manager.database.userId), manager.preview);
    try {
        const first = ticket.clone();
        first.scannedAt = new Date();
        await new WebshopTicketsStore({ database: second.database }).putAll([first]);
    } finally {
        second.database.close();
    }
    fetcher.isOffline = true;
    sync.mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
    const reset = vi.spyOn(table, 'reset');
    const opened = (await selection.buildMenuSelection())!;
    expect(opened.selection.markedRowsAreSelected).toBe(true);
    expect(opened.selection.markedRows.size).toBe(0);
    expect(reset).toHaveBeenCalledOnce();
    await expect.poll(() => table.totalFilteredCount).toBe(0);
    const menu = await selection.buildMenuSelection();
    expect(menu?.selection.markedRowsAreSelected).toBe(true);
    expect(menu?.selection.markedRows.size).toBe(0);
    expect(reset).toHaveBeenCalledOnce();
});

it('refreshes a large export with the pending scans', async () => {
    const { manager, ticket, other, orders, order } = await useTicketOrders();
    await orders.putAll(Array.from({ length: 99 }, (_, i) => order(i + 3)));
    const selected = await manager.getAllOrdersWithPatchedTickets();
    expect(selected).toHaveLength(101);
    const scannedAt = new Date();
    await manager.tickets.putPatch(TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt, scannedBy: 'Anne' }));

    await manager.tickets.refreshOrders(selected, await manager.database.get(), manager.syncSignal);
    expect(selected.find(item => item.id === ticket.orderId)?.tickets[0]).toMatchObject({ scannedAt, scannedBy: 'Anne' });
    expect(selected.find(item => item.id === other.orderId)?.tickets[0].scannedAt).toBeNull();
});

it('refreshes a sparse selection of 101 orders without reading the whole ticket store', async () => {
    const { manager, ticket, orders, order } = await useTicketOrders();
    const extra = Array.from({ length: 998 }, (_, i) => order(i + 3));
    await orders.putAll(extra);
    await new WebshopTicketsStore({ database: manager.database }).putAll(extra.map(item => TicketPrivate.create({
        orderId: item.id, secret: 'ticket-' + item.id, index: 1, total: 1,
    })));
    const selected = (await manager.getAllOrdersWithPatchedTickets()).filter(item => item.number! <= 101);
    expect(selected).toHaveLength(101);
    const second = new WebshopManager(createScannerContext(manager.database.userId), manager.preview);
    onTestFinished(() => second.closeDatabase());
    vi.spyOn(second.tickets, 'trySavePatches').mockResolvedValue();
    const scannedAt = new Date();
    await second.tickets.putPatch(TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt, scannedBy: 'Anne' }));
    const reads = vi.spyOn(IDBObjectStore.prototype, 'getAll');
    onTestFinished(() => reads.mockRestore());
    await manager.tickets.refreshOrders(selected, await manager.database.get(), manager.syncSignal);
    expect(selected.find(item => item.id === ticket.orderId)?.tickets[0]).toMatchObject({ scannedAt, scannedBy: 'Anne' });
    expect(reads).not.toHaveBeenCalled();
});

it('reads local scans together when refreshing a grouped export', async () => {
    const { manager, grouping, table, selection, ticket, other, orders, order } = await useTicketTable();
    let checks = 0;
    const extra = Array.from({ length: 28 }, (_, i) => order(i + 3));
    await orders.putAll(extra);
    const tickets = [ticket, other, ...extra.map(item => TicketPrivate.create({ orderId: item.id, secret: 'ticket-' + item.id, index: 1, total: 1 }))];
    await new WebshopTicketsStore({ database: manager.database }).putAll(tickets.slice(2));
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await expect.poll(() => table.totalFilteredCount).toBe(tickets.length);
    await expect.poll(() => table.firstPageVersionCheck).toBeDefined();
    selection.isAllSelected.value = true;
    const builder = new OrderActionBuilder({
        webshopManager: manager, organizationManager: new OrganizationManager({} as SessionContext), platform: Platform.create({}), present: vi.fn(),
    });
    const read = vi.spyOn(manager.tickets, 'getForOrder');
    const action = builder.getTicketStatusActions()[1];
    if (!(action instanceof InMemoryTableAction)) {
        throw new Error('Expected an in-memory ticket action');
    }
    const selected = (await selection.buildMenuSelection())!.selection;
    const scannedAt = new Date();
    const result = await action.getSelection(selected, {
        onResultsReceived: async (page) => {
            if (page[page.length - 1].id !== '30') {
                return;
            }
            for (const item of tickets) {
                await manager.tickets.putPatch(TicketPrivate.patch({ id: item.id, secret: item.secret, scannedAt }));
            }
            for (const order of page) {
                const secret = order.tickets[0].secret;
                Object.defineProperty(order.tickets[0], 'secret', {
                    configurable: true,
                    get() {
                        checks++;
                        return secret;
                    },
                });
            }
            read.mockClear();
        },
    });
    expect(result.items.map(item => item.tickets[0].scannedAt)).toEqual(tickets.map(() => scannedAt));
    expect(checks).toBeLessThanOrEqual(3 * tickets.length);
    expect(read).toHaveBeenCalledTimes(tickets.length);
    const transactions = new Set(read.mock.calls.map(([, , transaction]) => transaction));
    expect(transactions.has(undefined)).toBe(false);
    expect(transactions.size).toBe(1);
});

it('does not reopen the database for a group without a ticket filter after closing during a version read', async () => {
    const { manager, table, grouping, fetcher } = await useTicketOrders();
    const get = manager.settings.get.bind(manager.settings);
    const started = pause();
    const pending = pause();
    vi.spyOn(manager.settings, 'get').mockImplementation(async (key, connection) => {
        const value = await get(key, connection);
        if (String(key) === String(WebshopSettingsKeys.TicketsChangeToken)) {
            started.resume();
            await pending.pending;
        }
        return value;
    });
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    const sort = fetcher.extendSort!(table.sort);
    const result = fetcher.fetch(new LimitedFilteredRequest({ sort, limit: 1 }), { signal: table.loadSignal });
    await started.pending;
    table.destroy();
    manager.closeDatabase();
    const open = vi.spyOn(window.indexedDB, 'open');
    onTestFinished(() => open.mockRestore());
    pending.resume();
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    expect(open).not.toHaveBeenCalled();
});

it.each([false, true].flatMap(swap => [{ grouped: true, swap }, { grouped: false, swap }]))('only cancels the orders of the menu while the first page is loading (grouped: $grouped, swap: $swap)', async ({ grouped, swap }) => {
    const { table, manager, fetcher, selection, setTicketFilter, ticket, order, orders } = await useTicketTable(true, OrderStatus.Prepared);
    const tickets = new WebshopTicketsStore({ database: manager.database });
    const extra = TicketPrivate.create({ orderId: '3', secret: 'ticket-3', index: 1, total: 1, scannedAt: new Date() });
    await orders.putAll([order(3)]);
    await tickets.putAll([extra]);
    setTicketFilter('none', grouped);
    if (grouped) {
        table.setCollapsedFilter({ $not: { status: { $in: [OrderStatus.Prepared, OrderStatus.Created] } } });
    }
    const delayed = pause();
    const pageReady = pause();
    const fetch = fetcher.fetch.bind(fetcher);
    vi.spyOn(fetcher, 'fetch').mockImplementationOnce(async (...args) => {
        const page = await fetch(...args);
        pageReady.resume();
        await delayed.pending;
        return page;
    });
    table.setVisible(0, 9);
    try {
        await pageReady.pending;
        await expect.poll(() => table.totalFilteredCount).toBe(2);
        await expect.poll(() => table.visibleCount).toBe(grouped ? 0 : 2);
        expect(table.firstPageVersionCheck).toBeUndefined();
        selection.isAllSelected.value = true;
        const menu = (await selection.buildMenuSelection())!;
        expect(menu.selection.markedRowsAreSelected).toBe(false);
        if (swap) {
            const first = ticket.clone();
            first.scannedAt = new Date();
            extra.scannedAt = null;
            await tickets.putAll([first, extra]);
        }
        const cancel = new InMemoryTableAction<PrivateOrderWithTickets>({ allowAutoSelectAll: false, destructive: true, requireUnchangedSelection: true, handler: vi.fn() });
        const canceled = () => vi.mocked(cancel.handler).mock.calls.map(([items]) => items.map(item => item.id).sort());
        const canceling = cancel.handle(menu.selection);
        delayed.resume();
        await canceling;
        expect(canceled()).toEqual(swap ? [] : [['1', '2']]);

        await expect.poll(() => table.firstPageVersionCheck).toBeDefined();
        await expect.poll(() => table.fetchingData).toBe(false);
        await expect.poll(() => table.totalFilteredCount).toBe(2);
        const reopened = (await selection.buildMenuSelection())!;
        await cancel.handle(reopened.selection);
        expect(canceled().at(-1)).toEqual(swap ? ['2', '3'] : ['1', '2']);
    } finally {
        delayed.resume();
    }
});

it.each([false, true])('selects a new match when the first page recovers after selecting everything (offline: %s)', async (offline) => {
    const { table, manager, fetcher, selection, setTicketFilter, ticket, sync } = await useTicketTable();
    setTicketFilter('all');
    table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
    const delayed = pause();
    const ready = pause();
    if (offline) {
        sync.mockRejectedValueOnce(new SimpleError({ code: 'network_error', message: 'Offline' }));
    } else {
        const fetch = fetcher.fetch.bind(fetcher);
        vi.spyOn(fetcher, 'fetch').mockImplementationOnce(async (...args) => {
            const page = await fetch(...args);
            ready.resume();
            await delayed.pending;
            return page;
        });
    }
    table.currentEndIndex = 9;
    const loading = table.fetchIfNeeded();
    if (offline) {
        await expect(loading).rejects.toMatchObject({ code: 'network_error' });
    } else {
        await ready.pending;
    }
    await expect.poll(() => table.totalFilteredCount).toBe(0);
    expect(table.firstPageVersionCheck).toBeUndefined();
    selection.isAllSelected.value = true;
    const scanned = ticket.clone();
    scanned.scannedAt = new Date();
    await new WebshopTicketsStore({ database: manager.database }).putAll([scanned]);
    if (offline) {
        fetcher.prepareOnlineRetry!();
        table.delayFetchUntil = null;
        await table.fetchIfNeeded();
    } else {
        delayed.resume();
        await loading;
    }
    await expect.poll(() => table.firstPageVersionCheck).toBeDefined();
    await expect.poll(() => table.totalFilteredCount).toBe(1);
    const menu = (await selection.buildMenuSelection())!;
    const cancel = new InMemoryTableAction<PrivateOrderWithTickets>({ allowAutoSelectAll: false, destructive: true, handler: vi.fn() });
    expect(selection.getExpectedSelectionLength()).toBe(1);
    await cancel.handle(menu.selection);
    expect(vi.mocked(cancel.handler).mock.calls.map(([items]) => items.map(item => item.id))).toEqual([[ticket.orderId]]);
});

it.each([false, true])('rechecks a zero count when the first page arrives before a ticket swap between collapsed groups (restart: %s)', async (restart) => {
    const { table, manager, fetcher, counts, setTicketFilter, ticket, other } = await useTicketTable(true, OrderStatus.Prepared);
    const tickets = new WebshopTicketsStore({ database: manager.database });
    const first = ticket.clone();
    first.scannedAt = new Date();
    await tickets.putAll([first]);
    setTicketFilter('none');
    const collapsed = { $not: { status: { $in: [OrderStatus.Prepared, OrderStatus.Created] } } };
    if (restart) {
        table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
        table.setVisible(0, 9);
        await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
        await expect.poll(() => table.totalFilteredCount).toBe(1);
    } else {
        table.setCollapsedFilter(collapsed);
    }
    const original = table.firstPageVersionCheck;
    const generation = table.groupCountGeneration;
    const delayed = pause();
    const headingReady = pause();
    const count = fetcher.fetchCount.bind(fetcher);
    vi.spyOn(fetcher, 'fetchCount').mockImplementationOnce(async (...args) => {
        const result = await count(...args);
        headingReady.resume();
        await delayed.pending;
        return result;
    });
    const heading = counts.requestGroupCount(OrderStatus.Created);
    try {
        await headingReady.pending;
        if (restart) {
            expect(original).toBeDefined();
            table.setCollapsedFilter(collapsed, { key: OrderStatus.Prepared, start: 0 });
            await expect.poll(() => table.firstPageVersionCheck).not.toBe(original);
            expect(table.groupCountGeneration).toBe(generation);
        } else {
            expect(table.firstPageVersionCheck).toBeUndefined();
            table.setVisible(0, 9);
        }
        await expect.poll(() => table.firstPageVersionCheck).toBeDefined();
        await expect.poll(() => table.totalFilteredCount).toBe(1);
        await expect.poll(() => table.visibleCount).toBe(0);
        other.scannedAt = new Date();
        await tickets.putAll([ticket, other]);
    } finally {
        delayed.resume();
    }
    await heading;
    expect(counts.emptyGroups.has(OrderStatus.Created)).toBe(false);
    await expect.poll(() => table.firstPageVersionCheck).toBeDefined();
    await counts.requestGroupCount(OrderStatus.Created);
    expect(counts.groupCounts.get(OrderStatus.Created)).toBe(1);
});

it.each([true, false])('recovers independent heading changes when the first group disappeared after reloading (collapsed sibling: %s)', async (collapsed) => {
    const { table, manager, fetcher, counts, setTicketFilter, ticket, other, orders, order } = await useTicketTable(true, OrderStatus.Prepared);
    const store = new WebshopTicketsStore({ database: manager.database });
    setTicketFilter('none');
    if (collapsed) {
        await orders.putAll([order(3, OrderStatus.Completed)]);
        await store.putAll([TicketPrivate.create({ orderId: '3', secret: 'ticket-3', index: 1, total: 1 })]);
        table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Completed } } });
    }
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.length, 2);
    const count = fetcher.fetchCount.bind(fetcher);
    const reset = vi.spyOn(table, 'reset');
    for (const [heading, item] of [[OrderStatus.Created, ticket], [OrderStatus.Prepared, other]] as const) {
        await expect.poll(() => table.fetchingData).toBe(false);
        await expect.poll(() => table.fetchingFilteredCount).toBe(false);
        vi.spyOn(fetcher, 'fetchCount').mockImplementationOnce(async (...args) => {
            const result = await count(...args);
            const scanned = item.clone();
            scanned.scannedAt = new Date();
            await store.putAll([scanned]);
            return result;
        });
        await counts.requestGroupCount(heading);
        expect(table.errorState).toBeNull();
        await waitForRows(table, () => table.objects.map(order => order.id), item === ticket ? [other.orderId] : []);
    }
    expect(reset).toHaveBeenCalledTimes(2);
});

it.each([false, true])('limits recovery of a stale collapsed heading after a valid empty page (alternate: %s)', async (alternate) => {
    const { table, manager, fetcher, counts, setTicketFilter, ticket, other } = await useTicketTable(true, OrderStatus.Prepared);
    const store = new WebshopTicketsStore({ database: manager.database });
    const first = ticket.clone();
    first.scannedAt = new Date();
    const last = other.clone();
    last.scannedAt = new Date();
    await store.putAll([first]);
    setTicketFilter('none');
    table.setCollapsedFilter({ $not: { status: { $in: [OrderStatus.Prepared, OrderStatus.Created] } } });
    table.setVisible(0, 9);
    const count = fetcher.fetchCount.bind(fetcher);
    const reset = vi.spyOn(table, 'reset');
    for (const changed of [[ticket, last], [first, other]]) {
        await expect.poll(() => table.firstPageVersionCheck).toBeDefined();
        await expect.poll(() => table.totalFilteredCount).toBe(1);
        await expect.poll(() => table.visibleCount).toBe(0);
        await expect.poll(() => table.fetchingData).toBe(false);
        vi.spyOn(fetcher, 'fetchCount').mockImplementationOnce(async (...args) => {
            const result = await count(...args);
            await store.putAll(changed);
            return result;
        });
        const heading = alternate && changed[0] === first ? OrderStatus.Prepared : OrderStatus.Created;
        await counts.requestGroupCount(heading);
        expect(counts.emptyGroups.has(heading)).toBe(false);
    }
    expect(reset).toHaveBeenCalledOnce();
    expect(table.errorState).toMatchObject({ code: 'inconsistent_grouped_pages' });
});

it.each(['denied', 'empty'])('remembers lost webshop access after reopening offline (%s)', async (mode) => {
    const { preview } = await useTicketOrders();
    const denied = new SimpleError({ code: 'permission_denied', statusCode: 403, message: 'Access denied' });
    const offline = new SimpleError({ code: 'network_error', message: 'Offline' });
    const userId = crypto.randomUUID();
    const useOrderReader = (id: string, failure?: SimpleError) => {
        const request = vi.fn(async ({ path }: { path: string }) => {
            if (failure) {
                throw failure;
            }
            return { data: { results: path === '/webshops' ? [preview] : [], next: null } };
        });
        const context = { user: { id }, auth: { canAccessWebshop: () => true }, authenticatedServer: { request } } as unknown as SessionContext;
        const manager = new WebshopManager(context, preview);
        const sync = vi.spyOn(manager.orders, 'fetchAllUpdated').mockResolvedValue();
        vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
        vi.spyOn(manager.tickets, 'trySavePatches').mockResolvedValue();
        const filter = OrderRequiredFilterHelper.getDefault(preview.id);
        const fetcher = useOrdersObjectFetcher(manager, { requiredFilter: filter }, () => true);
        const read = () => fetcher.fetchCount(new CountFilteredRequest({ filter }));
        const close = () => manager.closeDatabase();
        onTestFinished(close);
        return { request, read, sync, close };
    };
    const first = useOrderReader(userId);
    if (mode === 'denied') {
        first.sync.mockRejectedValueOnce(denied);
    } else {
        first.request.mockResolvedValueOnce({ data: { results: [], next: null } });
    }
    await expect(first.read()).rejects.toMatchObject({ code: denied.code });
    if (mode === 'empty') {
        expect(first.request).toHaveBeenCalledWith(expect.objectContaining({
            path: '/webshops',
            query: expect.objectContaining({ filter: { id: preview.id }, limit: 1 }),
        }));
    }
    first.close();

    const reopened = useOrderReader(userId, offline);
    reopened.sync.mockRejectedValue(offline);
    await expect(reopened.read()).rejects.toMatchObject({ code: denied.code });
    reopened.close();

    const other = useOrderReader(crypto.randomUUID());
    await expect(other.read()).resolves.toBe(2);
    other.close();
    const stillDenied = useOrderReader(userId, offline);
    stillDenied.sync.mockRejectedValue(offline);
    await expect(stillDenied.read()).rejects.toMatchObject({ code: denied.code });
    stillDenied.close();

    const restored = useOrderReader(userId);
    await expect(restored.read()).resolves.toBe(2);
    restored.close();
    const cached = useOrderReader(userId, offline);
    cached.sync.mockRejectedValue(offline);
    await expect(cached.read()).resolves.toBe(2);
});

it('retries an early failed total for a single page in columns after switching back', async () => {
    const { table, fetcher, grouping } = await useTicketOrders();
    const delayed = pause();
    const fetch = fetcher.fetch.bind(fetcher);
    vi.spyOn(fetcher, 'fetch').mockImplementationOnce(async (...args) => {
        await delayed.pending;
        return fetch(...args);
    });
    const failed = new Error('Failed to count');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    onTestFinished(() => log.mockRestore());
    const count = fetcher.fetchCount.bind(fetcher);
    let fail = true;
    vi.spyOn(fetcher, 'fetchCount').mockImplementation(async (...args) => {
        if (!args[0].search && fail) {
            fail = false;
            throw failed;
        }
        return count(...args);
    });
    const sort = [{ key: 'number', order: SortItemDirection.ASC }];
    table.setSort(sort, grouping);
    table.setSort(sort);
    table.setSearchQuery('Anne');
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await expect.poll(() => log.mock.calls.some(args => args[0] === failed)).toBe(true);
    delayed.resume();
    await waitForRows(table, () => [table.objects.length, table.totalFilteredCount, table.totalCount], [2, 2, 2]);
});

it('reuses the sorted filtered IDs for the next column page on a reactive manager', async () => {
    const { manager } = await useTicketOrders();
    const orders = reactive(manager).orders;
    const { ids } = await orders.getCandidateIds({ status: { $eq: OrderStatus.Created } });
    const sort = { key: OrderIndexedDBIndex.Number, order: SortItemDirection.ASC } as const;
    expect(await orders.sortIds(ids, sort, null)).toEqual(['1', '2']);
    const read = vi.spyOn(IDBObjectStore.prototype, 'get');
    try {
        expect(await orders.sortIds(ids, sort, [1, '1'])).toEqual(['2']);
        expect(read.mock.calls.filter(([key]) => typeof key === 'string' && ids.has(key))).toEqual([]);
    } finally {
        read.mockRestore();
    }
});

it('waits for all ticket pages without restarting the initial filtered load', async () => {
    const { table, counts, ticket, other, sync, fetcher, setTicketFilter, scan, receiveOrders, order } = await useTicketTable();
    setTicketFilter('all');
    const reset = vi.spyOn(table, 'reset');
    const fetch = vi.spyOn(fetcher, 'fetch');
    sync.mockImplementationOnce(async () => {
        await scan(ticket);
        await receiveOrders([order(3)]);
        await scan(other);
    });
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['1', '2']);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    await counts.requestGroupCount(OrderStatus.Created);
    expect(counts.groupCounts.get(OrderStatus.Created)).toBe(2);
    expect(sync).toHaveBeenCalledOnce();
    expect(table.totalCount).toBe(3);
    expect(reset).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledOnce();
});

it('retries the order download immediately after the first sync received tickets but failed with a non-network error', async () => {
    const { table, sync, scan, ticket, order, receiveOrders, setTicketFilter } = await useTicketOrders();
    const error = new SimpleError({ code: 'loading_failed', message: 'Failed to load orders' });
    sync.mockImplementationOnce(async () => {
        await scan(ticket);
        throw error;
    });
    setTicketFilter('none');
    table.currentEndIndex = 9;
    await expect(table.fetchIfNeeded()).rejects.toBe(error);
    expect(table.errorState).toMatchObject({ code: 'loading_failed' });
    expect(table.objects).toEqual([]);

    sync.mockImplementationOnce(() => receiveOrders([order(3)]));
    table.reset(true, true);
    await expect.poll(() => table.fetchingData).toBe(false);
    expect(sync).toHaveBeenCalledTimes(2);
    expect(table.errorState).toBeNull();
    expect(table.objects.map(item => item.id)).toEqual(['2', '3']);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    expect(table.totalCount).toBe(3);
});

it('limits consecutive automatic reconnects from different headings while keeping manual retry available', async () => {
    const { table, counts, sync, fetcher, grouping } = await useTicketTable(true, OrderStatus.Prepared);
    sync.mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.length, 2);
    expect(fetcher.isOffline).toBe(true);
    sync.mockClear();
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now());
    onTestFinished(() => now.mockRestore());
    await counts.requestGroupCount(OrderStatus.Created);
    await counts.requestGroupCount(OrderStatus.Prepared);
    now.mockReturnValue(Date.now() + 4_999);
    await counts.requestGroupCount(OrderStatus.Completed);
    expect(sync).toHaveBeenCalledOnce();
    expect(counts.groupCounts.get(OrderStatus.Prepared)).toBe(1);
    now.mockReturnValue(Date.now() + 1);
    await counts.requestGroupCount(OrderStatus.Collect);
    expect(sync).toHaveBeenCalledTimes(2);
    fetcher.prepareOnlineRetry!();
    sync.mockResolvedValueOnce();
    await counts.requestGroupCount(OrderStatus.Canceled);
    expect(sync).toHaveBeenCalledTimes(3);
    expect(fetcher.isOffline).toBe(false);
});

it('refreshes filtered rows when two visible group counts reconnect after an offline start', async () => {
    const { table, counts, ticket, sync, fetcher, setTicketFilter, scan } = await useTicketTable(true, OrderStatus.Prepared);
    sync.mockRejectedValueOnce(new SimpleError({ code: 'network_error', message: 'Offline' }));
    setTicketFilter('none');
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['1', '2']);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    expect(fetcher.isOffline).toBe(true);

    const countBoth = () => Promise.all([OrderStatus.Created, OrderStatus.Prepared].map(status => counts.requestGroupCount(status)));
    sync.mockImplementationOnce(async () => {
        await scan(ticket);
    });
    await countBoth();

    await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
    await expect.poll(() => table.totalFilteredCount).toBe(1);
    await countBoth();
    expect(counts.groupCounts.get(OrderStatus.Created)).toBe(0);
    expect(counts.groupCounts.get(OrderStatus.Prepared)).toBe(1);
    expect(table.totalCount).toBe(2);
    expect(sync).toHaveBeenCalledTimes(2);
});

it('reads pending patches for multiple tickets in one transaction and reuses an open transaction', async () => {
    const { manager, ticket, other } = await useTicketOrders();
    const scannedAt = new Date();
    await manager.tickets.putPatch(TicketPrivate.patch({ id: other.id, secret: other.secret, scannedAt }));
    const db = await manager.database.get();
    const transaction = vi.spyOn(db, 'transaction');
    onTestFinished(() => transaction.mockRestore());
    const changes = await manager.tickets.withPendingPatches([ticket, other]);
    expect(changes.map(item => item.scannedAt)).toEqual([null, scannedAt]);
    expect(transaction).toHaveBeenCalledExactlyOnceWith([WebshopTicketPatchesStore.storeName], 'readonly');

    const existing = db.transaction([WebshopTicketPatchesStore.storeName], 'readonly');
    transaction.mockClear();
    const reversed = await manager.tickets.withPendingPatches([other, ticket], existing);
    expect(reversed.map(item => item.scannedAt)).toEqual([scannedAt, null]);
    await manager.tickets.withPendingPatches([]);
    expect(transaction).not.toHaveBeenCalled();
});

it('keeps a pending scan when an unfiltered group count reconnects and receives an older ticket', async () => {
    const { table, counts, ticket, sync, manager, grouping, scan } = await useTicketTable(true, OrderStatus.Prepared);
    sync.mockRejectedValueOnce(new SimpleError({ code: 'network_error', message: 'Offline' }));
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.length, 2);
    const first = table.objects[0];
    await scan(ticket, 'patched');
    const scannedAt = first.ticketScannedAt;
    expect(scannedAt).not.toBeNull();

    sync.mockImplementationOnce(async () => {
        await manager.tickets.eventBus.sendEvent('fetched', [ticket]);
    });
    await counts.requestGroupCount(OrderStatus.Prepared);
    expect(sync).toHaveBeenCalledTimes(2);
    expect(counts.groupCounts.get(OrderStatus.Prepared)).toBe(1);
    expect(table.objects[0]).toBe(first);
    expect(first.ticketScannedAt).toEqual(scannedAt);
});

it.each([false, true])('shows a cached search while the classic table reconnects (switched back: %s)', async (switchBack) => {
    const { table, sync, setTicketFilter, disableList, fetcher } = await useTicketOrders(switchBack);
    sync.mockRejectedValueOnce(new SimpleError({ code: 'network_error', message: 'Offline' }));
    setTicketFilter('none', switchBack);
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.length, 2);
    expect(fetcher.isOffline).toBe(true);
    const pending = pause();
    sync.mockImplementationOnce(() => pending.pending);
    try {
        disableList();
        table.setSort([{ key: 'number', order: SortItemDirection.ASC }]);
        table.setSearchQuery('Anne');
        table.delayFetchUntil = null;
        const read = table.fetchIfNeeded();
        await expect.poll(() => sync.mock.calls.length).toBe(2);
        await waitForRows(table, () => table.objects.length, 2);
        await read;
        expect(table.totalFilteredCount).toBe(2);
    } finally {
        pending.resume();
    }
});

it('shows cached rows while clearing an empty offline search with the list flag disabled', async () => {
    const { table, sync, setTicketFilter } = await useTicketOrders(false);
    sync.mockRejectedValueOnce(new SimpleError({ code: 'network_error', message: 'Offline' }));
    setTicketFilter('none', false);
    table.setSearchQuery('Unknown');
    table.delayFetchUntil = null;
    table.currentEndIndex = 9;
    await expect(table.fetchIfNeeded()).rejects.toMatchObject({ code: 'network_error' });
    await expect.poll(() => table.totalFilteredCount).toBe(0);
    const pending = pause();
    sync.mockImplementationOnce(() => pending.pending);
    try {
        table.setSearchQuery('');
        table.delayFetchUntil = null;
        const read = table.fetchIfNeeded();
        await expect.poll(() => sync.mock.calls.length).toBe(2);
        await waitForRows(table, () => table.objects.length, 2);
        await read;
    } finally {
        pending.resume();
    }
});

it.each([
    { enabled: false, before: false }, { enabled: true, before: false },
    { enabled: false, before: true }, { enabled: true, before: true },
])('refreshes column totals when another tab adds an order (list enabled: $enabled, before search: $before)', async ({ enabled, before }) => {
    const { table, manager, order, sync } = await useTicketOrders(enabled);
    sync.mockRejectedValueOnce(new SimpleError({ code: 'network_error', message: 'Offline' }));
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }]);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['1', '2']);
    await expect.poll(() => table.totalCount).toBe(2);

    // A write from another tab changes the database without a local fetched event.
    const store = new OrdersStore({ database: manager.database });
    if (before) {
        await store.putAll([order(3)]);
    } else {
        sync.mockImplementationOnce(async () => {
            await store.putAll([order(3)]);
        });
    }
    table.setSearchQuery('Anne');
    table.delayFetchUntil = null;
    await table.fetchIfNeeded();
    await waitForRows(table, () => table.objects.map(item => item.id), ['1', '2', '3']);
    await expect.poll(() => table.totalFilteredCount).toBe(3);
    await expect.poll(() => table.totalCount).toBe(3);
    expect(sync).toHaveBeenCalledTimes(2);
});

it.each(['search', 'ticket filter'])('recounts all orders when a %s change reconnects after an offline start', async (change) => {
    const { table, grouping, order, receiveOrders, sync, fetcher } = await useTicketOrders();
    sync.mockRejectedValueOnce(new SimpleError({ code: 'network_error', message: 'Offline' }));
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['1', '2']);
    await expect.poll(() => table.totalCount).toBe(2);
    expect(fetcher.isOffline).toBe(true);

    sync.mockImplementationOnce(() => receiveOrders([order(3)]));
    if (change === 'search') {
        table.setSearchQuery('Anne');
    } else {
        table.setFilter({ ticketScanStatus: { $in: ['none'] } });
    }
    table.delayFetchUntil = null;
    await table.fetchIfNeeded();
    await waitForRows(table, () => table.objects.map(item => item.id), ['1', '2', '3']);
    await expect.poll(() => table.totalFilteredCount).toBe(3);
    await expect.poll(() => table.totalCount).toBe(3);
    expect(sync).toHaveBeenCalledTimes(2);
});

it('recounts orders outside the search when the second order page fails on reconnect', async () => {
    const { table, manager, order, sync, grouping } = await useTicketOrders();
    const offline = new SimpleError({ code: 'network_error', message: 'Offline' });
    sync.mockRejectedValueOnce(offline);
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.length, 2);
    await expect.poll(() => table.totalCount).toBe(2);

    const third = order(3);
    third.data.customer.firstName = 'Sam';
    vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
    vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementation(async ({ onResultsReceived }) => {
        await onResultsReceived([third]);
        throw offline;
    });
    sync.mockImplementation(WebshopManager.prototype.syncAll.bind(manager));
    table.setSearchQuery('Anne');
    table.delayFetchUntil = null;
    await table.fetchIfNeeded();
    await waitForRows(table, () => table.objects.map(item => item.id), ['1', '2']);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    await expect.poll(() => table.totalCount).toBe(3);
    expect(sync).toHaveBeenCalledTimes(2);
});

it.each(['a local scan', 'a search'])('recounts an order deleted outside the ticket filter in another tab before %s', async (change) => {
    const { table, orders, order, scan, ticket, other, counts, setTicketFilter } = await useTicketTable();
    await orders.putAll([order(3)]);
    await scan(other);
    setTicketFilter('none');
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['1', '3']);
    await expect.poll(() => table.totalCount).toBe(3);
    await expect.poll(() => table.totalFilteredCount).toBe(2);

    await orders.delete(other.orderId);
    if (change === 'a local scan') {
        await scan(ticket, 'patched');
    } else {
        table.setSearchQuery('3');
    }
    await waitForRows(table, () => table.objects.map(item => item.id), ['3']);
    await counts.requestGroupCount(OrderStatus.Created);
    expect(counts.groupCounts.get(OrderStatus.Created)).toBe(1);
    await expect.poll(() => table.totalFilteredCount).toBe(1);
    await expect.poll(() => table.totalCount).toBe(2);
});

it.each(['initial load', 'sort change', 'disable grouping'])('recounts the last unscanned order deleted in another tab before an empty offline page (%s)', async (load) => {
    const { table, manager, orders, sync, scan, other, setTicketFilter, grouping } = await useTicketOrders();
    await scan(other);
    sync.mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
    setTicketFilter('none');
    const delayed = pause();
    const sort = manager.orders.sortGroupedIds.bind(manager.orders);
    if (load === 'initial load') {
        vi.spyOn(manager.orders, 'sortGroupedIds').mockImplementationOnce(async (...args) => {
            await delayed.pending;
            return sort(...args);
        });
    }
    table.setVisible(0, 9);
    await expect.poll(() => [table.totalFilteredCount, table.totalCount]).toEqual([1, 2]);
    if (load !== 'initial load') {
        await waitForRows(table, () => table.objects.map(item => item.id), ['1']);
    }
    await orders.delete('1');

    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
        if (load === 'initial load') {
            delayed.resume();
        } else {
            if (load === 'disable grouping') {
                table.setSort([{ key: 'number', order: SortItemDirection.ASC }]);
            } else {
                table.setSort([{ key: 'number', order: SortItemDirection.DESC }], grouping);
            }
            await vi.advanceTimersByTimeAsync(150);
        }
        await vi.waitFor(() => expect(table.retryCount).toBe(1));
        await vi.waitFor(() => expect([table.totalFilteredCount, table.totalCount]).toEqual([0, 1]));
        const attempts = sync.mock.calls.length;
        await vi.advanceTimersByTimeAsync(5_000);
        await vi.waitFor(() => expect(table.retryCount).toBe(2));
        expect(sync).toHaveBeenCalledTimes(attempts + 1);
        expect(table.objects).toEqual([]);
        await vi.waitFor(() => expect([table.totalFilteredCount, table.totalCount]).toEqual([0, 1]));
        expect(table.objectFetcher.isOffline).toBe(true);
        expect(table.retryTimer).not.toBeNull();

        // The next sync undoes the scan of the remaining order without changing any orders.
        sync.mockImplementationOnce(async () => {
            await new WebshopTicketsStore({ database: manager.database }).putAll([other]);
            await manager.tickets.eventBus.sendEvent('fetched', [other]);
        });
        await vi.advanceTimersByTimeAsync(10_000);
        await vi.waitFor(() => expect(table.objects.map(item => item.id)).toEqual(['2']));
        await vi.waitFor(() => expect([table.totalFilteredCount, table.totalCount]).toEqual([1, 1]));
        expect(sync).toHaveBeenCalledTimes(attempts + 2);
        expect(table.objectFetcher.isOffline).toBe(false);
        expect(table.retryTimer).toBeNull();
    } finally {
        table.cancelRetry();
        vi.useRealTimers();
    }
});

it('rechecks the first ungrouped retry page when a ticket changes before the count', async () => {
    const { table, manager, sync, orders, order, ticket, other, scan, fetcher, setTicketFilter } = await useTicketOrders();
    await scan(ticket);
    await scan(other);
    sync.mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
    setTicketFilter('none');
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }]);
    table.delayFetchUntil = null;
    table.currentEndIndex = 9;
    const delayed = pause();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
        await expect(table.fetchIfNeeded()).rejects.toMatchObject({ code: 'network_error' });
        await vi.waitFor(() => expect(table.totalFilteredCount).toBe(0));
        sync.mockImplementation(async () => {
            await orders.putAll(Array.from({ length: 18 }, (_, i) => order(i + 3)));
            await new WebshopTicketsStore({ database: manager.database }).putAll([ticket]);
        });
        const count = fetcher.fetchCount.bind(fetcher);
        vi.spyOn(fetcher, 'fetchCount').mockImplementation(async (...args) => {
            await delayed.pending;
            return count(...args);
        });
        await vi.advanceTimersByTimeAsync(5_000);
        await vi.waitFor(() => expect(table.objects[0]?.number).toBe(1));
        const scanned = ticket.clone();
        scanned.scannedAt = new Date();
        await new WebshopTicketsStore({ database: manager.database }).putAll([scanned]);
        delayed.resume();
        await vi.waitFor(() => expect(table.totalFilteredCount).toBe(18));
        expect(table.objects.map(item => item.number)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    } finally {
        delayed.resume();
        vi.useRealTimers();
    }
});

it.each(['download', 'independent count', 'version check', 'sorting'])('does not reopen the database after closing the webshop during an offline retry (%s)', async (phase) => {
    const { table, manager, sync, setTicketFilter, fetcher } = await useTicketOrders();
    const offline = new SimpleError({ code: 'network_error', message: 'Offline' });
    const started = pause();
    const pending = pause();
    sync.mockRejectedValue(offline);
    setTicketFilter('all');
    table.currentEndIndex = 9;
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
        await expect(table.fetchIfNeeded()).rejects.toMatchObject({ code: 'network_error' });
        await vi.waitFor(() => expect(table.totalFilteredCount).toBe(0));
        if (phase === 'download' || phase === 'independent count') {
            sync.mockImplementationOnce(async () => {
                started.resume();
                await pending.pending;
                throw offline;
            });
        } else if (phase === 'sorting') {
            const sort = manager.orders.sortGroupedIds.bind(manager.orders);
            vi.spyOn(manager.orders, 'sortGroupedIds').mockImplementationOnce(async (...args) => {
                started.resume();
                await pending.pending;
                return sort(...args);
            });
        } else {
            const read = manager.orders.getChangeToken.bind(manager.orders);
            vi.spyOn(manager.orders, 'getChangeToken')
                .mockImplementationOnce(read)
                .mockImplementationOnce(async () => {
                    const version = await read();
                    started.resume();
                    await pending.pending;
                    return version;
                });
        }
        const retry = vi.spyOn(table, 'fetchIfNeeded');
        await vi.advanceTimersByTimeAsync(5_000);
        await started.pending;
        const count = phase === 'independent count'
            ? fetcher.fetchCount(new CountFilteredRequest({ filter: fetcher.requiredFilter }))
            : undefined;
        table.destroy();
        manager.closeDatabase();
        const open = vi.spyOn(window.indexedDB, 'open');
        onTestFinished(() => open.mockRestore());
        const cancelled = count && expect(count).rejects.toMatchObject({ name: 'AbortError' });
        pending.resume();
        await retry.mock.results[0].value;
        await cancelled;
        expect(open).not.toHaveBeenCalled();
        expect(table.retryTimer).toBeNull();
    } finally {
        vi.useRealTimers();
    }
});

it('shares the status index scan for a simultaneous count and page', async () => {
    const { orders } = await useTicketOrders(true, OrderStatus.Prepared);
    const filter = { status: OrderStatus.Created };
    const [page, count] = await Promise.all([
        orders.getCandidateIds(filter, { allowGroupFilters: true }),
        orders.getCandidateIds(filter, { count: true, allowGroupFilters: true }),
    ]);
    expect(page.ids).toEqual(new Set(['1']));
    expect(count.ids).toBe(page.ids);
});

it.each([false, true])('waits for a partial download only when the offline cache is empty (written by another tab: %s)', async (before) => {
    const { table, sync, setTicketFilter, fetcher, orders, order } = await useTicketOrders(false);
    await orders.clear();
    sync.mockRejectedValueOnce(new SimpleError({ code: 'network_error', message: 'Offline' }));
    setTicketFilter('all', false);
    table.currentEndIndex = 9;
    await expect(table.fetchIfNeeded()).rejects.toMatchObject({ code: 'network_error' });
    await expect.poll(() => table.totalCount).toBe(0);
    if (before) {
        await orders.putAll([order(1), order(2)]);
    }

    const download = pause();
    sync.mockImplementationOnce(async () => {
        await download.pending;
        if (!before) {
            await orders.putAll([order(1), order(2)]);
        }
        throw new SimpleError({ code: 'http_status_error', statusCode: 503, message: 'Tickets unavailable' });
    });
    table.setFilter(null);
    fetcher.prepareOnlineRetry!();
    table.delayFetchUntil = null;
    const read = table.fetchIfNeeded().catch((error: unknown) => error);
    try {
        await expect.poll(() => sync.mock.calls.length).toBe(2);
        if (before) {
            await waitForRows(table, () => table.objects.map(item => item.id), ['1', '2']);
        } else {
            expect.soft(fetcher.isWaitingForInternet).toBe(true);
        }
    } finally {
        download.resume();
    }
    await expect(read).resolves.toBeUndefined();
    await waitForRows(table, () => table.objects.map(item => item.id), ['1', '2']);
    await expect.poll(() => table.totalCount).toBe(2);
    expect(table.errorState).toBeNull();
});

it.each([
    { code: 'internal_error', grouped: true }, { code: 'SHUTDOWN', grouped: true },
    { code: 'internal_error', grouped: false }, { code: 'SHUTDOWN', grouped: false },
    { code: 'internal_error', grouped: false, disabled: true }, { code: 'SHUTDOWN', grouped: false, disabled: true },
    { code: 'empty_json', grouped: true }, { code: 'empty_json', grouped: false, disabled: true },
    { code: 'http_status_error', grouped: true }, { code: 'http_status_error', grouped: false, disabled: true },
    { code: 'http_status_error', grouped: true, before: true }, { code: 'http_status_error', grouped: false, disabled: true, before: true },
])('shows cached orders on clearing an empty offline filter ($code, grouped: $grouped, disabled: $disabled, stored before retry: $before)', async ({ code, grouped, disabled, before }) => {
    const { table, sync, setTicketFilter, fetcher, orders, order } = await useTicketOrders(!disabled);
    const empty = code === 'http_status_error';
    if (empty) {
        await orders.clear();
    }
    sync.mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
    setTicketFilter('all', !disabled);
    table.currentEndIndex = 9;
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
        await expect(table.fetchIfNeeded()).rejects.toMatchObject({ code: 'network_error' });
        await vi.waitFor(() => expect([table.totalFilteredCount, table.totalCount]).toEqual([0, empty ? 0 : 2]));
        if (before) {
            await orders.putAll([order(1), order(2)]);
        }
        sync.mockClear().mockImplementation(async () => {
            if (code === 'empty_json') {
                throw new SimpleError({ code: 'http_status_error', statusCode: 503, message: 'Invalid JSON response from server' });
            }
            if (empty) {
                if (!before) {
                    await orders.putAll([order(1), order(2)]);
                }
                throw new SimpleError({ code, statusCode: 503, message: 'Tickets unavailable' });
            }
            throw new SimpleErrors(new SimpleError({ code, message: 'Unavailable' }));
        });
        table.setFilter(null);
        if (!grouped) {
            table.setSort([{ key: 'number', order: SortItemDirection.ASC }]);
        }
        fetcher.prepareOnlineRetry!();
        table.delayFetchUntil = null;
        await table.fetchIfNeeded();
        await vi.waitFor(() => expect(table.objects.map(item => item.id)).toEqual(['1', '2']));
        expect(sync).toHaveBeenCalledOnce();
        expect(table.errorState).toBeNull();
        expect(fetcher.isOffline).toBe(true);
    } finally {
        table.cancelRetry();
        vi.useRealTimers();
    }
});

it('increases the offline retry delay after partial downloads with no matches after disabling grouping', async () => {
    const { table, manager, sync, setTicketFilter, order, orders } = await useTicketOrders();
    const offline = new SimpleError({ code: 'network_error', message: 'Offline' });
    sync.mockRejectedValue(offline);
    setTicketFilter('all');
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }]);
    table.delayFetchUntil = null;
    table.currentEndIndex = 9;
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
        await expect(table.fetchIfNeeded()).rejects.toMatchObject({ code: 'network_error' });
        vi.spyOn(manager.tickets, 'fetchAllUpdated').mockRejectedValue(offline);
        vi.spyOn(manager.orders, 'fetchAllUpdated').mockImplementation(async () => {
            await orders.putAll([order(sync.mock.calls.length + 1)]);
        });
        sync.mockImplementation(WebshopManager.prototype.syncAll.bind(manager));

        const schedule = table.scheduleRetry.bind(table);
        const retry = vi.spyOn(table, 'scheduleRetry');
        for (const attempt of [1, 2, 3]) {
            const scheduled = pause();
            retry.mockImplementationOnce((error) => {
                schedule(error);
                scheduled.resume();
            });
            await vi.advanceTimersByTimeAsync(attempt * 5_000 - 1);
            expect(sync).toHaveBeenCalledTimes(attempt);
            await vi.advanceTimersByTimeAsync(1);
            await scheduled.pending;
            expect(sync).toHaveBeenCalledTimes(attempt + 1);
            expect(table.retryCount).toBe(attempt + 1);
            expect(table.objects).toEqual([]);
        }
        await vi.waitFor(() => expect([table.totalFilteredCount, table.totalCount]).toEqual([0, 5]));
    } finally {
        table.cancelRetry();
        vi.useRealTimers();
    }
});

function delayChangeToken(manager: WebshopManager, delay: Promise<void>) {
    const get = manager.settings.get.bind(manager.settings);
    return vi.spyOn(manager.settings, 'get').mockImplementationOnce(async (key) => {
        await delay;
        return get<string>(key);
    });
}

it.each([false, true])('only continues the offline retry after closing during the token read if another caller needs it (independent count: %s)', async (shared) => {
    const { table, manager, sync, setTicketFilter, fetcher } = await useTicketOrders();
    sync.mockRejectedValueOnce(new SimpleError({ code: 'network_error', message: 'Offline' }));
    setTicketFilter('all');
    table.currentEndIndex = 9;
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
        await expect(table.fetchIfNeeded()).rejects.toMatchObject({ code: 'network_error' });
        await vi.waitFor(() => expect(table.totalFilteredCount).toBe(0));
        expect(sync).toHaveBeenCalledOnce();

        const token = pause();
        const read = delayChangeToken(manager, token.pending);
        const retry = vi.spyOn(table, 'fetchIfNeeded');
        await vi.advanceTimersByTimeAsync(5_000);
        expect(read).toHaveBeenCalledWith(WebshopSettingsKeys.OrdersChangeToken);
        expect(retry).toHaveBeenCalledOnce();
        const count = shared ? fetcher.fetchCount(new CountFilteredRequest({ filter: fetcher.requiredFilter })) : undefined;
        table.destroy();
        token.resume();
        await retry.mock.results[0].value;
        if (count) {
            expect(await count).toBe(2);
        }
        expect(sync).toHaveBeenCalledTimes(shared ? 2 : 1);
        expect(table.retryTimer).toBeNull();
    } finally {
        vi.useRealTimers();
    }
});

it.each(['orders', 'tickets'])('retries a failed %s version read for the next group without resetting the table', async (source) => {
    const { counts, manager, setTicketFilter, fetcher } = await useTicketTable(true, OrderStatus.Prepared);
    setTicketFilter('none');
    await fetcher.fetchCount(new CountFilteredRequest({ filter: fetcher.requiredFilter }));
    const orderToken = vi.spyOn(manager.orders, 'getChangeToken');
    const get = manager.settings.get.bind(manager.settings);
    const ticketToken = vi.spyOn(manager.settings, 'get');
    const failure = new Error('Change token unavailable');
    if (source === 'orders') {
        orderToken.mockRejectedValueOnce(failure);
    } else {
        let failed = false;
        ticketToken.mockImplementation(async (key) => {
            if (!failed && key === String(WebshopSettingsKeys.TicketsChangeToken)) {
                failed = true;
                throw failure;
            }
            return get(key);
        });
    }

    await counts.requestGroupCount(OrderStatus.Created);
    expect(counts.groupCounts.has(OrderStatus.Created)).toBe(true);
    expect(counts.groupCounts.get(OrderStatus.Created)).toBeUndefined();
    await counts.requestGroupCount(OrderStatus.Prepared);
    expect(counts.groupCounts.get(OrderStatus.Prepared)).toBe(1);

    await counts.requestGroupCount(OrderStatus.Completed);
    expect(counts.groupCounts.get(OrderStatus.Completed)).toBe(0);
    expect(orderToken).toHaveBeenCalledTimes(2);
    expect(ticketToken.mock.calls.filter(([key]) => String(key) === String(WebshopSettingsKeys.TicketsChangeToken))).toHaveLength(2);
});

it.each(['change token', 'sync', 'count version'])('skips cancelled group index reads while another group still needs the shared sync (delayed %s)', async (step) => {
    const { counts, manager, sync } = await useTicketTable(true, OrderStatus.Prepared);
    const delay = pause();
    let paused: MockInstance;
    if (step === 'change token') {
        paused = delayChangeToken(manager, delay.pending);
    } else if (step === 'sync') {
        paused = sync.mockImplementationOnce(() => delay.pending);
    } else {
        const getVersion = manager.orders.getChangeToken.bind(manager.orders);
        paused = vi.spyOn(manager.orders, 'getChangeToken').mockImplementationOnce(async () => {
            await delay.pending;
            return getVersion();
        });
    }
    const candidates = vi.spyOn(manager.orders, 'getCandidateIds');
    const cancelled = counts.requestGroupCount(OrderStatus.Created);
    await expect.poll(() => paused).toHaveBeenCalledOnce();
    counts.clearGroupCounts();
    const active = counts.requestGroupCount(OrderStatus.Prepared);
    delay.resume();
    await Promise.all([cancelled, active]);

    expect(sync).toHaveBeenCalledOnce();
    expect(counts.groupCounts.has(OrderStatus.Created)).toBe(false);
    expect(counts.groupCounts.get(OrderStatus.Prepared)).toBe(1);
    expect(candidates).toHaveBeenCalledOnce();
});

it('reuses filtered candidates and sorted ids on the next page after counting a group', async () => {
    const { table, manager, grouping, counts } = await useTicketTable(true, OrderStatus.Prepared);
    const sort = vi.spyOn(manager.orders, 'sortGroupedIds');
    table.setFilter({ status: { $in: [OrderStatus.Created, OrderStatus.Prepared] } });
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.delayFetchUntil = null;
    table.minimumLimit = 1;
    table.setVisible(0, 0);
    await waitForRows(table, () => table.objects.map(order => order.id), ['1']);
    await expect.poll(() => table.totalFilteredCount).toBe(2);

    await counts.requestGroupCount(OrderStatus.Created);
    expect(counts.groupCounts.get(OrderStatus.Created)).toBe(1);
    table.setVisible(0, 1);
    await waitForRows(table, () => table.objects.map(order => order.id), ['1', '2']);
    expect(sort.mock.calls[0][0]).toEqual(new Set(['1', '2']));
    expect(sort.mock.calls[1][0]).toBe(sort.mock.calls[0][0]);
    expect((await sort.mock.results[1].value).ids).toBe((await sort.mock.results[0].value).ids);
});

it.each(['close', 'disable grouping'])('skips the index cursor when cancelled during the candidate token read (%s)', async (action) => {
    const { table, grouping, counts } = await useTicketTable();
    const sort = [{ key: 'number', order: SortItemDirection.ASC }];
    table.setSort(sort, grouping);
    const delay = pause();
    const getToken = OrdersStore.prototype.getChangeToken;
    const tokens = vi.spyOn(OrdersStore.prototype, 'getChangeToken')
        .mockImplementationOnce(getToken)
        .mockImplementationOnce(async function (this: OrdersStore) {
            await delay.pending;
            return getToken.call(this);
        });
    const cursor = vi.spyOn(IDBIndex.prototype, 'openKeyCursor');
    onTestFinished(() => {
        tokens.mockRestore();
        cursor.mockRestore();
    });

    const pending = counts.requestGroupCount(OrderStatus.Created);
    await expect.poll(() => tokens).toHaveBeenCalledTimes(2);
    if (action === 'close') {
        table.destroy();
    } else {
        table.setSort(sort);
    }
    delay.resume();
    await pending;
    expect(counts.groupCounts.size).toBe(0);
    expect(cursor).not.toHaveBeenCalled();
});

it.each([false, true, 'search', 'filtered search', 'collapsed'] as const)('counts headings without evaluating every order after sorting the groups (filtered: %s)', async (filtered) => {
    const { manager, table, grouping, orders, order } = await useTicketOrders(true, OrderStatus.Prepared);
    await orders.putAll(Array.from({ length: 98 }, (_, i) => order(i + 3, OrderStatus.Completed)));
    const limited = filtered === true || filtered === 'filtered search';
    if (filtered === 'collapsed') {
        table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
    } else if (typeof filtered === 'string') {
        table.setSearchQuery('Anne');
    }
    if (limited) {
        table.setFilter({ number: { $lt: 100 } });
    }
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.length, 10);
    const compile = orderIndexesInMemoryFilterCompilers.get('status');
    if (typeof compile !== 'function') {
        throw new Error('Missing status compiler');
    }
    const evaluated = vi.fn();
    orderIndexesInMemoryFilterCompilers.set('status', (...args) => {
        const matches = compile(...args)!;
        return (order) => {
            evaluated();
            return matches(order);
        };
    });
    onTestFinished(() => {
        orderIndexesInMemoryFilterCompilers.set('status', compile);
    });
    const count = (status: OrderStatus) => table.fetchGroupCount({ status: { $eq: status } }, new AbortController().signal);
    if (filtered !== 'collapsed') {
        expect(await count(OrderStatus.Created)).toBe(1);
    }
    expect(await count(OrderStatus.Prepared)).toBe(1);
    expect(await count(OrderStatus.Completed)).toBe(limited ? 97 : 98);
    expect(evaluated).not.toHaveBeenCalled();
    const matches = vi.fn();
    expect(await table.objectFetcher.fetchCount(new CountFilteredRequest({
        filter: mergeFilters([table.filter, { status: { $eq: OrderStatus.Prepared } }]), search: table.searchQuery,
    }), { onMatch: matches })).toBe(1);
    expect(matches).toHaveBeenCalledExactlyOnceWith('2');
    if (filtered === 'collapsed') {
        expect(await count(OrderStatus.Created)).toBe(1);
    }
    if (filtered === true) {
        expect((await reactive(manager).orders.getSortedGroup({
            $and: [{ number: { $lt: 100 } }, { status: { $eq: OrderStatus.Completed } }],
        }))?.count).toBe(97);
        const different = await table.objectFetcher.fetchCount(new CountFilteredRequest({
            filter: { number: { $lt: 50 }, status: { $eq: OrderStatus.Completed } },
        }));
        expect(different).toBe(47);
    }
    await new OrdersStore({ database: manager.database }).putAll([order(2, OrderStatus.Created)]);
    expect(await count(OrderStatus.Created)).toBe(2);
});

it.each(['timeSlotTime', 'checkoutMethod'] as const)('counts mixed empty and missing %s keys with a ticket filter', async (key) => {
    const { table, fetcher, order, manager } = await useTicketOrders();
    const db = await manager.database.get();
    const transaction = db.transaction(OrdersStore.storeName, 'readwrite');
    for (const number of [1, 2, 3]) {
        const item = order(number);
        if (number === 2) {
            item.data.timeSlot = WebshopTimeSlot.create({ date: new Date(), startTime: 480 });
            item.data.checkoutMethod = WebshopTakeoutMethod.create({ address: Address.create({}) });
        }
        const box = createPrivateOrderIndexBox(item).encode({ version: Version, medium: EncodeMedium.Database });
        if (number !== 2) {
            Object.assign(box.indexes!, { [key]: number === 1 ? '' : null });
        }
        transaction.objectStore(OrdersStore.storeName).put(box);
    }
    await new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error);
    });
    await new WebshopTicketsStore({ database: manager.database }).putAll([
        TicketPrivate.create({ orderId: '3', secret: 'ticket-3', index: 1, total: 1 }),
    ]);
    const sort = fetcher.extendSort!([{ key, order: SortItemDirection.ASC }, { key: 'number', order: SortItemDirection.ASC }]);
    const group = { [key]: { $eq: null } };
    for (const search of ['3', '1', '2']) {
        const filter = { $not: group };
        const expected = search === '2' ? 1 : 0;
        expect(await fetcher.fetchCount(new CountFilteredRequest({ filter, search }))).toBe(expected);
        expect(await fetcher.fetchCount(new CountFilteredRequest({ filter: group, search }))).toBe(1 - expected);
        const visible = await fetcher.fetch(new LimitedFilteredRequest({ filter, search, sort, limit: 3 }));
        expect(visible.results.map(order => order.id)).toEqual(expected ? ['2'] : []);
    }
    table.baseFilter = { ticketScanStatus: { $in: ['none'] } };
    const page = await fetcher.fetch(new LimitedFilteredRequest({ filter: table.filter, sort, limit: 3 }));
    expect.soft(page.results.map(item => item.id)).toEqual(['1', '3', '2']);
    const stream = vi.spyOn(manager, 'streamOrdersWithPatchedTickets');
    const refresh = vi.spyOn(manager.tickets, 'refreshOrders');
    expect(await table.fetchGroupCount({ [key]: { $eq: null } }, new AbortController().signal)).toBe(2);
    expect(stream).not.toHaveBeenCalled();
    expect(refresh.mock.calls.at(-1)![0].map(item => item.id)).toEqual(['1', '3']);
});

it.each(['timeSlotTime', 'paymentMethod'] as const)('limits candidate checks to each %s group with a ticket filter', async (key) => {
    const { table, fetcher, orders, order, manager } = await useTicketOrders();
    const date = new Date();
    const slots = [480, 540, 600].map(startTime => WebshopTimeSlot.create({ date, startTime }));
    const methods = [PaymentMethod.Transfer, PaymentMethod.PointOfSale, PaymentMethod.Bancontact];
    const rows = Array.from({ length: 60 }, (_, i) => {
        const item = order(i + 1);
        item.data.timeSlot = slots[i % slots.length];
        item.data.paymentMethod = methods[i % methods.length];
        return item;
    });
    await orders.putAll(rows);
    const tickets = new WebshopTicketsStore({ database: manager.database });
    await tickets.putAll(rows.slice(2).map(item => TicketPrivate.create({
        orderId: item.id, secret: 'slot-' + item.id, index: 1, total: 1, scannedAt: item.number! > 30 ? new Date() : null,
    })));
    table.baseFilter = { ticketScanStatus: { $in: ['none'] } };
    const sort = fetcher.extendSort!([{ key, order: SortItemDirection.ASC }, { key: 'number', order: SortItemDirection.ASC }]);
    await fetcher.fetch(new LimitedFilteredRequest({ filter: table.filter, sort, limit: 1 }));
    const candidates = vi.spyOn(manager.orders, 'getCandidateIds');
    const stream = vi.spyOn(manager, 'streamOrdersWithPatchedTickets');
    const refresh = vi.spyOn(manager.tickets, 'refreshOrders');
    for (const value of key === 'timeSlotTime' ? slots.map(slot => slot.timeIndex) : methods) {
        const matches = await table.fetchGroupCount({ [key]: { $eq: value } }, new AbortController().signal);
        expect(matches).toBe(10);
        const expected = rows.filter(item => (key === 'timeSlotTime' ? item.data.timeSlot!.timeIndex : item.data.paymentMethod) === value);
        expect(refresh.mock.calls.at(-1)![0].map(item => item.id).sort()).toEqual(expected.map(item => item.id).sort());
    }
    expect(stream).not.toHaveBeenCalled();
    expect(candidates).not.toHaveBeenCalled();
});

it('retries the same cancelled group on a reactive webshop manager', async () => {
    const { manager } = await useTicketOrders(true, OrderStatus.Prepared);
    const orders = reactive(manager).orders;
    const controller = new AbortController();
    const filter = { status: { $eq: OrderStatus.Created } };
    const advance = IDBCursor.prototype.continue;
    const cursor = vi.spyOn(IDBCursor.prototype, 'continue').mockImplementation(function (this: IDBCursor, ...args) {
        if (this.source instanceof IDBIndex) {
            controller.abort();
        }
        advance.apply(this, args);
    });
    try {
        await expect(orders.getCandidateIds(filter, { signal: controller.signal, count: true })).rejects.toMatchObject({ name: 'AbortError' });
    } finally {
        cursor.mockRestore();
    }
    const retried = await orders.getCandidateIds(filter, { signal: new AbortController().signal, count: true });
    expect(retried.ids).toEqual(new Set(['1']));
});

it.each(['none', 'same group', 'other group'])('only continues the index cursor after cancellation for an active caller (shared: %s)', async (reader) => {
    const { table, orders } = await useTicketOrders(true, OrderStatus.Prepared);
    const controller = new AbortController();
    const filter = { status: { $eq: OrderStatus.Created } };
    const compile = orderIndexesInMemoryFilterCompilers.get('status');
    if (typeof compile !== 'function') {
        throw new Error('Missing status compiler');
    }
    const evaluated = vi.fn();
    orderIndexesInMemoryFilterCompilers.set('status', (...args) => {
        const matches = compile(...args)!;
        return (order) => {
            evaluated();
            return matches(order);
        };
    });
    const tokens = vi.spyOn(OrdersStore.prototype, 'getChangeToken').mockResolvedValue(await orders.getChangeToken());
    const indexRead = pause();
    const advance = IDBCursor.prototype.continue;
    const steps = vi.fn();
    const cursor = vi.spyOn(IDBCursor.prototype, 'continue').mockImplementation(function (this: IDBCursor, ...args) {
        if (this.source instanceof IDBIndex) {
            steps();
            if (!controller.signal.aborted) {
                this.source.objectStore.transaction.addEventListener('complete', indexRead.resume, { once: true });
                controller.abort();
            }
        }
        advance.apply(this, args);
    });
    onTestFinished(() => {
        orderIndexesInMemoryFilterCompilers.set('status', compile);
        tokens.mockRestore();
        cursor.mockRestore();
    });

    const other = { status: { $eq: OrderStatus.Prepared } };
    const cancelled = table.fetchGroupCount(filter, controller.signal);
    const shared = reader !== 'none';
    const active = shared ? table.fetchGroupCount(reader === 'same group' ? filter : other, new AbortController().signal) : undefined;
    const results = await Promise.allSettled([cancelled, active]);
    await indexRead.pending;
    expect(steps).toHaveBeenCalledTimes(shared ? 2 : 1);
    expect(evaluated).toHaveBeenCalledTimes(shared ? 2 : 0);
    expect(results[0]).toMatchObject({ status: 'rejected', reason: { name: 'AbortError' } });
    if (shared) {
        expect(results[1]).toEqual({ status: 'fulfilled', value: 1 });
    } else {
        // The interrupted cursor must not leave a partial index in the cache.
        expect(await table.fetchGroupCount(other, new AbortController().signal)).toBe(1);
        expect(steps).toHaveBeenCalledTimes(3);
    }
});

it('reuses the order count when only the tickets changed', async () => {
    const { table, manager, ticket, setTicketFilter, scan } = await useTicketOrders();
    const countAll = vi.spyOn(manager.orders, 'countAll');
    setTicketFilter('none');
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.length, 2);
    await expect.poll(() => table.totalCount).toBe(2);
    await scan(ticket, 'patched');
    await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
    await expect.poll(() => [table.totalCount, table.totalFilteredCount]).toEqual([2, 1]);
    expect(countAll).toHaveBeenCalledOnce();
});

it.each([
    { change: 'deletes an order', first: 'page', columns: true },
    { change: 'scans a ticket', first: 'page', columns: true },
    { change: 'deletes an order', first: 'count' },
    { change: 'deletes an order', first: 'page' },
    { change: 'scans a ticket', first: 'count' },
    { change: 'scans a ticket', first: 'page' },
])('rechecks a partial page when another tab $change after the $first finishes first (columns: $columns)', async ({ change, first, columns }) => {
    const { table, orders, order, counts, setTicketFilter, fetcher, ticket, manager } = await useTicketTable();
    await orders.putAll(Array.from({ length: 18 }, (_, i) => order(i + 3)));
    const delayed = pause();
    if (first === 'count') {
        const fetch = fetcher.fetch.bind(fetcher);
        vi.spyOn(fetcher, 'fetch').mockImplementationOnce(async (...args) => {
            await delayed.pending;
            return fetch(...args);
        });
    } else {
        const count = fetcher.fetchCount.bind(fetcher);
        vi.spyOn(fetcher, 'fetchCount').mockImplementation(async (...args) => {
            await delayed.pending;
            return count(...args);
        });
    }
    setTicketFilter('none');
    if (columns) {
        table.setSort([{ key: 'number', order: SortItemDirection.ASC }]);
        table.delayFetchUntil = null;
    }
    table.setVisible(0, 9);
    if (first === 'count') {
        await expect.poll(() => [table.totalCount, table.totalFilteredCount]).toEqual([20, 20]);
    } else {
        await waitForRows(table, () => table.objects.length, 10);
        expect(table.objects[0].id).toBe('1');
    }
    if (change === 'deletes an order') {
        await orders.delete('1');
    } else {
        const scanned = ticket.clone();
        scanned.scannedAt = new Date();
        await new WebshopTicketsStore({ database: manager.database }).putAll([scanned]);
    }
    delayed.resume();

    await waitForRows(table, () => table.objects.map(item => item.number), [2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    if (!columns) {
        await counts.requestGroupCount(OrderStatus.Created);
        expect(counts.groupCounts.get(OrderStatus.Created)).toBe(19);
    }
    await expect.poll(() => table.totalFilteredCount).toBe(19);
    await expect.poll(() => table.totalCount).toBe(change === 'deletes an order' ? 19 : 20);
    expect(table.nextRequest).not.toBeNull();
});

it.each(['reconnect', 'another store'])('recounts a partially loaded ticket filter when sorting after a scan from %s', async (source) => {
    const { table, orders, order, sync, ticket, scan, grouping, counts, setTicketFilter, manager } = await useTicketTable();
    await orders.putAll(Array.from({ length: 18 }, (_, i) => order(i + 3)));
    if (source === 'reconnect') {
        sync.mockRejectedValueOnce(new SimpleError({ code: 'network_error', message: 'Offline' }));
    }
    setTicketFilter('none');
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.length, 10);
    await expect.poll(() => table.totalFilteredCount).toBe(20);
    expect(table.nextRequest).not.toBeNull();

    if (source === 'reconnect') {
        sync.mockImplementationOnce(() => scan(ticket));
    } else {
        const scanned = ticket.clone();
        scanned.scannedAt = new Date();
        await new WebshopTicketsStore({ database: manager.database }).putAll([scanned]);
    }
    table.setSort([{ key: 'number', order: SortItemDirection.DESC }], grouping);
    table.delayFetchUntil = null;
    await table.fetchIfNeeded();
    await waitForRows(table, () => table.objects.map(item => item.number), [20, 19, 18, 17, 16, 15, 14, 13, 12, 11]);
    await counts.requestGroupCount(OrderStatus.Created);
    expect(counts.groupCounts.get(OrderStatus.Created)).toBe(19);
    await expect.poll(() => table.totalFilteredCount).toBe(19);
    expect(table.totalCount).toBe(20);
    expect(table.nextRequest).not.toBeNull();
    expect(sync).toHaveBeenCalledTimes(source === 'reconnect' ? 2 : 1);
});

it('only mails the matching orders when clicking the button before the first ticket page arrives', async () => {
    const { table, manager, preview, fetcher } = await useTicketOrders();
    preview.meta.ticketType = WebshopTicketType.SingleTicket;
    const platform = Platform.create({});
    platform.config.featureFlags.push('table-list-view');
    const builder = new OrderActionBuilder({
        webshopManager: manager, organizationManager: new OrganizationManager({} as SessionContext), platform, present: vi.fn(),
    });
    const delayed = pause();
    const fetch = fetcher.fetch.bind(fetcher);
    vi.spyOn(fetcher, 'fetch').mockImplementation(async (...args) => {
        const result = await fetch(...args);
        await delayed.pending;
        return result;
    });
    const number = new Column<PrivateOrderWithTickets, number | null>({ name: 'number', getValue: item => item.number });
    const view = render(ModernTableView<PrivateOrderWithTickets>, {
        props: {
            title: 'Bestellingen', columnConfigurationId: preview.id, tableObjectFetcher: table, allColumns: [number],
            actions: builder.getActions().filter(action => action.icon === 'send'),
            filterBuilders: getWebshopOrderUIFilterBuilders(preview),
            defaultFilter: { ticketScanStatus: { $in: ['none'] } },
        },
        global: {
            provide: {
                $context: { platform, organization: null },
                navigation_currentComponent: new ComponentWithProperties(ModernTableView<PrivateOrderWithTickets>, {}),
                reactive_navigation_present: vi.fn(),
            },
            config: { globalProperties: { $t: (globalThis as any).$t, $isIOS: false } as any },
            directives: { 'tooltip': {}, 'long-press': {} },
            stubs: { STNavigationBar: { template: '<nav><slot name="right" /></nav>' } },
        },
    });
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    const openMail = vi.spyOn(builder, 'openMail').mockResolvedValue();
    view.container.querySelector<HTMLButtonElement>('button.send')!.click();
    await expect.poll(() => openMail.mock.calls.length).toBe(1);
    expect(JSON.stringify(openMail.mock.calls[0][0].filter.filter)).toContain(JSON.stringify({ id: { $in: ['1', '2'] } }));
    delayed.resume();
    await waitForRows(table, () => table.objects.length, 2);
});

async function useRenderedOrders({ deletion = false, offline = true, partial = false } = {}) {
    const setup = await useTicketOrders(true, OrderStatus.Prepared);
    const { table, orders, preview, sync, scan, grouping, order } = setup;
    const third = order(3);
    if (deletion) {
        await orders.putAll([third]);
        await scan(TicketPrivate.create({ orderId: third.id, secret: 'ticket-3', index: 1, total: 1 }));
    }
    if (partial) {
        sync.mockImplementationOnce(async () => {
            await orders.putAll([order(1)]);
            throw new SimpleError({ code: 'network_error', message: 'Second page offline' });
        });
    } else if (offline) {
        sync.mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
    }
    preview.meta.ticketType = WebshopTicketType.SingleTicket;
    const number = new Column<PrivateOrderWithTickets, number | null>({ name: 'number', getValue: item => item.number });
    const view = render(ModernTableView<PrivateOrderWithTickets>, {
        props: {
            title: 'Bestellingen',
            columnConfigurationId: preview.id,
            tableObjectFetcher: table,
            allColumns: [number, grouping.column],
            listFields: [grouping.column],
            filterBuilders: getWebshopOrderUIFilterBuilders(preview),
            defaultFilter: { ticketScanStatus: { $in: ['none'] } },
        },
        slots: { 'list-row': ({ row }: { row: PrivateOrderWithTickets }) => [h('div', { style: 'height: 330px' }, row.id)] },
        global: {
            provide: {
                $context: { platform: { config: { featureFlags: ['table-list-view'] } }, organization: null },
                navigation_currentComponent: new ComponentWithProperties(ModernTableView<PrivateOrderWithTickets>, {}),
                reactive_navigation_present: vi.fn(),
            },
            config: { globalProperties: { $t: (globalThis as any).$t, $isIOS: false } as any },
            directives: { 'tooltip': {}, 'long-press': {} },
            stubs: { STNavigationBar: { template: '<nav><slot name="right" /></nav>' } },
        },
    });
    const viewport = view.container.querySelector('main')!;
    viewport.style.cssText = 'height: 400px; flex: none; overflow: auto';
    const title = () => viewport.querySelector('.title-suffix')?.textContent?.trim();
    const headings = () => Array.from(viewport.querySelectorAll('.st-table-group-header'), el => el.querySelector('.count')?.textContent?.trim());
    const rows = () => Array.from(viewport.querySelectorAll('[data-testid=table-row]'), el => el.textContent?.trim());
    const fetchGroupCount = vi.spyOn(table, 'fetchGroupCount');
    await expect.poll(() => !!viewport.querySelector('[data-testid=table-list]')).toBe(true);
    vi.mocked(useTableViewPreferences).mock.results.at(-1)!.value.setGrouping(grouping);
    await waitForRows(table, rows, ['1', '2']);
    await expect.poll(headings).toEqual(['1', undefined]);
    await expect.poll(title).toBe(deletion ? '2 van 3' : '2');
    expect(fetchGroupCount).toHaveBeenCalledOnce();
    expect(table.nextRequest).toBeNull();

    sync.mockClear();
    async function scrollToPrepared() {
        viewport.scrollTop = viewport.scrollHeight;
        await expect.poll(() => fetchGroupCount.mock.calls[1]?.[0]).toEqual({ status: { $eq: OrderStatus.Prepared } });
    }
    return { ...setup, third, viewport, title, rows, headings, scrollToPrepared };
}

it('reads cached rows after switching to columns during an offline search with the flag enabled', async () => {
    const { innerWidth, innerHeight } = window;
    await page.viewport(1100, 800);
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    const { table, sync, viewport, fetcher, orders, third } = await useRenderedOrders();
    vi.mocked(useTableViewPreferences).mock.results.at(-1)!.value.setMode('columns');
    await expect.poll(() => viewport.querySelector('[data-testid=table-list]')).toBeNull();
    await waitForRows(table, () => table.objects.length, 2);
    await expect.poll(() => table.totalCount).toBe(2);
    await orders.putAll([third]);
    const pending = pause();
    sync.mockClear().mockImplementation(() => pending.pending);
    try {
        fetcher.prepareOnlineRetry!();
        table.setFilter(null);
        table.delayFetchUntil = null;
        const read = table.fetchIfNeeded();
        await expect.poll(() => sync.mock.calls.length).toBeGreaterThan(0);
        await waitForRows(table, () => table.objects.length, 3);
        await expect.poll(() => table.totalCount).toBe(3);
        await read;
    } finally {
        pending.resume();
    }
});

it('reloads a fully loaded list when another store moves the last order out of an uncounted group', async () => {
    const { table, orders, order, sync, viewport, title, rows, headings, scrollToPrepared } = await useRenderedOrders();
    // This store shares IndexedDB with the manager but sends no local events.
    await orders.putAll([order(2, OrderStatus.Created)]);
    sync.mockResolvedValue();
    await scrollToPrepared();
    await waitForRows(table, () => table.objects.map(item => item.status), [OrderStatus.Created, OrderStatus.Created]);
    viewport.scrollTop = 0;
    await expect.poll(headings).toEqual(['2']);
    expect(title()).toBe('2');
    expect(rows()).toEqual(['1', '2']);
    expect(table.nextRequest).toBeNull();
});

it.each(['ticket', 'patch'])('removes the last unscanned order in an uncounted group after another store writes a %s', async (source) => {
    const { table, manager, other, sync, viewport, title, rows, headings, scrollToPrepared } = await useRenderedOrders();
    const database = manager.database;
    const scan = TicketPrivate.patch({ id: other.id, secret: other.secret, scannedAt: new Date() });
    if (source === 'ticket') {
        await new WebshopTicketsStore({ database }).putAll([other.patch(scan)]);
    } else {
        await new WebshopTicketPatchesStore({ database }).putAll([scan]);
    }

    sync.mockResolvedValue();
    await scrollToPrepared();
    await waitForRows(table, rows, ['1']);
    viewport.scrollTop = 0;
    await expect.poll(headings).toEqual(['1']);
    await expect.poll(title).toBe('1 van 2');
    expect(table.nextRequest).toBeNull();
});

it('retries immediately when clicking the offline icon after a partial first download', async () => {
    const { table, sync, viewport, receiveOrders, third, title, rows } = await useRenderedOrders({ partial: true });
    sync.mockImplementationOnce(() => receiveOrders([third]));
    viewport.querySelector<HTMLButtonElement>('[data-testid=offline-icon]')!.click();
    await expect.poll(() => sync.mock.calls.length).toBe(1);
    await expect.poll(title).toBe('3');
    await waitForRows(table, rows, ['1', '3', '2']);
    expect(viewport.querySelector('[data-testid=offline-icon]')).toBeNull();
});

it('recounts a partial download when searching cancels the group count that started the reconnect', async () => {
    const { manager, sync, table, third, viewport, rows, title, scrollToPrepared } = await useRenderedOrders();
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5_000);
    onTestFinished(() => now.mockRestore());
    third.data.customer.firstName = 'Sam';
    const page = pause();
    vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
    const download = vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementation(async ({ onResultsReceived }) => {
        await page.pending;
        await onResultsReceived([third]);
        throw new SimpleError({ code: 'network_error', message: 'Second page offline' });
    });
    sync.mockImplementation(WebshopManager.prototype.syncAll.bind(manager));
    await scrollToPrepared();
    await expect.poll(() => download.mock.calls.length).toBe(1);
    now.mockRestore();
    const search = viewport.querySelector<HTMLInputElement>('[data-testid=search-input]')!;
    search.value = 'Anne';
    search.dispatchEvent(new Event('input'));
    await expect.poll(() => table.searchQuery).toBe('Anne');
    page.resume();
    await expect.poll(() => manager.syncState).toBeNull();
    await waitForRows(table, () => table.objects.map(item => item.id), ['1', '2']);
    await waitForRows(table, rows, ['1', '2']);
    await expect.poll(title).toBe('2 van 3');
    expect(download).toHaveBeenCalledOnce();
});

it.each([
    { offline: true, slow: false },
    { offline: false, slow: false },
    { offline: true, slow: true },
    { offline: false, slow: true },
])('limits repeated order pages when the next page fails before any fetched event (offline: $offline, slow: $slow)', async ({ offline, slow }) => {
    const { manager, sync, table, order, rows, title, viewport, headings, scrollToPrepared } = await useRenderedOrders({ offline });
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5_001);
    onTestFinished(() => now.mockRestore());
    if (slow) {
        const sort = manager.orders.sortGroupedIds.bind(manager.orders);
        vi.spyOn(manager.orders, 'sortGroupedIds').mockImplementation(async (...args) => {
            const page = await sort(...args);
            if (!args[2]) {
                now.mockReturnValue(Date.now() + 5_001);
            }
            return page;
        });
    }
    const api = manager.orders.apiClient;
    const page = offline ? [order(2, OrderStatus.Completed)] : [order(3, OrderStatus.Prepared)];
    const fetched = vi.fn();
    manager.orders.eventBus.addListener(fetched, 'fetched', fetched);
    onTestFinished(() => manager.orders.eventBus.removeListener(fetched));
    vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
    const storage = pause();
    const putAll = OrdersStore.prototype.putAll;
    const write = vi.spyOn(OrdersStore.prototype, 'putAll').mockImplementationOnce(async function (this: OrdersStore, ...args) {
        await storage.pending;
        await putAll.apply(this, args);
    });
    onTestFinished(() => write.mockRestore());
    const download = vi.spyOn(api, 'getAllUpdated').mockImplementation(async ({ onResultsReceived }) => {
        // Stop replaying after three attempts even if a replacement heading restarts the sync.
        if (download.mock.calls.length <= 3) {
            await onResultsReceived(page);
        }
        throw new SimpleError({ code: 'network_error', message: 'Second page offline' });
    });
    sync.mockImplementation(WebshopManager.prototype.syncAll.bind(manager));
    await scrollToPrepared();
    await expect.poll(() => write.mock.calls.length).toBe(1);
    expect(download.mock.settledResults[0].type).toBe('rejected');
    if (!offline) {
        // The group count has already returned from the old cache before the write commits.
        await expect.poll(() => headings()[1]).toBe('1');
        expect(title()).toBe('2');
    }
    const waitingForStorage = manager.syncState?.orders.isRunning;
    storage.resume();
    expect(waitingForStorage).toBe(true);
    if (offline) {
        await waitForRows(table, () => table.objects[1]?.status, OrderStatus.Completed);
    } else {
        await expect.poll(() => [table.totalCount, table.totalFilteredCount]).toEqual([3, 3]);
        await expect.poll(title).toBe('3');
    }
    viewport.scrollTop = 0;
    await waitForRows(table, rows, offline ? ['1', '2'] : ['1', '2', '3']);
    viewport.querySelectorAll('.st-table-group-header')[1].scrollIntoView({ block: 'start' });
    await expect.poll(() => headings()[1]).toBe(offline ? '1' : '2');
    viewport.scrollTop = 0;
    await expect.poll(headings).toEqual(['1', offline ? '1' : '2']);
    expect(rows()).toEqual(offline ? ['1', '2'] : ['1', '2', '3']);
    expect(title()).toBe(offline ? '2' : '3');
    expect(table.objectFetcher.isOffline).toBe(true);
    expect(fetched).not.toHaveBeenCalled();
    expect(download).toHaveBeenCalledOnce();
});

it.each([false, true, 'expired', 'reactive'] as const)('refreshes ticket filters once after an external download (partial: %s)', async (partial) => {
    const { manager, table, ticket, other, request, setTicketFilter, sync, counts, scan } = await useTicketTable();
    setTicketFilter('none');
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.length, 2);
    const reset = vi.spyOn(table, 'reset');
    sync.mockClear();
    if (partial === 'expired') {
        const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5_001);
        onTestFinished(() => now.mockRestore());
        sync.mockImplementationOnce(async () => scan(other));
    }
    const changed = [ticket, other].map((item) => {
        const scanned = item.clone();
        scanned.scannedAt = new Date();
        return scanned;
    });
    const pages = vi.fn();
    manager.tickets.eventBus.addListener(pages, 'fetched', pages);
    onTestFinished(() => manager.tickets.eventBus.removeListener(pages));
    request.mockImplementation(async ({ path }) => {
        if (path.endsWith('/count')) {
            return { data: { count: 2 } };
        }
        const item = changed.shift();
        if (!item) {
            if (partial === true) {
                throw new SimpleError({ code: 'network_error', message: 'Third page offline' });
            }
            return { data: { results: [], next: null } };
        }
        return { data: { results: [item], next: new LimitedFilteredRequest({ limit: 1, pageFilter: { id: item.orderId } }) } };
    });
    const download = partial === 'reactive'
        ? reactive(manager).tickets.fetchAllUpdated()
        : manager.tickets.fetchAllUpdated();
    if (partial === true) {
        await expect(download).rejects.toThrow('Third page offline');
    } else {
        await download;
    }
    expect(pages).toHaveBeenCalledTimes(2);
    await expect.poll(() => table.totalFilteredCount).toBe(0);
    expect(table.objects).toEqual([]);
    await counts.requestGroupCount(OrderStatus.Created);
    expect(counts.groupCounts.get(OrderStatus.Created)).toBe(0);
    expect(sync).not.toHaveBeenCalled();
    expect(reset).toHaveBeenCalledOnce();
});

it('clears the offline icon after a local scan starts a successful reconnect without new orders', async () => {
    const { viewport, rows, sync, scan, ticket, table } = await useRenderedOrders();
    const icon = () => viewport.querySelector('[data-testid=offline-icon]');
    expect(icon()).not.toBeNull();
    const download = pause();
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5_001);
    onTestFinished(() => now.mockRestore());
    sync.mockImplementationOnce(async () => download.pending);
    try {
        await scan(ticket, 'patched');
        await waitForRows(table, rows, ['2']);
        expect(icon()).not.toBeNull();
    } finally {
        download.resume();
    }
    await expect.poll(() => table.objectFetcher.isOffline).toBe(false);
    await expect.poll(icon).toBeNull();
});

it('retries automatically when a scan removes the last local match and reconnecting fails', async () => {
    const { table, ticket, other, sync, scan, setTicketFilter, order, receiveOrders, manager } = await useTicketOrders();
    await scan(other);
    sync.mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
    setTicketFilter('none');
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['1']);
    const download = pause();
    sync.mockImplementationOnce(async () => {
        await download.pending;
        throw new SimpleError({ code: 'network_error', message: 'Still offline' });
    });
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
        await vi.advanceTimersByTimeAsync(5_001);
        await scan(ticket, 'patched');
        await vi.waitFor(() => expect(table.totalFilteredCount).toBe(0));
        await vi.waitFor(() => expect(table.fetchingData).toBe(false));
        expect(table.objects).toEqual([]);
        expect(table.retryCount).toBe(0);
        download.resume();
        await vi.waitFor(() => expect(table.retryCount).toBe(1));
        sync.mockImplementationOnce(async () => {
            await new WebshopTicketsStore({ database: manager.database }).putAll([TicketPrivate.create({
                orderId: '3', secret: 'ticket-3', index: 1, total: 1,
            })]);
            await receiveOrders([order(3)]);
        });
        await vi.advanceTimersByTimeAsync(5_000);
        await vi.waitFor(() => expect(table.objects.map(item => item.id)).toEqual(['3']));
        expect(table.objectFetcher.isOffline).toBe(false);
    } finally {
        download.resume();
        table.cancelRetry();
        vi.useRealTimers();
    }
});

it.each(['count', 'page'])('waits for one refresh after a filter change during two ticket pages (delayed %s)', async (step) => {
    const { table, sync, ticket, other, fetcher, scan, grouping, setTicketFilter } = await useTicketOrders();
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    await waitForRows(table, () => table.objects.length, 2);
    const download = pause();
    const pauses = [pause(), pause()];
    const started = vi.fn();
    const stale = vi.fn();
    const fetch = fetcher.fetch.bind(fetcher);
    const count = fetcher.fetchCount.bind(fetcher);
    const delay = async () => {
        const current = pauses[started.mock.calls.length];
        started();
        await current?.pending;
    };
    vi.spyOn(fetcher, 'fetch').mockImplementation(async (...args) => {
        const page = await fetch(...args);
        const validate = page.isCurrent!;
        page.isCurrent = async () => {
            const valid = await validate();
            if (!valid) {
                stale();
            }
            return valid;
        };
        if (step === 'page') {
            await delay();
        }
        return page;
    });
    vi.spyOn(fetcher, 'fetchCount').mockImplementation(async (...args) => {
        const result = await count(...args);
        if (step === 'count' && JSON.stringify(args[0].filter)?.includes('ticketScanStatus')) {
            await delay();
        }
        return result;
    });
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5_001);
    onTestFinished(() => now.mockRestore());
    sync.mockImplementationOnce(async () => download.pending);
    setTicketFilter('none');
    const reset = vi.spyOn(table, 'reset');
    try {
        const page = table.fetchIfNeeded();
        await expect.poll(() => started.mock.calls.length).toBe(1);
        if (step === 'count') {
            await waitForRows(table, () => table.objects.length, 2);
        }
        await scan(ticket);
        pauses[0].resume();
        await page;
        await expect.poll(() => stale.mock.calls.length).toBeGreaterThan(0);
        if (reset.mock.calls.length) {
            await expect.poll(() => started.mock.calls.length).toBe(2);
        }
        await scan(other);
        pauses[1].resume();
        if (reset.mock.calls.length) {
            await expect.poll(() => table.errorState).toBeTruthy();
        }
        expect.soft(reset).not.toHaveBeenCalled();
    } finally {
        for (const hold of pauses) {
            hold.resume();
        }
        download.resume();
    }
    await expect.poll(() => table.totalFilteredCount).toBe(0);
    expect(table.objects).toEqual([]);
    expect(table.errorState).toBeNull();
    expect(reset).toHaveBeenCalledOnce();
});

it.each([false, true, 'scan first', 'order update'] as const)('applies a local scan before downloading completes (offline: %s)', async (offline) => {
    const { table, counts, sync, ticket, scan, fetcher, setTicketFilter, receiveOrders, order } = await useTicketTable(true, OrderStatus.Prepared);
    setTicketFilter('none');
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.length, 2);
    if (offline) {
        fetcher.isOffline = true;
    }
    const started = pause();
    const download = pause();
    sync.mockImplementationOnce(async () => {
        started.resume();
        await download.pending;
    });
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5_001);
    onTestFinished(() => now.mockRestore());
    const reconnect = offline === 'scan first' ? undefined : fetcher.fetchCount(new CountFilteredRequest({ filter: table.filter }));
    try {
        if (reconnect) {
            await started.pending;
        }
        await scan(ticket, 'patched');
        await started.pending;
        await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
        const heading = counts.requestGroupCount(OrderStatus.Prepared);
        await expect.poll(() => counts.groupCounts.get(OrderStatus.Prepared)).toBe(1);
        await heading;
        if (offline === 'order update') {
            await receiveOrders([order(2, OrderStatus.Prepared)]);
            await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
            await counts.requestGroupCount(OrderStatus.Prepared);
            expect(counts.groupCounts.get(OrderStatus.Prepared)).toBe(1);
        }
        await scan(ticket);
        expect(table.objects.map(item => item.id)).toEqual(['2']);
        expect(counts.groupCounts.get(OrderStatus.Prepared)).toBe(1);
    } finally {
        download.resume();
        await reconnect;
        await expect.poll(() => fetcher.isOffline).toBe(false);
    }
});

it('releases pending headings when removing the ticket filter between pages', async () => {
    const { table, counts, sync, ticket, scan, fetcher, setTicketFilter } = await useTicketTable(true, OrderStatus.Prepared);
    setTicketFilter('none');
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.length, 2);
    const first = pause();
    const second = pause();
    sync.mockImplementationOnce(async () => {
        await scan(ticket);
        first.resume();
        await second.pending;
    });
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5_001);
    onTestFinished(() => now.mockRestore());
    await fetcher.fetchCount(new CountFilteredRequest({ filter: table.filter }));
    await first.pending;
    try {
        table.setFilter(null);
        table.delayFetchUntil = null;
        await table.fetchIfNeeded();
        await waitForRows(table, () => table.objects.length, 2);
        await counts.requestGroupCount(OrderStatus.Created);
        expect(counts.groupCounts.get(OrderStatus.Created)).toBe(1);
    } finally {
        second.resume();
    }
});

it.each(['close', 'failure'])('reports only unexpected errors from a visible group background sync (%s)', async (result) => {
    const { table, manager, counts, sync, setTicketFilter } = await useTicketTable();
    setTicketFilter('none');
    table.setVisible(0, 9);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5_001);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    onTestFinished(() => {
        now.mockRestore();
        log.mockRestore();
    });
    const pending = pause();
    const failure = new Error('Unexpected sync failure');
    sync.mockImplementationOnce(async () => {
        await pending.pending;
        throw failure;
    });
    await counts.requestGroupCount(OrderStatus.Created);
    expect(counts.groupCounts.get(OrderStatus.Created)).toBe(2);
    expect(sync).toHaveBeenCalledTimes(2);
    if (result === 'close') {
        table.destroy();
        manager.closeDatabase();
    }
    pending.resume();
    if (result === 'failure') {
        await expect.poll(() => log.mock.calls).toContainEqual([failure]);
    } else {
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(log).not.toHaveBeenCalled();
    }
});

it.each([false, true])('refreshes only once for multiple ticket pages during a background sync (partial: %s)', async (partial) => {
    const { table, manager, counts, sync, ticket, other, scan, fetcher, setTicketFilter } = await useTicketTable(true, OrderStatus.Prepared);
    setTicketFilter('none');
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.length, 2);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    const reset = vi.spyOn(table, 'reset');
    const first = pause();
    const second = pause();
    sync.mockImplementationOnce(async () => {
        await scan(ticket);
        first.resume();
        await second.pending;
        if (partial) {
            throw new SimpleError({ code: 'network_error', message: 'Second page offline' });
        }
        await scan(other);
    });
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5_001);
    onTestFinished(() => now.mockRestore());
    await fetcher.fetchCount(new CountFilteredRequest({ filter: table.filter }));
    await first.pending;
    try {
        const count = vi.spyOn(table, 'fetchGroupCount');
        await counts.requestGroupCount(OrderStatus.Created);
        expect.soft(count).not.toHaveBeenCalled();
        expect.soft(counts.groupCounts.get(OrderStatus.Created)).toBeNull();
        expect(table.objects.map(item => item.id)).toEqual(['1', '2']);
        expect(table.totalFilteredCount).toBe(2);
        expect.soft(reset).not.toHaveBeenCalled();
    } finally {
        second.resume();
    }
    await expect.poll(() => table.totalFilteredCount).toBe(partial ? 1 : 0);
    await waitForRows(table, () => table.objects.map(item => item.id), partial ? ['2'] : []);
    await counts.requestGroupCount(OrderStatus.Created);
    expect(counts.groupCounts.get(OrderStatus.Created)).toBe(0);
    expect(reset).toHaveBeenCalledOnce();
    expect(manager.syncSignal.aborted).toBe(false);
});

it('waits for the ticket write and fetched listeners when the next ticket page fails immediately', async () => {
    const { table, manager, sync, ticket, request, rows, title, headings, scrollToPrepared } = await useRenderedOrders();
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5_000);
    onTestFinished(() => now.mockRestore());
    const scanned = ticket.clone();
    scanned.scannedAt = new Date();
    const storage = pause();
    const listener = pause();
    const putAll = WebshopTicketsStore.prototype.putAll;
    const write = vi.spyOn(WebshopTicketsStore.prototype, 'putAll').mockImplementationOnce(async function (this: WebshopTicketsStore, ...args) {
        await storage.pending;
        return putAll.call(this, ...args);
    });
    onTestFinished(() => write.mockRestore());
    const fetched = vi.fn(() => listener.pending);
    manager.tickets.eventBus.addListener(fetched, 'fetched', fetched);
    onTestFinished(() => manager.tickets.eventBus.removeListener(fetched));
    vi.spyOn(manager.orders, 'fetchAllUpdated').mockResolvedValue();
    const secondPage = vi.fn().mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Second page offline' }));
    request.mockImplementation(({ path }: { path: string }) => {
        if (path.endsWith('/count')) {
            return { data: { count: 2 } };
        }
        return write.mock.calls.length ? secondPage() : { data: { results: [scanned], next: new LimitedFilteredRequest({ limit: 1 }) } };
    });
    sync.mockImplementation(WebshopManager.prototype.syncAll.bind(manager));
    await scrollToPrepared();
    await expect.poll(() => secondPage.mock.settledResults[0]?.type).toBe('rejected');
    const waitingForStorage = manager.syncState?.tickets.isRunning;
    storage.resume();
    await expect.poll(() => fetched.mock.calls.length).toBe(1);
    const waitingForListener = manager.syncState?.tickets.isRunning;
    listener.resume();
    await expect.poll(() => manager.syncState).toBeNull();
    expect(waitingForStorage).toBe(true);
    expect(waitingForListener).toBe(true);
    await waitForRows(table, rows, ['2']);
    await expect.poll(title).toBe('1 van 2');
    await expect.poll(headings).toEqual(['1']);
    expect(sync).toHaveBeenCalledOnce();
});

it.each([
    { code: 'network_error', offline: true },
    { code: 'loading_failed', offline: false },
    { code: 'loading_failed', offline: true },
    { code: 'loading_failed', offline: true, slow: true },
    { code: 'http_status_error', offline: true },
    { code: 'internal_error', offline: true },
    { code: 'SHUTDOWN', offline: true },
])('stabilizes after scrolling triggers repeated tickets and failed order downloads ($code, offline: $offline, slow: $slow)', async ({ code, offline, slow }) => {
    const { manager, sync, ticket, table, title, rows, headings, scrollToPrepared, fetcher } = await useRenderedOrders({ offline });
    const first = await fetcher.fetch(new LimitedFilteredRequest({
        filter: table.filter, sort: fetcher.extendSort!([...table.sort]), limit: 1,
    }));
    expect(first.results.map(row => row.id)).toEqual(['1']);
    expect(first.next).toBeDefined();
    sync.mockClear();
    const pending = pause();
    const started = pause();
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5_001);
    onTestFinished(() => now.mockRestore());
    if (slow) {
        const sort = manager.orders.sortGroupedIds.bind(manager.orders);
        vi.spyOn(manager.orders, 'sortGroupedIds').mockImplementation(async (...args) => {
            const page = await sort(...args);
            if (!args[2]) {
                now.mockReturnValue(Date.now() + 5_001);
            }
            return page;
        });
    }
    const tickets = new WebshopTicketsStore({ database: manager.database });
    const scanned = ticket.clone();
    scanned.scannedAt = new Date();
    const download = vi.spyOn(manager.tickets, 'fetchAllUpdated').mockImplementation(async () => {
        // Bound the loop in case every replacement heading starts another sync.
        if (download.mock.calls.length <= 3) {
            await tickets.putAll([scanned]);
            await manager.tickets.eventBus.sendEvent('fetched', [scanned]);
        }
    });
    vi.spyOn(manager.orders, 'fetchAllUpdated').mockImplementation(async () => {
        started.resume();
        await pending.pending;
        if (code === 'internal_error' || code === 'SHUTDOWN') {
            throw SimpleErrors.decode(new ObjectData({
                errors: [{ id: crypto.randomUUID(), code, message: 'Temporary server error' }],
            }, { version: Version, medium: EncodeMedium.Network }));
        }
        if (code === 'http_status_error') {
            throw new SimpleError({ code, statusCode: 503, message: '<html>Service unavailable</html>' });
        }
        throw new SimpleError({ code, message: 'Failed to load orders' });
    });
    sync.mockImplementation(WebshopManager.prototype.syncAll.bind(manager));

    await scrollToPrepared();
    await started.pending;
    const continuation = fetcher.fetch(first.next!);
    pending.resume();
    await expect.soft(continuation).resolves.toMatchObject({ results: [{ id: '2' }] });
    await waitForRows(table, rows, ['2']);
    await expect.poll(title).toBe('1 van 2');
    await expect.poll(headings).toEqual(['1']);
    expect(table.errorState).toBeNull();
    expect(table.objectFetcher.isOffline).toBe(offline);
    expect(download).toHaveBeenCalledOnce();

    // A later retry can receive the same ticket again and must also settle.
    now.mockReturnValue(Date.now() + 5_001);
    table.reset(true, true);
    await expect.poll(() => download.mock.calls.length).toBe(2);
    await expect.poll(headings).toEqual(['1']);
    expect(rows()).toEqual(['2']);
    expect(title()).toBe('1 van 2');
    expect(sync).toHaveBeenCalledTimes(2);
    expect(table.errorState).toBeNull();
});

it.each(['tickets first', 'orders first', 'deletion outside the filter'])('refreshes the displayed orders and totals when scrolling to an uncounted group reconnects (%s)', async (change) => {
    const deletion = change === 'deletion outside the filter';
    const { table, sync, manager, ticket, scan, receiveOrders, third, order, scrollToPrepared, viewport, title, rows, headings } = await useRenderedOrders({ deletion });
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5_000);
    onTestFinished(() => now.mockRestore());
    sync.mockImplementationOnce(async () => {
        if (deletion) {
            await manager.orders.deleteFromDatabase([third]);
        } else if (change === 'tickets first') {
            await scan(ticket);
            await receiveOrders([third, order(4)]);
        } else {
            await receiveOrders([third, order(4)]);
            await scan(ticket);
        }
    });
    await scrollToPrepared();
    await expect.poll(title).toBe(deletion ? '2' : '3 van 4');
    await waitForRows(table, rows, deletion ? ['1', '2'] : ['3', '4', '2']);
    viewport.scrollTop = viewport.scrollHeight;
    await expect.poll(() => headings()[1]).toBe('1');
    viewport.scrollTop = 0;
    await expect.poll(headings).toEqual(deletion ? ['1', '1'] : ['2', '1']);
});

it.each([false, true])('keeps the selection consistent when a scan changes a partially loaded ticket filter (grouped: %s)', async (grouped) => {
    const { table, selection, orders, preview, ticket, setTicketFilter, scan } = await useTicketTable();
    await orders.putAll([PrivateOrder.create({ id: '3', number: 3, status: OrderStatus.Created, webshopId: preview.id })]);
    setTicketFilter('none', grouped);
    table.minimumLimit = 1;
    table.setVisible(0, 0);
    await waitForRows(table, () => table.objects.map(item => item.id), ['1']);
    await expect.poll(() => table.totalFilteredCount).toBe(3);
    const selected = table.objects[0];
    const row = new VisibleRow<PrivateOrderWithTickets>();
    row.currentIndex = 0;
    row.value = selected;
    selection.toggleRow(row);
    expect(selection.getExpectedSelectionLength()).toBe(1);

    await scan(ticket);
    await expect.poll(() => table.fetchingData).toBe(false);
    const handler = vi.fn();
    const action = new InMemoryTableAction<PrivateOrderWithTickets>({ handler, allowAutoSelectAll: false });
    await action.handle(selection.buildSelectionObject());
    expect(handler).not.toHaveBeenCalled();
    await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
});

it.each([
    { source: 'fetched', enabled: true },
    { source: 'fetched', enabled: false },
    { source: 'patched', enabled: true },
    { source: 'patched', enabled: false },
] as const)('updates every instance of an order from overlapping pages on a $source scan (list enabled: $enabled)', async ({ source, enabled }) => {
    const { table, ticket, scan, sync } = await useTicketTable(enabled);
    if (source === 'patched') {
        sync.mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
    }
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }]);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.length, 2);
    const first = table.objects[0];
    const duplicate = first.clone();
    table.objects.push(duplicate);

    await scan(ticket, source);
    expect(table.objects.map(order => order.ticketScanStatus)).toEqual(['all', 'none', 'all']);
    expect(first.ticketScannedAt).toEqual(duplicate.ticketScannedAt);
});

it('indexes loaded orders once and updates every overlapping instance before resetting', async () => {
    const { table, order, fetcher } = await useTicketOrders();
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }]);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.length, 2);
    const first = table.objects[0];
    const duplicate = first.clone();
    table.objects.push(duplicate);
    const readId = vi.fn(() => '2');
    Object.defineProperty(table.objects[1], 'id', { get: readId });
    // The reset builds its own reference cache. Only measure the lookup before it.
    vi.spyOn(table, 'reset').mockImplementationOnce(() => undefined);

    fetcher.onOrdersChanged(table, [order(3), order(4), order(1, OrderStatus.Completed)]);
    expect(first.status).toBe(OrderStatus.Completed);
    expect(duplicate.status).toBe(OrderStatus.Completed);
    expect(first.tickets).toHaveLength(1);
    expect(duplicate.tickets).toHaveLength(1);
    expect(readId).toHaveBeenCalledOnce();
});

it('indexes a bulk scan once and applies the matching patches to overlapping orders in sequence', async () => {
    const { table, fetcher, ticket, other } = await useTicketOrders();
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }]);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.length, 2);
    table.objects.push(table.objects[0].clone());

    const unrelated = TicketPrivate.patch({ id: 'outside', secret: 'outside', scannedAt: new Date() });
    const readId = vi.fn(() => 'outside');
    Object.defineProperty(unrelated, 'id', { get: readId });
    const scannedAt = new Date();
    fetcher.onNewTicketPatches(table, [
        unrelated,
        TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt }),
        TicketPrivate.patch({ id: other.id, secret: other.secret, scannedAt }),
        TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedBy: 'Anne' }),
    ]);

    expect(table.objects.map(item => item.ticketScannedAt)).toEqual([scannedAt, scannedAt, scannedAt]);
    expect(table.objects.map(item => item.tickets[0].scannedBy)).toEqual(['Anne', null, 'Anne']);
    expect(readId).toHaveBeenCalledOnce();
});

it.each(['fetched', 'patched'] as const)('includes an initially excluded order when a %s scan makes it match', async (source) => {
    const { table, counts, ticket, other, setTicketFilter, scan } = await useTicketTable();
    await scan(other);
    setTicketFilter('all');
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
    await expect.poll(() => table.totalFilteredCount).toBe(1);
    await counts.requestGroupCount(OrderStatus.Created);
    expect(counts.groupCounts.get(OrderStatus.Created)).toBe(1);

    await scan(ticket, source);

    await counts.requestGroupCount(OrderStatus.Created);
    expect(counts.groupCounts.get(OrderStatus.Created)).toBe(2);
    await waitForRows(table, () => table.objects.map(item => item.id), ['1', '2']);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    expect(table.totalCount).toBe(2);
});

it.each(['fetched', 'patched'] as const)('discards an in-flight group count when a %s scan changes the ticket filter results', async (source) => {
    const { table, counts, ticket, setTicketFilter, scan } = await useTicketTable();
    setTicketFilter('none');
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.map(item => item.id), ['1', '2']);
    await expect.poll(() => table.totalFilteredCount).toBe(2);

    // Hold the real result until the replacement count has already arrived.
    const fetchGroupCount = table.fetchGroupCount.bind(table);
    let release!: () => void;
    let beforeScan: number | undefined;
    vi.spyOn(table, 'fetchGroupCount').mockImplementationOnce(async (filter, signal) => {
        const count = await fetchGroupCount(filter, signal);
        beforeScan = count;
        await new Promise<void>((resolve) => {
            release = resolve;
        });
        return count;
    });
    const pending = counts.requestGroupCount(OrderStatus.Created);
    await expect.poll(() => beforeScan).toBe(2);

    await scan(ticket, source);

    await counts.requestGroupCount(OrderStatus.Created);
    release();
    await pending;
    expect(counts.groupCounts.get(OrderStatus.Created)).toBe(1);
    await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
    await expect.poll(() => table.totalFilteredCount).toBe(1);
    expect(table.totalCount).toBe(2);
});

it.each([
    { source: 'patched', enabled: false, continuation: false },
    { source: 'fetched', enabled: false, continuation: false },
    { source: 'patched', enabled: true, continuation: false },
    { source: 'fetched', enabled: true, continuation: false },
    { source: 'patched', enabled: true, continuation: true },
    { source: 'fetched', enabled: false, continuation: true },
] as const)('shows a $source scan received before publishing an unfiltered page (list enabled: $enabled, continuation: $continuation)', async ({ source, enabled, continuation }) => {
    const { manager, ticket, other, table, scan } = await useTicketOrders(enabled);
    table.minimumLimit = 1;
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }]);
    table.delayFetchUntil = null;
    if (continuation) {
        table.setVisible(0, 0);
        await waitForRows(table, () => table.objects.length, 1);
    }
    const first = table.objects[0];
    const read = pause();
    const publish = pause();
    const stream = manager.streamOrdersWithPatchedTickets.bind(manager);
    vi.spyOn(manager, 'streamOrdersWithPatchedTickets').mockImplementation(async (options) => {
        const result = await stream(options);
        if (options.withTickets !== false) {
            read.resume();
            await publish.pending;
        }
        return result;
    });
    table.setVisible(0, 9);
    try {
        await read.pending;
        expect(table.objects).toHaveLength(continuation ? 1 : 0);
        await scan(continuation ? other : ticket, source);
    } finally {
        publish.resume();
    }
    await waitForRows(table, () => table.objects.length, 2);
    expect(table.objects.map(order => order.ticketScanStatus)).toEqual(continuation ? ['none', 'all'] : ['all', 'none']);
    if (continuation) {
        expect(table.objects[0]).toBe(first);
    }
});

it.each([false, true])('recovers an empty offline page after sorting columns (switched back: %s)', async (switchBack) => {
    const { table, sync, orders, order, grouping, fetcher } = await useTicketOrders(switchBack);
    const sort = [{ key: 'number', order: SortItemDirection.ASC }];
    if (switchBack) {
        table.setSort(sort, grouping);
    }
    table.setSort(sort);
    await orders.clear();
    sync.mockRejectedValueOnce(new SimpleError({ code: 'network_error', message: 'Offline' }));
    table.currentEndIndex = 9;
    table.delayFetchUntil = null;
    await expect(table.fetchIfNeeded()).rejects.toMatchObject({ code: 'network_error' });
    await expect.poll(() => table.totalFilteredCount).toBe(0);
    sync.mockImplementationOnce(async () => {
        await orders.putAll([order(1), order(2)]);
    });
    fetcher.prepareOnlineRetry!();
    table.setSort([{ key: 'number', order: SortItemDirection.DESC }]);
    await waitForRows(table, () => table.objects.map(item => item.id), ['2', '1']);
    expect(sync).toHaveBeenCalledTimes(2);
    await expect.poll(() => table.totalCount).toBe(2);
});

it('refreshes the online column total after switching back and searching across tabs', async () => {
    const { innerWidth, innerHeight } = window;
    await page.viewport(1100, 800);
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    const { table, viewport, orders, third, title } = await useRenderedOrders({ offline: false });
    vi.mocked(useTableViewPreferences).mock.results.at(-1)!.value.setMode('columns');
    await expect.poll(() => viewport.querySelector('[data-testid=table-list]')).toBeNull();
    await waitForRows(table, () => table.objects.length, 2);
    await expect.poll(() => table.totalCount).toBe(2);
    await orders.putAll([third]);
    table.setSearchQuery('Anne');
    table.delayFetchUntil = null;
    await table.fetchIfNeeded();
    await waitForRows(table, () => table.objects.length, 3);
    await expect.poll(() => table.totalCount).toBe(3);
    await expect.poll(title).toBe('3');
});

it.each([false, true])('hides cached orders when a column search loses access (switched back: %s)', async (switchBack) => {
    const { table, manager, sync, grouping } = await useTicketOrders(switchBack);
    const sort = [{ key: 'number', order: SortItemDirection.ASC }];
    const offline = new SimpleError({ code: 'network_error', message: 'Offline' });
    const denied = new SimpleError({ code: 'permission_denied', statusCode: 403, message: 'Access denied' });
    sync.mockRejectedValueOnce(offline);
    table.setSort(sort, switchBack ? grouping : null);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.length, 2);

    const response = pause();
    sync.mockImplementationOnce(async () => {
        await response.pending;
        throw denied;
    });
    table.setSort(sort);
    table.setSearchQuery('Anne');
    table.delayFetchUntil = null;
    await table.fetchIfNeeded();
    expect(table.objects).toHaveLength(2);
    response.resume();
    await expect.poll(() => table.errorState?.message).toBe(denied.message);
    expect(table.objects).toEqual([]);
    expect(table.totalCount).toBeNull();

    const read = vi.spyOn(manager, 'streamOrdersWithPatchedTickets');
    sync.mockRejectedValueOnce(offline);
    table.setSearchQuery('');
    table.delayFetchUntil = null;
    await expect(table.fetchIfNeeded()).rejects.toMatchObject({ code: denied.code });
    expect(read).not.toHaveBeenCalled();
    table.reset(true, true);
    await waitForRows(table, () => table.objects.length, 2);
});

it('retries a slow first page locally when a sync repeatedly returns the same ticket', async () => {
    const { table, manager, sync, ticket, fetcher } = await useTicketOrders();
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }]);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.length, 2);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 6_000);
    onTestFinished(() => clock.mockRestore());
    const read = manager.streamOrdersWithPatchedTickets.bind(manager);
    const release = pause();
    const ready = pause();
    const stored = pause();
    const stream = vi.spyOn(manager, 'streamOrdersWithPatchedTickets').mockImplementation(async (options) => {
        const result = await read(options);
        if (options.withTickets !== false) {
            ready.resume();
            await stored.pending;
        }
        return result;
    });
    const tickets = new WebshopTicketsStore({ database: manager.database });
    const scanned = ticket.clone();
    scanned.scannedAt = new Date();
    sync.mockClear().mockImplementation(async () => {
        await ready.pending;
        await tickets.putAll([scanned]);
        await manager.tickets.eventBus.sendEvent('fetched', [scanned]);
        release.resume();
    });
    fetcher.prepareOnlineRetry!();
    table.setSearchQuery('Anne');
    table.delayFetchUntil = null;
    const pending = table.fetchIfNeeded();
    await release.pending;
    await new Promise(resolve => setTimeout(resolve, 0));
    clock.mockReturnValue(Date.now() + 6_000);
    stored.resume();
    await pending;
    await waitForRows(table, () => table.objects[0]?.ticketScanStatus, 'all');
    expect(stream.mock.calls.filter(([options]) => options.withTickets !== false)).toHaveLength(2);
    expect(sync).toHaveBeenCalledOnce();
});

it('shows a cached grouped search and visible counts while reconnecting', async () => {
    const { table, counts, fetcher, grouping, sync, order, receiveOrders } = await useTicketTable();
    sync.mockRejectedValueOnce(new SimpleError({ code: 'network_error', message: 'Offline' }));
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.length, 2);
    expect(fetcher.isOffline).toBe(true);
    const pending = pause();
    sync.mockImplementationOnce(async () => {
        await pending.pending;
        await receiveOrders([order(3)]);
    });
    fetcher.prepareOnlineRetry!();
    table.setSearchQuery('Anne');
    table.delayFetchUntil = null;
    const read = table.fetchIfNeeded();
    try {
        await expect.poll(() => sync.mock.calls.length).toBe(2);
        await waitForRows(table, () => table.objects.map(item => item.id), ['1', '2']);
        await expect.poll(() => [table.totalCount, table.totalFilteredCount]).toEqual([2, 2]);
        const count = counts.requestGroupCount(OrderStatus.Created);
        await expect.poll(() => counts.groupCounts.get(OrderStatus.Created)).toBe(2);
        await count;
    } finally {
        pending.resume();
        await read;
    }
    await waitForRows(table, () => table.objects.map(item => item.id), ['1', '2', '3']);
    await expect.poll(() => [table.totalCount, table.totalFilteredCount]).toEqual([3, 3]);
    await counts.requestGroupCount(OrderStatus.Created);
    expect(counts.groupCounts.get(OrderStatus.Created)).toBe(3);
    expect(sync).toHaveBeenCalledTimes(2);
});

it.each([false, true])('refreshes a cached grouped search after another tab scans during sync (offline start: %s)', async (offline) => {
    const { manager, table, counts, fetcher, sync, setTicketFilter, ticket } = await useTicketTable();
    if (offline) {
        sync.mockRejectedValueOnce(new SimpleError({ code: 'network_error', message: 'Offline' }));
    }
    setTicketFilter('none');
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.length, 2);
    expect(fetcher.isOffline).toBe(offline);
    const pending = pause();
    sync.mockImplementationOnce(() => pending.pending);
    fetcher.prepareOnlineRetry!();
    table.setSearchQuery('Anne');
    table.delayFetchUntil = null;
    const read = table.fetchIfNeeded();
    try {
        await expect.poll(() => sync.mock.calls.length).toBe(2);
        await waitForRows(table, () => table.objects.map(item => item.id), ['1', '2']);
        await counts.requestGroupCount(OrderStatus.Created);
        expect(counts.groupCounts.get(OrderStatus.Created)).toBe(2);

        // A separate tab writes the scanned ticket without sending this manager a fetched event.
        const scanned = ticket.clone();
        scanned.scannedAt = new Date();
        await new WebshopTicketsStore({ database: manager.database }).putAll([scanned]);
    } finally {
        pending.resume();
        await read;
    }
    await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
    await expect.poll(() => [table.totalCount, table.totalFilteredCount]).toEqual([2, 1]);
    await counts.requestGroupCount(OrderStatus.Created);
    expect(counts.groupCounts.get(OrderStatus.Created)).toBe(1);
    expect(sync).toHaveBeenCalledTimes(2);
});

it('stops a grouped bulk read when the webshop closes during sorting', async () => {
    const { manager, fetcher } = await useTicketOrders();
    const action = new InMemoryTableAction<PrivateOrderWithTickets>({ handler: vi.fn() });
    const pauseSort = pause();
    const sorted = pause();
    const sort = manager.orders.sortGroupedIds.bind(manager.orders);
    vi.spyOn(manager.orders, 'sortGroupedIds').mockImplementationOnce(async (...args) => {
        const result = await sort(...args);
        sorted.resume();
        await pauseSort.pending;
        return result;
    });
    const read = action.fetchAll(new LimitedFilteredRequest({
        limit: 2,
        sort: fetcher.extendSort!([{ key: 'status', order: SortItemDirection.ASC }, { key: 'number', order: SortItemDirection.ASC }]),
    }), fetcher);
    await sorted.pending;
    manager.closeDatabase();
    const open = vi.spyOn(window.indexedDB, 'open');
    onTestFinished(() => open.mockRestore());
    const stream = vi.spyOn(manager, 'streamOrdersWithPatchedTickets');
    pauseSort.resume();
    await expect(read).rejects.toMatchObject({ name: 'AbortError' });
    expect(stream).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
});

it.each(['retain', 'reload', 'collapse'])('releases pending ticket headings after a slow search (%s)', async (mode) => {
    const { table, counts, sync, ticket, scan, fetcher, setTicketFilter } = await useTicketTable(true, OrderStatus.Prepared);
    setTicketFilter('none');
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.length, 2);

    const started = pause();
    const download = pause();
    sync.mockImplementationOnce(async () => {
        started.resume();
        await download.pending;
    });
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5_001);
    onTestFinished(() => now.mockRestore());
    await fetcher.fetchCount(new CountFilteredRequest({ filter: table.filter }));
    await started.pending;
    try {
        table.setSearchQuery('Anne');
        await scan(ticket);
        table.delayFetchUntil = null;
        await table.fetchIfNeeded();
        await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
        await expect.poll(() => table.totalFilteredCount).toBe(1);
        await counts.requestGroupCount(OrderStatus.Prepared);
        expect(counts.groupCounts.get(OrderStatus.Prepared)).toBeNull();
        if (mode === 'collapse') {
            table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Prepared } } }, { key: OrderStatus.Prepared, start: 0 });
        } else if (mode === 'reload') {
            table.reset(false, false);
        }
        await expect.poll(() => table.fetchingData).toBe(false);
    } finally {
        download.resume();
    }
    await expect.poll(async () => {
        await counts.requestGroupCount(OrderStatus.Prepared);
        return counts.groupCounts.get(OrderStatus.Prepared);
    }).toBe(1);
    await expect.poll(() => table.totalFilteredCount).toBe(1);
    await waitForRows(table, () => table.objects.map(item => item.id), mode === 'collapse' ? [] : ['2']);
});

it.each([false, true])('shares detail reads per order version between the page and collapsed time slots (legacy: %s)', async (legacy) => {
    const { table, orders, order, manager } = await useTicketOrders();
    const slots = [480, 540, 600].map(startTime => WebshopTimeSlot.create({ date: new Date(), startTime, endTime: startTime + 60 }));
    const rows = Array.from({ length: 60 }, (_, i) => {
        const item = order(i + 1);
        item.data.timeSlot = slots[i % slots.length];
        if (i % 2 === 0) {
            item.data.discountCodes = [DiscountCode.create({ code: 'winter' })];
        }
        return item;
    });
    await orders.putAll(rows);
    const db = await manager.database.get();
    const key = WebshopSettingsKeys.OrderFilterDetails;
    if (legacy) {
        const settings = db.transaction('settings', 'readwrite').objectStore('settings');
        settings.delete(IDBKeyRange.bound([key], [key, []]));
        settings.delete(WebshopSettingsKeys.OrderFilterDetailsToken);
    }
    const decode = vi.spyOn(IndexBoxDecoder.prototype, 'decode');
    const all = vi.spyOn(IDBObjectStore.prototype, 'getAll');
    const get = vi.spyOn(IDBObjectStore.prototype, 'get');
    onTestFinished(() => {
        all.mockRestore();
        get.mockRestore();
        decode.mockRestore();
    });
    table.baseFilter = { discountCodes: { code: { $in: ['winter'] } } };
    const groups = slots.map(slot => ({ timeSlotTime: { $eq: slot.timeIndex } }));
    table.setCollapsedFilter({ $and: groups.map(group => ({ $not: group })) });
    table.currentEndIndex = 9;
    for (const phase of ['initial', 'same filter', 'after write']) {
        if (phase === 'after write') {
            rows[1].data.discountCodes = [DiscountCode.create({ code: 'winter' })];
            await orders.putAll([rows[1]]);
        }
        decode.mockClear();
        all.mockClear();
        get.mockClear();
        table.reset(true, true);
        const matches = await Promise.all(groups.map(group => table.fetchGroupCount(group, new AbortController().signal)));
        expect(matches).toEqual([10, phase === 'after write' ? 11 : 10, 10]);
        await expect.poll(() => table.totalFilteredCount).toBe(phase === 'after write' ? 31 : 30);
        await expect.poll(() => table.visibleCount).toBe(0);
        expect(table.objects).toEqual([]);
        const details = all.mock.calls.reduce((sum, [range], i) => {
            if (range instanceof IDBKeyRange && range.lower?.[0] === key) {
                return sum + all.mock.results[i].value.result.length;
            }
            return sum;
        }, 0) + get.mock.calls.filter(([value]) => Array.isArray(value) && value[0] === key).length;
        const recover = legacy && phase === 'initial';
        expect(details, phase).toBe(recover || phase === 'same filter' ? 0 : rows.length);
        expect(decode, phase).toHaveBeenCalledTimes(recover ? rows.length : 0);
    }
});

it.each([false, true])('evaluates each ID at most once across collapsed time slot headings (filtered: %s)', { timeout: 60_000 }, async (filtered) => {
    const { table, orders, order } = await useTicketOrders();
    const slots = Array.from({ length: 20 }, (_, i) => WebshopTimeSlot.create({ date: new Date(), startTime: 480 + i * 30, endTime: 510 + i * 30 }));
    await orders.putAll(Array.from({ length: 10_000 }, (_, i) => {
        const item = order(i + 1);
        item.data.timeSlot = slots[i % slots.length];
        return item;
    }));
    const groups = slots.map(slot => ({ timeSlotTime: { $eq: slot.timeIndex } }));
    if (filtered) {
        table.baseFilter = { number: { $lte: 5_000 } };
    }
    table.setCollapsedFilter({ $and: groups.map(group => ({ $not: group })) });
    table.sort = [{ key: 'timeSlotTime', order: SortItemDirection.ASC }, { key: 'number', order: SortItemDirection.ASC }];
    table.setVisible(0, 9);
    await expect.poll(() => table.totalFilteredCount, { timeout: 15_000 }).toBe(filtered ? 5_000 : 10_000);
    await expect.poll(() => table.visibleCount, { timeout: 15_000 }).toBe(0);
    await expect.poll(() => table.fetchingData).toBe(false);
    const key = filtered ? 'number' : 'timeSlotTime';
    const compile = orderIndexesInMemoryFilterCompilers.get(key);
    if (typeof compile !== 'function') {
        throw new Error('Missing group filter compiler');
    }
    let evaluations = 0;
    orderIndexesInMemoryFilterCompilers.set(key, (...args) => {
        const matches = compile(...args)!;
        return (value) => {
            evaluations++;
            return matches(value);
        };
    });
    onTestFinished(() => {
        orderIndexesInMemoryFilterCompilers.set(key, compile);
    });
    const perHeading = [];
    for (const group of groups) {
        const before = evaluations;
        expect(await table.fetchGroupCount(group, new AbortController().signal)).toBe(filtered ? 250 : 500);
        perHeading.push(evaluations - before);
    }
    expect(perHeading[0]).toBeLessThanOrEqual(filtered ? 10_000 : 0);
    expect(perHeading.slice(1)).toEqual(groups.slice(1).map(() => 0));

    await orders.putAll([order(1)]);
    table.reset(true, true);
    await expect.poll(() => table.visibleCount, { timeout: 10_000 }).toBe(1);
    expect(await table.fetchGroupCount(groups[0], new AbortController().signal)).toBe(filtered ? 249 : 499);
    expect(await table.fetchGroupCount({ timeSlotTime: { $eq: null } }, new AbortController().signal)).toBe(1);
});

it.each([false, true])('checks only the remaining ticket match after an exclusion count fails (swap: %s)', { timeout: 60_000 }, async (swap) => {
    const { manager, table, orders, order, other, ticket, grouping, selection, fetcher } = await useTicketTable(true, OrderStatus.Prepared);
    const size = swap ? 10 : 10_000;
    await orders.putAll(Array.from({ length: size - 1 }, (_, i) => order(i + 3)));
    const last = TicketPrivate.create({ orderId: String(size + 1), secret: 'last', index: 1, total: 1, scannedAt: new Date() });
    other.scannedAt = new Date();
    const tickets = new WebshopTicketsStore({ database: manager.database });
    await tickets.putAll([other, last]);
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await expect.poll(() => table.totalFilteredCount, { timeout: 10_000 }).toBe(size + 1);
    await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
    selection.isAllSelected.value = true;
    const excluded = new VisibleRow<PrivateOrderWithTickets>();
    excluded.currentIndex = 0;
    excluded.value = table.objects[0];
    selection.toggleRow(excluded, false);
    const fetchCount = fetcher.fetchCount.bind(fetcher);
    const failed = vi.fn();
    vi.spyOn(fetcher, 'fetchCount').mockImplementation(async (request, options) => {
        if (options?.signal && !options.onMatch && JSON.stringify(request.filter).includes('"id":{"$in":["2"]}')) {
            failed();
            throw new Error('Selection count unavailable');
        }
        return await fetchCount(request, options);
    });
    table.setFilter({ ticketScanStatus: { $in: ['all'] } });
    await expect.poll(() => table.totalFilteredCount, { timeout: 10_000 }).toBe(2);
    await expect.poll(() => table.fetchingData).toBe(false);
    await expect.poll(() => failed.mock.calls.length).toBe(1);
    const decode = vi.spyOn(IndexBoxDecoder.prototype, 'decode');
    onTestFinished(() => decode.mockRestore());
    const fetch = fetcher.fetch.bind(fetcher);
    const probe = vi.spyOn(fetcher, 'fetch').mockImplementationOnce(async (...args) => {
        if (swap) {
            const changed = [ticket.clone(), last.clone()];
            changed[0].scannedAt = new Date();
            changed[1].scannedAt = null;
            await tickets.putAll(changed);
        }
        const page = await fetch(...args);
        if (swap) {
            await tickets.putAll([ticket, last]);
        }
        return page;
    });
    const menu = (await selection.buildMenuSelection())!;
    expect(probe).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ limit: 1 }), expect.anything());
    expect(menu.selection.shownInverseSelection).toEqual({ loadedIds: [last.orderId], count: 1 });
    // Another order that matches for a moment never replaces the order that was read.
    expect(menu.singleSelection && [...menu.singleSelection.markedRows.keys()]).toEqual(swap ? undefined : [last.orderId]);
    expect(decode).toHaveBeenCalledTimes(swap ? 0 : 1);
});
