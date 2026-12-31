import { ComponentWithProperties, ModalStackComponent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import type { Column } from '@stamhoofd/components/tables/classes/Column';
import type { TableAction } from '@stamhoofd/components/tables/classes/TableAction';
import { useTableObjectFetcher } from '@stamhoofd/components/tables/classes/TableObjectFetcher';
import TableDisplaySheetView from '@stamhoofd/components/tables/TableDisplaySheetView.vue';
import type { TableDisplay } from '@stamhoofd/components/tables/useTableDisplaySheet';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus.ts';
import { OrganizationManager } from '@stamhoofd/frontend-application/OrganizationManager';
import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import { Address, BalanceItemPaymentWithPrivatePayment, BalanceItemWithPrivatePayments, CartItem, OrderData, OrderStatus, OrderStatusHelper, PaymentMethod, PaymentStatus, Platform, PrivateOrder, PrivateOrderWithTickets, PrivatePayment, Product, SortItemDirection, TicketPrivate, TranslatedString, UserWithMembers, WebshopOnSiteMethod, WebshopOrderMode, WebshopPreview, WebshopTakeoutMethod, WebshopTicketType, WebshopTimeSlot, mergeFilters } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { expect, onTestFinished, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { reactive } from 'vue';
import { WebshopManager } from './WebshopManager';
import { filterNeedsTickets } from './orderTicketFilters';
import { OrderActionBuilder } from './orders/OrderActionBuilder';
import WebshopOrdersView from './orders/WebshopOrdersView.vue';
import { useOrdersObjectFetcher } from './orders/useOrdersObjectFetcher';
import { OrdersStore } from './repositories/WebshopOrdersRepo';
import { WebshopTicketsStore } from './repositories/WebshopTicketsRepo';
import { waitForRows } from './webshopTableTestHelpers';

vi.mock('@stamhoofd/components/tables/classes/TableObjectFetcher', { spy: true });
vi.mock('./orders/useOrdersObjectFetcher', { spy: true });
vi.mock('@stamhoofd/components/containers/AsyncComponent', { spy: true });

/** Clicks Weergave and renders the view that it presents, because the table in these tests has no modal stack. */
async function openDisplaySettings() {
    vi.mocked(AsyncComponent).mockClear();
    await page.getByRole('button', { name: 'Weergave' }).click();
    const { display, sortHandler } = vi.mocked(AsyncComponent).mock.lastCall![1] as {
        display: TableDisplay<PrivateOrderWithTickets>;
        sortHandler: (column: Column<PrivateOrderWithTickets, any>, direction: SortItemDirection) => void;
    };
    // Its dropdowns present their menu in this modal stack
    const { unmount } = render(ModalStackComponent, {
        // eslint-disable-next-line stamhoofd/async-component-with-properties
        props: { root: new ComponentWithProperties(TableDisplaySheetView, { display, sortHandler }) },
        global: { config: { globalProperties: { $t: (globalThis as any).$t } as any } },
    });
    return { close: unmount, display };
}

test('updates grouping for distinct time ranges, checkout types and payment methods as the webshop changes', async () => {
    const platform = Platform.create({});
    platform.config.featureFlags.push('table-list-view');
    const context = new SessionContext(null, platform);
    vi.spyOn(context.auth, 'canAccessWebshop').mockReturnValue(true);
    const preview = WebshopPreview.create({});
    const [first, second] = ['A', 'B'].map(name => WebshopTakeoutMethod.create({ name: TranslatedString.create(name), address: Address.create({}) }));
    const slots = [1, 2, 2].map((day, i) => WebshopTimeSlot.create({
        date: new Date(2026, 11, day), startTime: i === 2 ? 600 : 480, endTime: i === 2 ? 660 : 540,
    }));
    first.timeSlots.timeSlots = slots.slice(0, 2);
    second.timeSlots.timeSlots = [slots[2]];
    preview.meta.checkoutMethods = [first, second];
    const manager = new WebshopManager(context, reactive(preview) as WebshopPreview);
    vi.spyOn(manager, 'syncAll').mockResolvedValue();
    onTestFinished(async () => {
        await manager.database.delete();
    });
    await new OrdersStore({ database: manager.database }).putAll(slots.map((slot, i) => {
        const order = PrivateOrder.create({ id: String(i), number: i + 1, webshopId: preview.id });
        order.data.checkoutMethod = i === 2 ? second : first;
        order.data.timeSlot = slot;
        return order;
    }));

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
            config: { globalProperties: { $t: (globalThis as any).$t, $isIOS: false } as any },
            directives: { 'tooltip': {}, 'long-press': {} },
            stubs: { STNavigationBar: { template: '<nav><slot name="right" /></nav>' } },
        },
    });
    const fetcher: ReturnType<typeof useOrdersObjectFetcher> = vi.mocked(useOrdersObjectFetcher).mock.results[0].value;
    const fetch = vi.spyOn(fetcher, 'fetch');
    const grouping = page.getByRole('combobox', { name: 'Groeperen op' });
    const options = () => [...(grouping.element() as HTMLSelectElement).options].map(option => option.value);
    let display = await openDisplaySettings();
    await expect.element(grouping).toBeVisible();
    expect(options()).not.toContain('checkoutMethod');
    await grouping.selectOptions('timeSlot');
    await display.close();

    const contents = () => [...document.querySelectorAll('[data-testid=table-list] :is(button[aria-expanded] .label, [data-testid=table-row])')].map(item => item.textContent);
    const rows = (hours: boolean) => slots.map((slot, i) => {
        const time = hours || i === 2 ? ', ' + Formatter.minutesRangeShort(slot.startTime, slot.endTime) : '(?!,)';
        return expect.stringMatching(new RegExp(`#${i + 1}.*${Formatter.dateWithDayShort(slot.date)}${time}`, 's'));
    });
    await expect.poll(contents).toEqual([
        slots[0].timeRangeString(), rows(true)[1], rows(true)[0],
        slots[2].timeRangeString(), rows(true)[2],
    ]);
    const rowSort = [{ key: 'number', order: SortItemDirection.DESC }, { key: 'id', order: SortItemDirection.DESC }];
    expect(fetch.mock.lastCall![0].sort).toEqual([{ key: 'timeSlotTime', order: SortItemDirection.ASC }, ...rowSort]);

    const refreshed = preview.clone();
    // Without the second time on 2 December, only the order with the removed time still needs its hours.
    refreshed.meta.checkoutMethods[1].timeSlots.timeSlots = [];
    manager.preview.deepSet(refreshed.clone());
    await expect.poll(() => fetch.mock.lastCall?.[0].sort).toEqual(rowSort);
    await expect.poll(contents).toEqual(rows(false).reverse());
    display = await openDisplaySettings();
    await expect.element(grouping).toHaveValue('');
    expect(options()).not.toContain('timeSlot');

    for (const field of ['checkoutMethod', 'paymentMethod']) {
        expect(options()).not.toContain(field);
        const expanded = refreshed.clone();
        if (field === 'checkoutMethod') {
            expanded.meta.checkoutMethods.push(WebshopOnSiteMethod.create({ address: Address.create({}) }));
        } else {
            expanded.meta.paymentConfiguration.paymentMethods = [PaymentMethod.Transfer, PaymentMethod.PointOfSale];
        }
        manager.preview.deepSet(expanded);
        await expect.poll(options).toContain(field);
        await grouping.selectOptions(field);
        await display.close();
        await expect.poll(() => fetch.mock.lastCall?.[0].sort).toEqual([{ key: field, order: SortItemDirection.ASC }, ...rowSort]);

        manager.preview.deepSet(refreshed.clone());
        expect(manager.preview.meta.checkoutMethods).toHaveLength(2);
        expect(manager.preview.meta.paymentConfiguration.paymentMethods.length).toBeLessThan(2);
        await expect.poll(() => fetch.mock.lastCall?.[0].sort).toEqual(rowSort);
        await expect.poll(contents).toEqual(rows(false).reverse());
        display = await openDisplaySettings();
        await expect.element(grouping).toHaveValue('');
        expect(options()).not.toContain(field);
    }
});

