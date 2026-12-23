import { SimpleError } from '@stamhoofd/common-errors';
import type { RequestBag } from '@stamhoofd/common-networking';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus';
import { OrganizationManager } from '@stamhoofd/frontend-application/OrganizationManager';
import { LocalizedDomains } from '@stamhoofd/frontend-i18n/LocalizedDomains';
import { AppManager } from '@stamhoofd/frontend-platform/AppManager';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { BalanceItemPaymentWithPrivatePayment, BalanceItemWithPrivatePayments, CartItem, CartReservedSeat, Organization, PaymentMethod, Platform, PrivatePayment, PrivateOrder, PrivateOrderWithTickets, PrivateWebshop, Product, ProductType, SeatingPlan, TicketPrivate, UserWithMembers, Version, WebshopPreview, WebshopTicketType } from '@stamhoofd/structures';
import QrScanner from 'qr-scanner';
import { expect, onTestFinished, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { defineComponent, h, KeepAlive, nextTick, ref } from 'vue';
import { pause } from '../webshopOrderTestHelpers';
import { WebshopManager } from '../WebshopManager';
import OrderTicketsView from '../orders/OrderTicketsView.vue';
import OrderView from '../orders/OrderView.vue';
import WebshopSeatingView from '../orders/WebshopSeatingView.vue';
import { OrdersStore } from '../repositories/WebshopOrdersRepo';
import { WebshopTicketsStore } from '../repositories/WebshopTicketsRepo';
import TicketAlreadyScannedView from './status/TicketAlreadyScannedView.vue';
import ValidTicketView from './status/ValidTicketView.vue';
import TicketScannerSetupView from './TicketScannerSetupView.vue';
import TicketScannerView from './TicketScannerView.vue';

const downloadPdf = vi.hoisted(() => vi.fn(async (_canSave?: () => Promise<boolean>) => {}));
vi.mock('@stamhoofd/ticket-builder', () => ({
    TicketBuilder: class {
        download = downloadPdf;
    },
}));

function setup(user: UserWithMembers | null = null) {
    const context = new SessionContext(Organization.create({}), Platform.create({}));
    context.user = user;
    const preview = WebshopPreview.create({ id: crypto.randomUUID() });
    preview.meta.ticketType = WebshopTicketType.SingleTicket;
    const manager = new WebshopManager(context, preview);
    vi.spyOn(context.auth, 'canAccessWebshop').mockReturnValue(true);
    vi.spyOn(manager, 'verifyOrderAccess').mockResolvedValue();
    manager.webshop = PrivateWebshop.create({ id: preview.id, meta: preview.meta });
    vi.spyOn(manager, 'loadWebshopIfNeeded').mockResolvedValue(manager.webshop);
    vi.spyOn(manager.tickets, 'getForOrder').mockResolvedValue([]);
    const toasts: Toast[] = [];
    Toast.addListener(toasts, toast => toasts.push(toast));
    const media = vi.spyOn(navigator, 'mediaDevices', 'get').mockReturnValue(undefined as unknown as MediaDevices);
    onTestFinished(() => {
        media.mockRestore();
        Toast.removeListener(toasts);
    });
    const global = {
        provide: { $context: context },
        config: { globalProperties: { formatPrice: String, formatDate: String, formatDateTime: String, $t: (globalThis as any).$t } as any },
        stubs: { STNavigationBar: true, PriceBreakdownBox: true },
    };
    return { context, manager, preview, global, toasts, media };
}

test.each(['scanner', 'order'])('closing the webshop during a ticket download shows no error in the %s', async (view) => {
    const { manager, preview, global, toasts } = setup();
    const signal = manager.syncSignal;
    const download = vi.fn(async () => {
        manager.closeDatabase();
        signal.throwIfAborted();
    });
    vi.spyOn(manager, 'syncAll').mockImplementation(download);
    vi.spyOn(manager.tickets, 'fetchAllUpdated').mockImplementation(download);
    if (view === 'scanner') {
        render(defineComponent({
            render: () => h(KeepAlive, () => h(TicketScannerView, { webshopManager: manager, disabledProducts: [] })),
        }), { global });
    } else {
        render(OrderView, {
            props: {
                initialOrder: PrivateOrderWithTickets.create({ id: 'a', number: 1, webshopId: preview.id }),
                webshopManager: manager,
                openTicketHandler: vi.fn(),
            },
            global,
        });
    }
    await expect.poll(() => download.mock.calls.length).toBe(1);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(toasts).toHaveLength(0);
});

test('closing the webshop while the seating plan downloads tickets skips patch saving', async () => {
    const { manager, global, toasts } = setup();
    vi.spyOn(manager, 'getAllOrdersWithPatchedTickets').mockResolvedValue([]);
    vi.spyOn(manager.orders, 'fetchAllUpdated').mockResolvedValue();
    const save = vi.spyOn(manager.tickets, 'trySavePatches').mockResolvedValue();
    const signal = manager.syncSignal;
    const download = vi.spyOn(manager.tickets, 'fetchAllUpdated').mockImplementationOnce(async () => {
        manager.closeDatabase();
        signal.throwIfAborted();
    });
    render(WebshopSeatingView, { props: { webshopManager: manager }, global });
    await expect.poll(() => download.mock.calls.length).toBe(1);
    expect.soft(save).not.toHaveBeenCalled();
    expect(toasts).toHaveLength(0);
});

test('closing the webshop during a ticket read on the order detail keeps IndexedDB closed', async () => {
    const { manager, preview, global, toasts } = setup();
    vi.mocked(manager.tickets.getForOrder).mockRestore();
    const ticket = TicketPrivate.create({ secret: 'detail', orderId: 'a', index: 1, total: 1 });
    await new WebshopTicketsStore({ database: manager.database }).putAll([ticket]);
    const read = WebshopTicketsStore.prototype.getForOrder;
    const tickets = vi.spyOn(WebshopTicketsStore.prototype, 'getForOrder').mockImplementationOnce(async function (this: WebshopTicketsStore, ...args) {
        const result = await read.call(this, ...args);
        manager.closeDatabase();
        return result;
    });
    const download = vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
    const open = vi.spyOn(window.indexedDB, 'open');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    onTestFinished(async () => {
        open.mockRestore();
        log.mockRestore();
        tickets.mockRestore();
        await manager.database.delete();
    });
    render(OrderView, {
        props: {
            initialOrder: PrivateOrderWithTickets.create({ id: 'a', number: 1, webshopId: preview.id }),
            webshopManager: manager,
            openTicketHandler: vi.fn(),
        },
        global,
    });
    await expect.poll(() => tickets.mock.settledResults[0]?.type).toBe('fulfilled');
    expect(open).not.toHaveBeenCalled();
    expect(download).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
    expect(toasts).toHaveLength(0);
});

function setupNativeScanner(offline = false) {
    const { context, manager, global, toasts } = setup(UserWithMembers.create({ email: 'scanner@example.com' }));
    const active = ref(true);
    const canScan = vi.spyOn(context.auth, 'canAccessWebshopTickets').mockReturnValue(true);
    const sync = vi.spyOn(manager, 'syncAll').mockResolvedValue();
    if (offline) {
        sync.mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
    }
    vi.spyOn(manager.tickets, 'trySavePatches').mockResolvedValue();
    const previous = AppManager.shared.QRScanner;
    const listen = vi.fn(async (_event: string, _listener: (result: { value: string }) => void) => ({ remove: async () => {} }));
    AppManager.shared.QRScanner = {
        startScanning: async () => {},
        stopScanning: async () => {},
        addListener: listen,
        getTorch: async () => ({ status: false }),
        toggleTorch: vi.fn(),
        checkPermissions: vi.fn(),
        requestPermissions: vi.fn(),
    };
    const haptic = vi.spyOn(AppManager.shared, 'hapticError').mockImplementation(() => {});
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const view = render(defineComponent({
        render: () => h(KeepAlive, () => active.value ? h(TicketScannerView, { webshopManager: manager, disabledProducts: [] }) : null),
    }), { global });
    let mounted = true;
    async function unmount() {
        if (mounted) {
            mounted = false;
            await view.unmount();
        }
    }
    onTestFinished(async () => {
        await unmount();
        AppManager.shared.QRScanner = previous;
        haptic.mockRestore();
        log.mockRestore();
        await manager.database.delete();
    });
    return { context, manager, toasts, haptic, log, listen, active, unmount, canScan };
}

test.each(['deactivate', 'unmount'])('stops a late camera stream after scanner %s', async (step) => {
    const { manager, global, media } = setup();
    vi.spyOn(manager, 'syncAll').mockResolvedValue();
    vi.spyOn(manager.tickets, 'trySavePatches').mockResolvedValue();
    const delayed = pause();
    const track = document.createElement('canvas').captureStream().getVideoTracks()[0];
    const stop = vi.spyOn(track, 'stop');
    const stream = new MediaStream([track]);
    const getUserMedia = vi.fn(async () => {
        await delayed.pending;
        return stream;
    });
    media.mockReturnValue({ getUserMedia, enumerateDevices: async () => [] } as unknown as MediaDevices);
    const active = ref(true);
    const view = render(defineComponent({
        render: () => h(KeepAlive, () => active.value ? h(TicketScannerView, { webshopManager: manager, disabledProducts: [] }) : null),
    }), { global });
    onTestFinished(async () => {
        stop.mockRestore();
        track.stop();
        await manager.database.delete();
    });
    await expect.poll(() => getUserMedia.mock.calls.length).toBe(1);
    if (step === 'deactivate') {
        active.value = false;
        await nextTick();
    } else {
        await view.unmount();
    }
    delayed.resume();
    await expect.poll(() => stop.mock.calls.length).toBe(1);
});

test.each(['deactivate', 'unmount'])('stops native scanner synchronization on %s', async (step) => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    onTestFinished(() => {
        vi.useRealTimers();
    });
    const { manager, listen, active, unmount } = setupNativeScanner();
    await expect.poll(() => listen.mock.calls.length).toBe(1);
    expect(manager.syncAll).toHaveBeenCalledOnce();
    if (step === 'deactivate') {
        active.value = false;
        await nextTick();
    } else {
        await unmount();
    }
    manager.closeDatabase();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(manager.syncAll).toHaveBeenCalledOnce();
});

test('refuses a downloaded ticket when only scan permission is withdrawn', async () => {
    const { manager, listen, canScan, toasts, haptic } = setupNativeScanner(true);
    const ticket = TicketPrivate.create({ secret: 'known', orderId: '1', index: 1, total: 1 });
    await new WebshopTicketsStore({ database: manager.database }).putAll([ticket]);
    await new OrdersStore({ database: manager.database }).putAll([PrivateOrder.create({ id: ticket.orderId, number: 1, webshopId: manager.preview.id })]);
    const success = vi.spyOn(AppManager.shared, 'hapticSuccess').mockImplementation(() => {});
    onTestFinished(() => success.mockRestore());
    await expect.poll(() => listen.mock.calls.length).toBe(1);
    canScan.mockReturnValue(false);
    listen.mock.calls[0][1]({ value: 'https://example.com/tickets/known' });
    await expect.poll(() => success.mock.calls.length + haptic.mock.calls.length).toBe(1);
    expect(success).not.toHaveBeenCalled();
    expect(toasts.at(-1)?.message).toContain('geen toestemming');
    await manager.assertCachedOrderAccess(manager.syncSignal);
});

test('the scanner refuses a downloaded ticket after losing access in another tab', async () => {
    const { context, manager, toasts, listen } = setupNativeScanner();
    const ticket = TicketPrivate.create({ secret: 'known', orderId: '1', index: 1, total: 1 });
    await new WebshopTicketsStore({ database: manager.database }).putAll([ticket]);
    await new OrdersStore({ database: manager.database }).putAll([PrivateOrder.create({ id: ticket.orderId, number: 1, webshopId: manager.preview.id })]);
    await expect.poll(() => listen.mock.calls.length).toBe(1);
    const second = new WebshopManager(context, manager.preview);
    try {
        await second.rememberOrderDenial(second.syncSignal);
    } finally {
        second.closeDatabase();
    }
    const get = vi.spyOn(manager.tickets, 'get');
    const success = vi.spyOn(AppManager.shared, 'hapticSuccess').mockImplementation(() => {});
    onTestFinished(() => success.mockRestore());
    listen.mock.calls[0][1]({ value: 'https://example.com/tickets/known' });
    await expect.poll(() => toasts.at(-1)?.message).toBe(Toast.fromError(manager.orderAccessError()).message);
    expect(get).not.toHaveBeenCalled();
    expect(success).not.toHaveBeenCalled();
    expect(manager.syncAll).toHaveBeenCalledWith(expect.objectContaining({ verifyOrderAccess: true }));
});