test('leaves out the fields of an order that have no value in the list', async () => {
    const platform = Platform.create({});
    platform.config.featureFlags.push('table-list-view');
    const context = new SessionContext(null, platform);
    vi.spyOn(context.auth, 'canAccessWebshop').mockReturnValue(true);
    const preview = WebshopPreview.create({});
    preview.meta.ticketType = WebshopTicketType.Tickets;
    preview.meta.orderMode = WebshopOrderMode.Single;
    const manager = new WebshopManager(context, reactive(preview) as WebshopPreview);
    vi.spyOn(manager, 'syncAll').mockResolvedValue();
    onTestFinished(async () => {
        await manager.database.delete();
    });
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
            config: { globalProperties: { $t: (globalThis as any).$t, $isIOS: false } as any },
            directives: { 'tooltip': {}, 'long-press': {} },
            stubs: { STNavigationBar: { template: '<nav><slot name="right" /></nav>' } },
        },
    });
    const { display } = await openDisplaySettings();
    const createItem = (name: string) => {
        const product = Product.create({ name: TranslatedString.create(name) });
        return CartItem.create({ product, productPrice: product.prices[0], amount: 1 });
    };
    const getFields = (items: CartItem[], tickets: TicketPrivate[] = []) => {
        const order = PrivateOrderWithTickets.create({ tickets });
        order.data.cart.items = items;
        const wanted = [$t('%1AU'), $t('%Sc'), $t('%6o'), 'amount'];
        return display.listFields!.filter(field => wanted.includes(field.id) && field.getListField(order)).map(field => field.id);
    };
    expect(getFields([])).toEqual([]);
    expect(getFields([createItem('Pasta'), createItem('Soep')])).toEqual(['amount']);
    expect(getFields([createItem('Pasta')], [TicketPrivate.create({ secret: 'ticket', index: 1, total: 1 })])).toEqual([$t('%1AU'), $t('%Sc'), 'amount']);
});