test.each(['unknown ticket', 'missing order'])('closing the webshop while checking %s keeps the scanner silent and the database closed', async (step) => {
    const { context, manager, toasts, haptic, log, listen } = setupNativeScanner();
    const ticket = TicketPrivate.create({ secret: 'unknown', orderId: '1', index: 1, total: 1 });
    if (step === 'missing order') {
        await new WebshopTicketsStore({ database: manager.database }).putAll([ticket]);
    }
    const request = vi.fn(async () => {
        manager.closeDatabase();
        const order = PrivateOrder.create({ id: ticket.orderId, number: 1, webshopId: manager.preview.id });
        return { data: { results: [step === 'unknown ticket' ? ticket : order] } };
    });
    vi.spyOn(context, 'authenticatedServer', 'get').mockReturnValue({ request } as unknown as SessionContext['authenticatedServer']);
    await manager.database.get();
    const open = vi.spyOn(window.indexedDB, 'open');
    onTestFinished(() => open.mockRestore());
    await expect.poll(() => listen.mock.calls.length).toBe(1);
    listen.mock.calls[0][1]({ value: 'https://example.com/tickets/unknown' });
    await expect.poll(() => request.mock.calls.length).toBe(1);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect.soft(toasts).toHaveLength(0);
    expect.soft(haptic).not.toHaveBeenCalled();
    expect.soft(log).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
});

test('closing during a payment refresh skips the next ticket download and detaches the order listener', async () => {
    const { manager, preview, global } = setup();
    const payment = PrivatePayment.create({ id: crypto.randomUUID(), method: PaymentMethod.PointOfSale, price: 100 });
    const order = PrivateOrderWithTickets.create({
        id: 'a', number: 1, webshopId: preview.id,
        balanceItems: [BalanceItemWithPrivatePayments.create({
            payments: [BalanceItemPaymentWithPrivatePayment.create({ price: 100, payment })],
        })],
    });
    const tickets = vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
    const orders = vi.spyOn(manager.orders, 'fetchAllUpdated').mockImplementation(async () => {
        manager.closeDatabase();
    });
    const view = render(OrderView, {
        props: { initialOrder: order, webshopManager: manager, openTicketHandler: vi.fn() },
        global,
    });
    await expect.poll(() => tickets.mock.calls.length).toBe(1);
    await GlobalEventBus.sendEvent('paymentPatch', payment);
    expect(orders).toHaveBeenCalledOnce();
    expect.soft(tickets).toHaveBeenCalledOnce();
    await view.unmount();
    await GlobalEventBus.sendEvent('paymentPatch', payment);
    expect(orders).toHaveBeenCalledOnce();
});

test('the order detail keeps a pending local scan when an older download arrives', async () => {
    const { manager, preview, global, context } = setup(UserWithMembers.create({ email: 'scanner@example.com' }));
    vi.spyOn(context.auth, 'canAccessWebshopTickets').mockReturnValue(true);
    const ticket = TicketPrivate.create({ secret: 'offline', orderId: 'a', index: 1, total: 1 });
    vi.mocked(manager.tickets.getForOrder).mockResolvedValue([ticket.clone()]);
    vi.spyOn(manager.tickets, 'trySavePatches').mockResolvedValue();
    const download = vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
    onTestFinished(async () => {
        await manager.database.delete();
    });
    const order = PrivateOrderWithTickets.create({ id: ticket.orderId, number: 1, webshopId: preview.id });
    render(OrderView, { props: { initialOrder: order, webshopManager: manager, openTicketHandler: vi.fn() }, global });
    await expect.poll(() => download.mock.calls.length).toBe(1);
    const scannedAt = new Date();
    await manager.tickets.putPatch(TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt }));
    expect(order.tickets[0].scannedAt).toEqual(scannedAt);
    await manager.tickets.eventBus.sendEvent('fetched', [ticket]);
    expect(order.tickets[0].scannedAt).toEqual(scannedAt);
});

test.each([false, true, 'revoked'])('the seating plan highlights a newly downloaded scan without reopening (ticket first: %s)', async (ticketFirst) => {
    const { manager, preview, global, context, toasts } = setup(UserWithMembers.create({ email: 'scanner@example.com' }));
    vi.spyOn(context.auth, 'canAccessWebshopTickets').mockReturnValue(true);
    const plan = SeatingPlan.create({});
    const product = Product.create({ type: ProductType.Ticket, seatingPlanId: plan.id });
    manager.webshop!.meta.seatingPlans = [plan];
    manager.webshop!.products = [product];
    const seat = CartReservedSeat.create({ section: plan.sections[0].id, row: 'A', seat: '1' });
    const item = CartItem.create({ product, productPrice: product.prices[0], seats: [seat] });
    const order = PrivateOrderWithTickets.create({ id: 'a', number: 1, webshopId: preview.id });
    order.data.cart.items = [item];
    const ticket = TicketPrivate.create({ secret: 'seat', itemId: item.id, orderId: order.id, index: 1, total: 1, seat });
    order.tickets = ticketFirst ? [] : [ticket.clone()];
    vi.mocked(manager.tickets.getForOrder).mockRestore();
    vi.spyOn(manager, 'getAllOrdersWithPatchedTickets').mockResolvedValue(ticketFirst ? [] : [order]);
    vi.spyOn(manager.orders, 'fetchAllUpdated').mockResolvedValue();
    vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
    const save = vi.spyOn(manager.tickets, 'trySavePatches').mockResolvedValue();
    onTestFinished(async () => {
        await manager.database.delete();
    });
    const view = render(WebshopSeatingView, {
        props: { webshopManager: manager },
        global: {
            ...global,
            stubs: {
                ...global.stubs,
                LoadingViewTransition: { template: '<slot />' },
                SeatSelectionBox: {
                    props: ['highlightSeats', 'onClickSeat'],
                    setup(options) {
                        return () => h('button', { 'data-testid': 'scanned', 'onClick': () => options.onClickSeat(seat) }, options.highlightSeats.map((s: CartReservedSeat) => s.seat).join());
                    },
                },
            },
        },
    });
    await expect.poll(() => save.mock.calls.length).toBe(1);
    const highlighted = () => view.container.querySelector('[data-testid=scanned]')?.textContent;
    if (!ticketFirst) {
        await expect.poll(highlighted).toBe('');
    }
    ticket.scannedAt = new Date();
    await new WebshopTicketsStore({ database: manager.database }).putAll([ticket]);
    await manager.tickets.eventBus.sendEvent('fetched', [ticket]);
    if (ticketFirst) {
        await manager.orders.eventBus.sendEvent('fetched', [order]);
        await manager.tickets.fetchAllUpdated();
    }
    await expect.poll(highlighted).toBe('1');
    if (ticketFirst === 'revoked') {
        const second = new WebshopManager(context, preview);
        try {
            await second.rememberOrderDenial(second.syncSignal);
            await expect.poll(highlighted).toBe('');
            const before = toasts.length;
            view.container.querySelector<HTMLElement>('[data-testid=scanned]')!.click();
            expect(toasts).toHaveLength(before);
            await manager.orders.eventBus.sendEvent('fetched', [order]);
            expect(highlighted()).toBe('');
        } finally {
            second.closeDatabase();
        }
        return;
    }
    await manager.tickets.putPatch(TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt: null }));
    await expect.poll(highlighted).toBe('');
    await manager.tickets.eventBus.sendEvent('fetched', [ticket]);
    expect(highlighted()).toBe('');
});

test('closing the seating plan cancels its pending webshop GET before saving', async () => {
    const { manager, context, global, toasts } = setup();
    vi.mocked(manager.loadWebshopIfNeeded).mockRestore();
    vi.spyOn(manager, 'getAllOrdersWithPatchedTickets').mockResolvedValue([]);
    vi.spyOn(manager.orders, 'fetchAllUpdated').mockResolvedValue();
    vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
    vi.spyOn(manager.tickets, 'trySavePatches').mockResolvedValue();
    const pending = pause();
    const cancel = vi.fn();
    const request = vi.fn(async ({ bag }: { bag?: RequestBag }) => {
        if (bag) {
            vi.spyOn(bag, 'cancel').mockImplementation(cancel);
        }
        await pending.pending;
        return { data: manager.webshop!.clone() };
    });
    vi.spyOn(context, 'authenticatedServer', 'get').mockReturnValue({ request } as unknown as SessionContext['authenticatedServer']);
    const load = vi.spyOn(manager, 'loadWebshop');
    const save = vi.spyOn(manager, 'saveToDatabase');
    const open = vi.spyOn(window.indexedDB, 'open');
    const log = vi.spyOn(console, 'error');
    onTestFinished(async () => {
        pending.resume();
        open.mockRestore();
        log.mockRestore();
        await manager.database.delete();
    });
    render(WebshopSeatingView, { props: { webshopManager: manager }, global });
    await expect.poll(() => request.mock.calls.length).toBe(1);
    manager.closeDatabase();
    pending.resume();
    await load.mock.results[0].value.catch(() => {});
    expect.soft(cancel).toHaveBeenCalledOnce();
    expect.soft(save).not.toHaveBeenCalled();
    expect.soft(open).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
    expect(toasts).toHaveLength(0);
});

test('closing the scanner setup during its first sync is silent', async () => {
    const { manager, global, toasts } = setup();
    const docs = vi.spyOn(LocalizedDomains, 'getDocs').mockReturnValue('https://example.com/tickets');
    onTestFinished(() => docs.mockRestore());
    const signal = manager.syncSignal;
    const sync = vi.spyOn(manager, 'syncAll').mockImplementationOnce(async () => {
        manager.closeDatabase();
        signal.throwIfAborted();
    });
    const log = vi.spyOn(console, 'error');
    onTestFinished(async () => {
        log.mockRestore();
        await manager.database.delete();
    });
    render(TicketScannerSetupView, { props: { webshopManager: manager }, global });
    await expect.poll(() => sync.mock.settledResults[0]?.type).toBe('rejected');
    expect(log).not.toHaveBeenCalled();
    expect(toasts).toHaveLength(0);
});

test.each(['before opening', 'while reading', 'on navigation'])('the order detail respects access lost in another tab %s', async (step) => {
    const { manager, preview, global, context, toasts } = setup(UserWithMembers.create({ email: 'orders@example.com' }));
    const second = new WebshopManager(context, preview);
    onTestFinished(async () => {
        second.closeDatabase();
        await manager.database.delete();
    });
    const first = PrivateOrderWithTickets.create({ id: 'a', number: 1, webshopId: preview.id });
    const next = PrivateOrderWithTickets.create({ id: 'b', number: 2, webshopId: preview.id });
    const ticket = TicketPrivate.create({ secret: 'cached', orderId: 'a', index: 1, total: 1 });
    const download = vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
    const revoke = () => second.rememberOrderDenial(second.syncSignal);
    if (step === 'before opening') {
        await revoke();
    } else if (step === 'while reading') {
        vi.mocked(manager.tickets.getForOrder).mockImplementationOnce(async () => {
            await revoke();
            return [ticket];
        });
    }
    const props = { initialOrder: first, webshopManager: manager, openTicketHandler: vi.fn() };
    const view = render(OrderView, { props, global });
    if (step === 'on navigation') {
        await expect.poll(() => download.mock.calls.length).toBe(1);
        await revoke();
        await view.rerender({ ...props, initialOrder: next });
    }
    await expect.poll(() => toasts.at(-1)?.message).toBe(Toast.fromError(manager.orderAccessError()).message);
    expect(view.container.querySelector('[data-testid="order-view"]')).toBeNull();
    expect(manager.tickets.getForOrder).toHaveBeenCalledTimes(step === 'before opening' ? 0 : 1);
    expect(download).toHaveBeenCalledTimes(step === 'on navigation' ? 1 : 0);
    expect(first.tickets).toEqual([]);
});