test.each([false, true, 'rejected'] as const)('deletes the searched order only after server confirmation (%s)', async (list) => {
    const platform = Platform.create({});
    if (list) {
        platform.config.featureFlags.push('table-list-view');
    }
    const context = new SessionContext(null, platform);
    vi.spyOn(context.auth, 'canAccessWebshop').mockReturnValue(true);
    const preview = WebshopPreview.create({});
    const manager = new WebshopManager(context, reactive(preview) as WebshopPreview);
    vi.spyOn(manager, 'syncAll').mockResolvedValue();
    onTestFinished(async () => {
        await manager.database.delete();
    });
    await page.viewport(1100, 800);
    const orders = [1, 2].map(number => PrivateOrder.create({
        id: crypto.randomUUID(), webshopId: preview.id, number, status: OrderStatus.Created,
    }));
    orders[0].data.customer.firstName = 'Louise';
    const store = new OrdersStore({ database: manager.database });
    await store.putAll(orders);
    const props = { webshopManager: manager };
    const present = vi.fn().mockResolvedValue(undefined);
    render(WebshopOrdersView, {
        props,
        global: {
            provide: {
                $context: context,
                $organizationManager: new OrganizationManager(context),
                navigation_currentComponent: new ComponentWithProperties(WebshopOrdersView, props),
                reactive_navigation_present: present,
            },
            config: { globalProperties: { $t: (globalThis as any).$t, $isIOS: false } as any },
            directives: { 'tooltip': {}, 'long-press': {} },
            stubs: { STNavigationBar: { template: '<nav><slot name="right" /></nav>' } },
        },
    });
    const table: ReturnType<typeof useTableObjectFetcher<PrivateOrderWithTickets>> = vi.mocked(useTableObjectFetcher).mock.results.at(-1)!.value;
    await waitForRows(table, () => table.objects.length, 2);
    await page.getByRole('searchbox').fill('Louise');
    await waitForRows(table, () => table.objects.map(item => item.id), [orders[0].id]);
    await expect.poll(() => table.totalFilteredCount).toBe(1);
    await expect.poll(() => table.totalCount).toBe(2);
    const deleted = vi.fn();
    manager.orders.eventBus.addListener(deleted, 'deleted', deleted);
    onTestFinished(() => manager.orders.eventBus.removeListener(deleted));
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
    onTestFinished(() => confirm.mockRestore());
    vi.spyOn(manager, 'backgroundReloadWebshop').mockImplementation(() => {});
    vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
    const removed = orders[0].clone();
    removed.status = OrderStatus.Deleted;
    const submit = vi.spyOn(manager.orders.apiClient, 'putPatches');
    if (list === 'rejected') {
        submit.mockRejectedValueOnce(new Error('Deletion refused'));
    } else {
        submit.mockResolvedValueOnce([removed]);
    }
    const builder = new OrderActionBuilder({ webshopManager: manager, organizationManager: new OrganizationManager(context), platform, present });
    await builder.deleteOrders([orders[0]]);
    expect(submit).toHaveBeenCalledOnce();
    if (list === 'rejected') {
        expect(deleted).not.toHaveBeenCalled();
        expect((await store.get(removed.id))?.status).toBe(OrderStatus.Created);
        expect(table.objects.map(item => item.id)).toEqual([removed.id]);
        expect([table.totalCount, table.totalFilteredCount]).toEqual([2, 1]);
        return;
    }
    expect(deleted).toHaveBeenCalledOnce();
    expect(await store.get(removed.id)).toBeUndefined();
    await waitForRows(table, () => table.objects.length, 0);
    await expect.poll(() => [table.totalCount, table.totalFilteredCount]).toEqual([1, 0]);
});