test('the scanner setup only recovers legacy scans after explicit confirmation by an authorized account', async () => {
    const { manager, preview, context, global } = setup(UserWithMembers.create({ email: 'owner@example.com' }));
    const ticket = TicketPrivate.create({ secret: 'old', orderId: 'a', index: 1, total: 1 });
    const patch = TicketPrivate.patch({ secret: ticket.secret, id: ticket.id, scannedAt: new Date() });
    const docs = vi.spyOn(LocalizedDomains, 'getDocs').mockReturnValue('https://example.com/tickets');
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const visitor = new SessionContext(context.organization, context.platform);
    visitor.user = UserWithMembers.create({ email: 'visitor@example.com' });
    const second = new WebshopManager(visitor, preview);
    onTestFinished(async () => {
        confirm.mockRestore();
        docs.mockRestore();
        second.closeDatabase();
        await manager.database.delete();
    });
    await new Promise<void>((resolve, reject) => {
        const open = indexedDB.open(manager.database.databaseName, Version - 1);
        open.onupgradeneeded = () => {
            open.result.createObjectStore('orders', { keyPath: 'value.id' });
            open.result.createObjectStore('tickets', { keyPath: 'secret' });
            open.result.createObjectStore('settings');
            open.result.createObjectStore('ticketPatches', { keyPath: 'secret' }).put(patch.encode({ version: Version - 1 }));
        };
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
            open.result.close();
            resolve();
        };
    });
    await new WebshopTicketsStore({ database: manager.database }).putAll([ticket]);
    vi.spyOn(manager, 'syncAll').mockResolvedValue();
    vi.spyOn(manager.tickets, 'trySavePatches').mockResolvedValue();
    vi.spyOn(context.auth, 'canAccessWebshopTickets').mockReturnValue(true);
    vi.spyOn(visitor.auth, 'canAccessWebshop').mockReturnValue(true);
    vi.spyOn(visitor.auth, 'canAccessWebshopTickets').mockReturnValue(true);
    vi.spyOn(second, 'syncAll').mockResolvedValue();
    vi.spyOn(second, 'loadWebshopIfNeeded').mockResolvedValue(manager.webshop!);
    vi.spyOn(second.tickets, 'trySavePatches').mockResolvedValue();
    const first = render(TicketScannerSetupView, { props: { webshopManager: second }, global: { ...global, provide: { $context: visitor } } });
    await expect.poll(() => confirm.mock.calls.length).toBe(1);
    expect((await second.tickets.get(ticket.secret))?.scannedAt).toBeNull();
    await first.unmount();
    render(TicketScannerSetupView, { props: { webshopManager: manager }, global });
    await expect.poll(() => confirm.mock.calls.length).toBe(2);
    await expect.poll(async () => (await manager.tickets.get(ticket.secret))?.scannedAt).toEqual(patch.scannedAt);
    expect((await second.tickets.get(ticket.secret))?.scannedAt).toBeNull();
    expect(await manager.database.getItemFromStore({ storeName: 'ticketPatches', id: ticket.secret })).toBeUndefined();
    expect(manager.tickets.trySavePatches).toHaveBeenCalledOnce();
});

test.each(['background check', 'payment refresh'])('hides an open order without tickets after access loss during a %s', async (step) => {
    const { manager, preview, global, context, toasts } = setup(UserWithMembers.create({ email: 'orders@example.com' }));
    preview.meta.ticketType = WebshopTicketType.None;
    const second = new WebshopManager(context, preview);
    onTestFinished(async () => {
        second.closeDatabase();
        await manager.database.delete();
    });
    const payment = PrivatePayment.create({ id: crypto.randomUUID(), method: PaymentMethod.PointOfSale, price: 100 });
    const order = PrivateOrderWithTickets.create({
        id: 'a', number: 1, webshopId: preview.id,
        balanceItems: [BalanceItemWithPrivatePayments.create({
            payments: [BalanceItemPaymentWithPrivatePayment.create({ price: 100, payment })],
        })],
    });
    const view = render(OrderView, {
        props: { initialOrder: order, webshopManager: manager, openTicketHandler: vi.fn() },
        global,
    });
    const detail = () => view.container.querySelector('[data-testid="order-view"]');
    await expect.poll(detail).not.toBeNull();
    expect(manager.tickets.getForOrder).not.toHaveBeenCalled();
    if (step === 'background check') {
        vi.spyOn(second, 'verifyOrderAccess').mockRejectedValue(second.orderAccessError());
        await expect(second.checkOrderAccess()).rejects.toMatchObject({ code: 'permission_denied' });
    } else {
        vi.spyOn(manager.orders, 'fetchAllUpdated').mockRejectedValue(manager.orderAccessError());
        await GlobalEventBus.sendEvent('paymentPatch', payment);
    }
    await expect.poll(detail).toBeNull();
    await expect(second.assertCachedOrderAccess(second.syncSignal)).rejects.toMatchObject({ code: 'permission_denied' });
    expect(toasts.map(toast => toast.message)).toEqual([Toast.fromError(manager.orderAccessError()).message]);
});

test.each([false, true])('closes the visible ticket after access loss in another tab (scanned: %s)', async (scanned) => {
    const { manager, preview, context, global } = setup(UserWithMembers.create({ email: 'scanner@example.com' }));
    const second = new WebshopManager(context, preview);
    onTestFinished(async () => {
        second.closeDatabase();
        await manager.database.delete();
    });
    const pop = vi.fn().mockResolvedValue(undefined);
    const order = PrivateOrderWithTickets.create({ id: 'a', number: 1, webshopId: preview.id });
    const ticket = TicketPrivate.create({ orderId: order.id, secret: 'private-ticket', index: 1, total: 1, scannedAt: scanned ? new Date() : null });
    const options = {
        props: { webshopManager: manager, order, ticket, openTicketHandler: vi.fn() },
        global: {
            ...global,
            provide: { ...global.provide, $organizationManager: new OrganizationManager(context), reactive_navigation_pop: pop },
            stubs: { ...global.stubs, STToolbar: true },
        },
    };
    const screen = scanned ? render(TicketAlreadyScannedView, options) : render(ValidTicketView, options);
    const visible = () => !!screen.container.querySelector('[data-testid$="ticket-view"], [data-testid="ticket-already-scanned-view"]');
    await expect.poll(visible).toBe(true);
    await second.rememberOrderDenial(second.syncSignal);
    await expect.poll(visible).toBe(false);
    expect(pop).toHaveBeenCalledOnce();
});

test.each(['open window', 'single PDF', 'all PDFs', 'before saving'])('protects the separate ticket window after access loss in another tab (%s)', async (step) => {
    const { manager, preview, context, global, toasts } = setup(UserWithMembers.create({ email: 'orders@example.com' }));
    const second = new WebshopManager(context, preview);
    onTestFinished(async () => {
        second.closeDatabase();
        await manager.database.delete();
    });
    downloadPdf.mockClear();
    vi.spyOn(context.auth, 'canAccessWebshopTickets').mockReturnValue(false);
    const pop = vi.fn().mockResolvedValue(undefined);
    const order = PrivateOrderWithTickets.create({ id: 'a', number: 1, webshopId: preview.id });
    order.tickets = [TicketPrivate.create({ orderId: order.id, secret: 'private-ticket', index: 1, total: 1 })];
    const view = render(OrderTicketsView, {
        props: { webshopManager: manager, initialOrder: order, openTicketHandler: vi.fn() },
        global: {
            ...global,
            provide: { ...global.provide, $organizationManager: new OrganizationManager(context), reactive_navigation_pop: pop },
        },
    });
    const row = () => view.container.querySelector<HTMLElement>('[data-testid="ticket-row"]');
    await expect.poll(row).not.toBeNull();
    if (step === 'open window') {
        await second.rememberOrderDenial(second.syncSignal);
    } else {
        const button = step === 'single PDF' ? row() : view.container.querySelector<HTMLElement>('button.primary');
        button!.click();
        await expect.poll(() => downloadPdf.mock.calls.length).toBe(1);
        const [canSave] = downloadPdf.mock.calls[0];
        downloadPdf.mockClear();

        // The refusal is already stored, but the notification has not reached this window yet.
        await second.settings.set(`orderAccessDenied:${context.user!.id}`, crypto.randomUUID());
        if (step === 'before saving') {
            expect(await canSave?.()).toBe(false);
        } else {
            button!.click();
        }
        await expect.poll(() => toasts.at(-1)?.message).toBe(Toast.fromError(manager.orderAccessError()).message);
    }
    await expect.poll(row).toBeNull();
    expect(pop).toHaveBeenCalledOnce();
    expect(downloadPdf).not.toHaveBeenCalled();
});

test('an offline scanner warns about an unclaimed legacy scan instead of admitting the ticket', async () => {
    const { manager, toasts, listen } = setupNativeScanner(true);
    const ticket = TicketPrivate.create({ secret: 'legacy', orderId: '1', index: 1, total: 1 });
    await new WebshopTicketsStore({ database: manager.database }).putAll([ticket]);
    await new OrdersStore({ database: manager.database }).putAll([PrivateOrder.create({ id: ticket.orderId, number: 1, webshopId: manager.preview.id })]);
    const patch = TicketPrivate.patch({ secret: ticket.secret, id: ticket.id, scannedAt: new Date() });
    const db = await manager.database.get();
    const transaction = db.transaction('ticketPatches', 'readwrite');
    transaction.objectStore('ticketPatches').put(patch.encode({ version: Version - 1 }));
    await new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error);
    });
    const warning = vi.spyOn(AppManager.shared, 'hapticWarning').mockImplementation(() => {});
    const success = vi.spyOn(AppManager.shared, 'hapticSuccess').mockImplementation(() => {});
    onTestFinished(() => {
        warning.mockRestore();
        success.mockRestore();
    });
    await expect.poll(() => listen.mock.calls.length).toBe(1);
    expect(manager.syncAll).toHaveBeenCalled();
    listen.mock.calls[0][1]({ value: 'https://example.com/tickets/legacy' });
    await expect.poll(() => warning.mock.calls.length + success.mock.calls.length).toBe(1);
    expect(success).not.toHaveBeenCalled();
    expect(toasts.at(-1)?.message).toContain('ticketwijziging');
    expect(await manager.database.getItemFromStore({ storeName: 'ticketPatches', id: ticket.secret })).toEqual(patch.encode({ version: Version - 1 }));
    expect(manager.tickets.trySavePatches).not.toHaveBeenCalled();
});

test.each([true, false])('an offline scanner checks for an unsent scan on another account (same ticket: %s)', async (sameTicket) => {
    const { context, manager, listen, toasts } = setupNativeScanner(true);
    vi.spyOn(context.auth, 'canAccessWebshopTickets').mockReturnValue(true);
    const previous = new SessionContext(context.organization, context.platform);
    previous.user = UserWithMembers.create({ email: 'previous@example.com' });
    vi.spyOn(previous.auth, 'canAccessWebshop').mockReturnValue(true);
    vi.spyOn(previous.auth, 'canAccessWebshopTickets').mockReturnValue(true);
    const owner = new WebshopManager(previous, manager.preview);
    vi.spyOn(owner.tickets, 'trySavePatches').mockResolvedValue();
    const warning = vi.spyOn(AppManager.shared, 'hapticWarning').mockImplementation(() => {});
    const success = vi.spyOn(AppManager.shared, 'hapticSuccess').mockImplementation(() => {});
    onTestFinished(() => {
        warning.mockRestore();
        success.mockRestore();
        owner.closeDatabase();
    });
    const ticket = TicketPrivate.create({ secret: 'shared', orderId: '1', index: 1, total: 1 });
    await new WebshopTicketsStore({ database: manager.database }).putAll([ticket]);
    await new OrdersStore({ database: manager.database }).putAll([PrivateOrder.create({ id: ticket.orderId, number: 1, webshopId: manager.preview.id })]);
    const scannedAt = new Date();
    const other = TicketPrivate.create({ secret: 'another', orderId: '2', index: 1, total: 1 });
    await owner.tickets.putPatch(TicketPrivate.patch({ secret: other.secret, id: other.id, scannedAt }));
    if (sameTicket) {
        await owner.tickets.putPatch(TicketPrivate.patch({ secret: ticket.secret, id: ticket.id, scannedAt, scannedBy: 'Previous scanner' }));
    }
    await expect.poll(() => listen.mock.calls.length).toBe(1);
    listen.mock.calls[0][1]({ value: 'https://example.com/tickets/shared' });
    await expect.poll(() => warning.mock.calls.length + success.mock.calls.length).toBe(1);
    if (!sameTicket) {
        expect(success).toHaveBeenCalledOnce();
        return;
    }
    expect(success).not.toHaveBeenCalled();
    expect(toasts.at(-1)?.message).not.toContain('Previous scanner');
    expect((await manager.tickets.get(ticket.secret))?.scannedAt).toBeNull();
    expect(manager.tickets.trySavePatches).not.toHaveBeenCalled();
    expect((await owner.tickets.get(ticket.secret))?.scannedAt).toEqual(scannedAt);
});