async function renderPaymentOrder(scanner = false) {
    const platform = Platform.create({});
    platform.config.featureFlags.push('table-list-view');
    const context = new SessionContext(null, platform);
    if (scanner) {
        context.user = UserWithMembers.create({ email: 'scanner@example.com' });
        vi.spyOn(context.auth, 'canAccessWebshopTickets').mockReturnValue(true);
    }
    vi.spyOn(context.auth, 'canAccessWebshop').mockReturnValue(true);
    const preview = WebshopPreview.create({});
    const manager = new WebshopManager(context, reactive(preview) as WebshopPreview);
    vi.spyOn(manager, 'syncAll').mockResolvedValue();
    onTestFinished(async () => {
        await manager.database.delete();
    });
    await page.viewport(1100, 800);
    const payment = PrivatePayment.create({ method: PaymentMethod.PointOfSale, price: 100, createdAt: new Date(0), updatedAt: new Date(1000) });
    const order = PrivateOrder.create({
        id: crypto.randomUUID(), webshopId: preview.id, number: 1, status: OrderStatus.Created,
        data: OrderData.create({ administrationFee: 100 }),
        balanceItems: [BalanceItemWithPrivatePayments.create({
            payments: [BalanceItemPaymentWithPrivatePayment.create({ price: 100, payment })],
        })],
    });
    const key = manager.database.databaseName + ':payment-refresh:' + order.id;
    onTestFinished(async () => {
        await Storage.keyValue.removeItem(key);
        await Storage.keyValue.removeItem(key + ':recovered');
    });
    const store = new OrdersStore({ database: manager.database });
    await store.putAll([order]);
    const props = { webshopManager: manager };
    const present = vi.fn().mockResolvedValue(undefined);
    render(WebshopOrdersView, {
        props,
        global: {
            provide: {
                $context: context,
                $organizationManager: new OrganizationManager(context),
                navigation_currentComponent: new ComponentWithProperties(WebshopOrdersView, props),
                reactive_navigation_present: present,
            },
            config: { globalProperties: { $t: (globalThis as any).$t, $isIOS: false } as any },
            directives: { 'tooltip': {}, 'long-press': {} },
            stubs: { STNavigationBar: { template: '<nav><slot name="right" /></nav>' } },
        },
    });
    const first = () => document.querySelector<HTMLElement>('[data-testid=table-row]');
    const table: ReturnType<typeof useTableObjectFetcher<PrivateOrderWithTickets>> = vi.mocked(useTableObjectFetcher).mock.results.at(-1)!.value;
    return { manager, store, order, platform, preview, table, first, payment };
}

test('ignores a cancelled ticket refresh for a payment in the order list', async () => {
    const { manager, preview, payment, table } = await renderPaymentOrder();
    await waitForRows(table, () => table.objects.length, 1);
    const signal = manager.syncSignal;
    const download = vi.spyOn(manager.tickets, 'fetchAllUpdated').mockImplementationOnce(async () => {
        manager.closeDatabase();
        signal.throwIfAborted();
    });
    await GlobalEventBus.sendEvent('paymentPatch', { id: payment.id, webshopIds: [preview.id] });
    expect(download).toHaveBeenCalledOnce();
});

async function groupByStatus() {
    const display = await openDisplaySettings();
    await page.getByRole('combobox', { name: 'Groeperen op' }).selectOptions('status');
    await display.close();
    const heading = () => document.querySelector('[data-testid=table-list] button[aria-expanded] .label')?.textContent;
    await expect.poll(heading).toBe(OrderStatusHelper.getName(OrderStatus.Created));
    return heading;
}