test('the order detail loads local and downloaded tickets while the webshop is loading', async () => {
    const { manager, preview, global } = setup(UserWithMembers.create({ email: 'scanner@example.com' }));
    const shop = manager.webshop!;
    manager.webshop = null;
    const pending = pause();
    vi.mocked(manager.loadWebshopIfNeeded).mockImplementation(async () => {
        await pending.pending;
        manager.webshop = shop;
        return shop;
    });
    const ticket = TicketPrivate.create({ secret: 'offline', orderId: 'a', index: 1, total: 1 });
    vi.mocked(manager.tickets.getForOrder).mockResolvedValue([ticket]);
    const download = vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
    onTestFinished(async () => {
        await manager.database.delete();
    });
    const order = PrivateOrderWithTickets.create({ id: ticket.orderId, number: 1, webshopId: preview.id });
    render(OrderView, { props: { initialOrder: order, webshopManager: manager, openTicketHandler: vi.fn() }, global });
    await expect.poll(() => vi.mocked(manager.loadWebshopIfNeeded).mock.calls.length).toBe(1);
    pending.resume();
    await expect.poll(() => order.tickets.map(t => t.secret)).toEqual([ticket.secret]);
    expect(manager.tickets.getForOrder).toHaveBeenCalledOnce();
    await expect.poll(() => download.mock.calls.length).toBe(1);
});

test('the manual ticket detail does not admit a ticket pending on another account', async () => {
    const { manager, preview, context, global, toasts } = setup(UserWithMembers.create({ email: 'scanner@example.com' }));
    const previous = new SessionContext(context.organization, context.platform);
    previous.user = UserWithMembers.create({ email: 'previous@example.com' });
    vi.spyOn(previous.auth, 'canAccessWebshop').mockReturnValue(true);
    vi.spyOn(previous.auth, 'canAccessWebshopTickets').mockReturnValue(true);
    const owner = new WebshopManager(previous, preview);
    vi.spyOn(owner.tickets, 'trySavePatches').mockResolvedValue();
    onTestFinished(async () => {
        owner.closeDatabase();
        await manager.database.delete();
    });
    const pop = vi.fn().mockResolvedValue(undefined);
    const order = PrivateOrderWithTickets.create({ id: 'a', number: 1, webshopId: preview.id });
    const ticket = TicketPrivate.create({ orderId: order.id, secret: 'private-ticket', index: 1, total: 1 });
    await owner.tickets.putPatch(TicketPrivate.patch({ secret: ticket.secret, id: ticket.id, scannedAt: new Date(), scannedBy: 'Previous scanner' }));
    const screen = render(ValidTicketView, {
        props: { webshopManager: manager, order, ticket, openTicketHandler: vi.fn() },
        global: {
            ...global,
            provide: { ...global.provide, $organizationManager: new OrganizationManager(context), reactive_navigation_pop: pop },
            stubs: { ...global.stubs, STToolbar: true },
        },
    });
    const valid = () => screen.container.querySelector('[data-testid="valid-ticket-view"]');
    await expect.poll(() => !!valid() || pop.mock.calls.length > 0).toBe(true);
    expect(valid()).toBeNull();
    expect(pop).toHaveBeenCalledOnce();
    expect(toasts.at(-1)?.message).toContain('ander account');
    expect(toasts.at(-1)?.message).not.toContain('Previous scanner');
});

test.each(['revoked', 'write failed', 'second window', 'simultaneous clicks', 'double click'])('protects the open ticket scan button (%s)', async (step) => {
    const { manager, preview, context, global, toasts } = setup(UserWithMembers.create({ email: 'scanner@example.com' }));
    const canScan = ref(true);
    vi.spyOn(context.auth, 'canAccessWebshopTickets').mockImplementation(() => canScan.value);
    const second = new WebshopManager(context, preview);
    vi.spyOn(manager.tickets, 'trySavePatches').mockResolvedValue();
    vi.spyOn(second.tickets, 'trySavePatches').mockResolvedValue();
    vi.spyOn(second, 'loadWebshopIfNeeded').mockResolvedValue(manager.webshop!);
    second.webshop = manager.webshop;
    onTestFinished(async () => {
        second.closeDatabase();
        await manager.database.delete();
    });
    const order = PrivateOrderWithTickets.create({ id: 'a', number: 1, webshopId: preview.id });
    const ticket = TicketPrivate.create({ orderId: order.id, secret: 'shared', index: 1, total: 1 });
    await new WebshopTicketsStore({ database: manager.database }).putAll([ticket]);

    function open(shop: WebshopManager) {
        const pop = vi.fn().mockResolvedValue(undefined);
        const view = render(ValidTicketView, {
            props: { webshopManager: shop, order, ticket: ticket.clone(), openTicketHandler: vi.fn() },
            global: {
                ...global,
                provide: { ...global.provide, $organizationManager: new OrganizationManager(context), reactive_navigation_pop: pop },
                directives: { longPress: {}, copyable: {}, tooltip: {} },
            },
        });
        const button = () => view.container.querySelector<HTMLButtonElement>('[data-testid="scan-button"]');
        return { button, pop };
    }

    const first = open(manager);
    await expect.poll(first.button).not.toBeNull();
    if (step === 'revoked') {
        canScan.value = false;
        await nextTick();
        expect(first.button()).toBeNull();
        return;
    }
    if (step === 'write failed') {
        const error = new SimpleError({ code: 'permission_denied', message: 'Rejected', human: 'Scan geweigerd' });
        vi.spyOn(manager.tickets, 'putPatch').mockRejectedValueOnce(error);
        first.button()!.click();
        await expect.poll(() => toasts.at(-1)?.message).toBe(Toast.fromError(error).message);
        expect(first.pop).not.toHaveBeenCalled();
        return;
    }

    if (step === 'double click') {
        const save = vi.spyOn(manager.tickets, 'putPatch');
        first.button()!.click();
        first.button()!.click();
        await Promise.allSettled(save.mock.results.map(result => result.value));
        await expect.poll(() => first.pop.mock.calls.length).toBeGreaterThan(0);
        expect.soft(save).toHaveBeenCalledOnce();
        expect.soft(first.pop).toHaveBeenCalledOnce();
        expect(toasts).toHaveLength(0);
        return;
    }

    const other = open(second);
    await expect.poll(other.button).not.toBeNull();
    first.button()!.click();
    if (step === 'simultaneous clicks') {
        other.button()!.click();
        const writes = () => vi.mocked(manager.tickets.trySavePatches).mock.calls.length + vi.mocked(second.tickets.trySavePatches).mock.calls.length;
        await expect.poll(() => writes() + toasts.length).toBe(2);
        expect(writes()).toBe(1);
        expect(toasts.at(-1)?.message).toContain('al gescand');
        return;
    }
    await expect.poll(() => first.pop.mock.calls.length).toBe(1);
    const scanned = await manager.tickets.get(ticket.secret);
    expect(scanned?.scannedAt).toBeInstanceOf(Date);
    other.button()!.click();
    await expect.poll(() => other.pop.mock.calls.length + toasts.length).toBeGreaterThan(0);
    expect(second.tickets.trySavePatches).not.toHaveBeenCalled();
    expect((await second.tickets.get(ticket.secret))?.scannedAt).toEqual(scanned?.scannedAt);
    expect(toasts.at(-1)?.message).toContain('al gescand');
});

test.each(['deactivate', 'unmount'])('ignores a late decoded image after scanner %s', async (step) => {
    const { manager, global, media } = setup();
    vi.spyOn(manager, 'syncAll').mockResolvedValue();
    vi.spyOn(manager.tickets, 'trySavePatches').mockResolvedValue();
    const delayed = pause();
    const stream = document.createElement('canvas').captureStream();
    media.mockReturnValue({ getUserMedia: async () => stream, enumerateDevices: async () => [] } as unknown as MediaDevices);
    const scanner: { scanImage: (video: HTMLVideoElement, options: { returnDetailedScanResult: true }) => Promise<QrScanner.ScanResult> } = QrScanner;
    const decode = vi.spyOn(scanner, 'scanImage').mockImplementation(async () => {
        await delayed.pending;
        return { data: 'https://example.com/tickets/late', cornerPoints: [] };
    });
    const engine = vi.spyOn(QrScanner, 'createQrEngine').mockResolvedValue({} as Awaited<ReturnType<typeof QrScanner.createQrEngine>>);
    const active = ref(true);
    const view = render(defineComponent({
        render: () => h(KeepAlive, () => active.value ? h(TicketScannerView, { webshopManager: manager, disabledProducts: [] }) : null),
    }), { global });
    onTestFinished(async () => {
        decode.mockRestore();
        engine.mockRestore();
        stream.getTracks().forEach(track => track.stop());
        await manager.database.delete();
    });
    const video = view.container.querySelector('video')!;
    for (const key of ['videoWidth', 'videoHeight', 'offsetWidth', 'offsetHeight']) {
        Object.defineProperty(video, key, { value: 320 });
    }
    await expect.poll(() => decode.mock.calls.length).toBe(1);
    if (step === 'deactivate') {
        active.value = false;
        await nextTick();
    } else {
        await view.unmount();
        manager.closeDatabase();
    }
    const access = vi.spyOn(manager, 'assertCachedOrderAccess').mockResolvedValue();
    delayed.resume();
    await decode.mock.results[0].value;
    expect(access).not.toHaveBeenCalled();
});

test.each(['scan', 'delete', 'deactivate', 'unmount'])('rechecks the scanner after a delayed order lookup (%s)', async (step) => {
    const { manager, context, active, unmount, listen, haptic } = setupNativeScanner();
    const ticket = TicketPrivate.create({ secret: 'delayed', orderId: '1', index: 1, total: 1 });
    await new WebshopTicketsStore({ database: manager.database }).putAll([ticket]);
    const second = new WebshopManager(context, manager.preview);
    vi.spyOn(second.tickets, 'trySavePatches').mockResolvedValue();
    const delayed = pause();
    const read = vi.spyOn(manager.orders, 'get').mockImplementationOnce(async () => {
        await delayed.pending;
        return PrivateOrder.create({ id: ticket.orderId, number: 1, webshopId: manager.preview.id });
    });
    const success = vi.spyOn(AppManager.shared, 'hapticSuccess').mockImplementation(() => {});
    const warning = vi.spyOn(AppManager.shared, 'hapticWarning').mockImplementation(() => {});
    onTestFinished(() => {
        success.mockRestore();
        warning.mockRestore();
        second.closeDatabase();
    });
    await expect.poll(() => listen.mock.calls.length).toBe(1);
    listen.mock.calls[0][1]({ value: 'https://example.com/tickets/delayed' });
    await expect.poll(() => read.mock.calls.length).toBe(1);
    if (step === 'scan') {
        await second.tickets.putPatch(TicketPrivate.patch({ secret: ticket.secret, id: ticket.id, scannedAt: new Date() }));
    } else if (step === 'delete') {
        ticket.deletedAt = new Date();
        await new WebshopTicketsStore({ database: second.database }).putAll([ticket]);
    } else if (step === 'deactivate') {
        active.value = false;
        await nextTick();
    } else {
        await unmount();
    }
    const access = vi.spyOn(manager, 'assertCachedOrderAccess');
    delayed.resume();
    if (step === 'deactivate' || step === 'unmount') {
        await read.mock.results[0].value;
        await nextTick();
        expect(access).not.toHaveBeenCalled();
        expect(haptic).not.toHaveBeenCalled();
    } else {
        await expect.poll(() => success.mock.calls.length + warning.mock.calls.length + haptic.mock.calls.length).toBe(1);
        expect(step === 'scan' ? warning : haptic).toHaveBeenCalledOnce();
    }
    expect(success).not.toHaveBeenCalled();
});