test.each(['download', 'local'])('removes the last unscanned row and group after a ticket scan (%s)', async (source) => {
    const { manager, order, table } = await renderPaymentOrder(source === 'local');
    const store = new WebshopTicketsStore({ database: manager.database });
    const ticket = TicketPrivate.create({ orderId: order.id, secret: 'ticket', index: 1, total: 1 });
    await store.putAll([ticket]);
    const heading = await groupByStatus();
    table.objectFetcher.requiredFilter = mergeFilters([table.objectFetcher.requiredFilter ?? null, { ticketScanStatus: { $in: ['none'] } }]);
    table.reset(true, true);
    await waitForRows(table, () => [table.totalFilteredCount, table.objects[0]?.tickets.length], [1, 1]);
    expect(filterNeedsTickets(table.filter)).toBe(true);
    const scan = TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt: new Date() });
    if (source === 'download') {
        const scanned = ticket.patch(scan);
        await store.putAll([scanned]);
        await manager.tickets.eventBus.sendEvent('fetched', [scanned]);
    } else {
        vi.spyOn(manager.tickets, 'trySavePatches').mockResolvedValue();
        await manager.tickets.putPatch(scan);
    }
    await waitForRows(table, () => [table.totalFilteredCount, table.objects.length, heading()], [0, 0, undefined]);
});

test.each([OrderStatus.Canceled, OrderStatus.Deleted])('updates the group after another tab changes the order during a PATCH (%s)', async (status) => {
    const { manager, order, preview, table, payment } = await renderPaymentOrder();
    const heading = await groupByStatus();
    const snapshot = await manager.orders.paymentSnapshot([order], [payment.id]);
    const second = new WebshopManager({} as SessionContext, preview);
    const fresh = order.clone();
    fresh.status = status;
    fresh.balanceItems[0].payments[0].payment.status = PaymentStatus.Failed;
    fresh.balanceItems[0].payments[0].payment.updatedAt = new Date(3000);
    vi.spyOn(second.orders.apiClient, 'getById').mockResolvedValueOnce(fresh);
    try {
        await second.orders.fetchById(order.id);
        const paid = PrivatePayment.create({ ...payment, status: PaymentStatus.Succeeded, updatedAt: new Date(2000) });
        await manager.orders.updatePayments([order.id], new Map([[paid.id, paid]]), snapshot);
        if (status === OrderStatus.Deleted) {
            await waitForRows(table, () => [table.totalCount, table.objects.length, heading()], [0, 0, undefined]);
        } else {
            await expect.poll(heading).toBe(OrderStatusHelper.getName(OrderStatus.Canceled));
            expect(table.objects[0].status).toBe(OrderStatus.Canceled);
        }
    } finally {
        second.database.close();
    }
});

test.each(['payment', 'sync', 'quota'])('removes an unverified payment from the unpaid list (%s)', async (source) => {
    const { manager, store, order, table, first, payment } = await renderPaymentOrder();
    table.setFilter({ amountToPay: { $gt: 0 } });
    await expect.poll(() => first()?.textContent ?? '').toContain('#1');
    await expect.poll(() => table.totalFilteredCount).toBe(1);

    const snapshot = await manager.orders.paymentSnapshot([order], [payment.id]);
    const paid = payment.clone();
    paid.status = PaymentStatus.Succeeded;
    const invalidated = vi.fn();
    manager.orders.eventBus.addListener(invalidated, 'invalidated', invalidated);
    onTestFinished(() => manager.orders.eventBus.removeListener(invalidated));
    const read = vi.spyOn(manager.orders.apiClient, 'getById').mockRejectedValue(new Error('Verification unavailable'));
    if (source === 'sync') {
        vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            const fresh = order.clone();
            fresh.payments[0].status = PaymentStatus.Succeeded;
            fresh.updatePricePaid();
            await store.putAll([fresh], { snapshot: await store.paymentSnapshot() });
            await onResultsReceived([order.clone()]);
        });
        await expect(manager.orders.fetchAllUpdated()).rejects.toThrow('Verification unavailable');
    } else {
        if (source === 'quota') {
            const quota = new DOMException('Storage full', 'QuotaExceededError');
            const write = vi.spyOn(OrdersStore.prototype, 'putAll').mockRejectedValueOnce(quota).mockRejectedValueOnce(quota);
            const marker = vi.spyOn(Storage.keyValue, 'setItem').mockRejectedValueOnce(quota);
            onTestFinished(() => {
                marker.mockRestore();
                write.mockRestore();
            });
        } else {
            // A synchronization wrote a newer order while the payment was in flight.
            await store.putAll([order.clone()], { snapshot: await store.paymentSnapshot() });
        }
        const unresolved = await manager.orders.updatePayments([order.id], new Map([[payment.id, paid]]), snapshot);
        expect([...unresolved]).toEqual(source === 'quota' ? [] : [order.id]);
    }
    expect(invalidated).toHaveBeenCalledOnce();
    await expect.poll(first).toBeNull();
    await expect.poll(() => table.errorState).toBeTruthy();
    if (source === 'sync') {
        expect(read).toHaveBeenCalledWith(order.id, manager.syncSignal);
    } else if (source === 'quota') {
        expect(read).toHaveBeenCalledWith(order.id, expect.any(AbortSignal));
    } else {
        expect(read).toHaveBeenCalledWith(order.id);
    }
    expect(store.needsPaymentRefresh(order.id)).toBe(true);
    if (source === 'quota') {
        expect(await store.paymentInvalidation(order.id)).toBeFalsy();
    } else {
        expect(await store.paymentInvalidation(order.id)).toBeTruthy();
    }
});

test('does not navigate to the first row when opening an unloaded selection from the menu after reversing the sort', async () => {
    const platform = Platform.create({});
    platform.config.featureFlags.push('table-list-view');
    const context = new SessionContext(null, platform);
    vi.spyOn(context.auth, 'canAccessWebshop').mockReturnValue(true);
    const preview = WebshopPreview.create({});
    const manager = new WebshopManager(context, reactive(preview) as WebshopPreview);
    vi.spyOn(manager, 'syncAll').mockResolvedValue();
    onTestFinished(async () => {
        await manager.database.delete();
    });
    await page.viewport(1100, 800);
    const orders = Array.from({ length: 120 }, (_, i) => PrivateOrder.create({ id: String(i), number: i + 1, webshopId: preview.id }));
    await new OrdersStore({ database: manager.database }).putAll(orders);
    const props = { webshopManager: manager };
    const present = vi.fn().mockResolvedValue(undefined);
    render(WebshopOrdersView, {
        props,
        global: {
            provide: {
                $context: context,
                $organizationManager: new OrganizationManager(context),
                navigation_currentComponent: new ComponentWithProperties(WebshopOrdersView, props),
                reactive_navigation_present: present,
            },
            config: { globalProperties: { $t: (globalThis as any).$t, $isIOS: false } as any },
            directives: { 'tooltip': {}, 'long-press': {} },
            stubs: { STNavigationBar: { template: '<nav><slot name="right" /></nav>' } },
        },
    });
    // Keep the first page small while exercising the real sort and a pending next page.
    const table: ReturnType<typeof useTableObjectFetcher<PrivateOrderWithTickets>> = vi.mocked(useTableObjectFetcher).mock.results.at(-1)!.value;
    table.limit = 20;
    const first = () => document.querySelector<HTMLElement>('[data-testid=table-row]');
    await expect.poll(() => first()?.textContent ?? '').toContain('#120');
    first()!.querySelector('button')!.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
    const display = await openDisplaySettings();
    const direction = page.getByRole('button', { name: /^Volgorde rijen/ });
    // Keep the last page pending while opening the selection, even if the table prefetches it.
    const fetcher: ReturnType<typeof useOrdersObjectFetcher> = vi.mocked(useOrdersObjectFetcher).mock.results.at(-1)!.value;
    const fetch = fetcher.fetch.bind(fetcher);
    const nextPage = new Promise<void>((resolve) => {
        onTestFinished(() => resolve());
    });
    vi.spyOn(fetcher, 'fetch').mockImplementation(async (request, options) => {
        if (request.pageFilter && request.sort[0]?.order === SortItemDirection.ASC) {
            await nextPage;
            return { results: [] };
        }
        return fetch(request, options);
    });
    await direction.click();
    await page.getByRole('option', { name: 'Laagste eerst', exact: true }).click();
    await display.close();
    await expect.poll(() => first()?.textContent ?? '').toMatch(/#1\b/);
    present.mockClear();
    await page.getByTestId('more-button').click();
    // The menu first checks whether the order that is not loaded still matches.
    await expect.poll(() => present.mock.lastCall).toBeDefined();
    const { actions, selection, singleSelection } = present.mock.calls.at(-1)![0].components[0].properties;
    const open = actions.find((action: TableAction<PrivateOrderWithTickets>) => action.icon === 'eye');
    await open.handle(singleSelection ?? selection);
    const detail = vi.mocked(AsyncComponent).mock.calls.at(-1)![1] as {
        initialOrder: PrivateOrder;
        getNext: (order: PrivateOrder) => PrivateOrder | undefined;
        getPrevious: (order: PrivateOrder) => PrivateOrder | undefined;
    };
    expect(detail.initialOrder.number).toBe(120);
    expect(detail.getPrevious(detail.initialOrder)).toBeUndefined();
    expect(detail.getNext(detail.initialOrder)).toBeUndefined();
});
