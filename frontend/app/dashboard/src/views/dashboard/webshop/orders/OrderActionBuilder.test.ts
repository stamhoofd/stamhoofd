import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import type { InMemoryTableAction } from '@stamhoofd/components/tables/classes/TableAction.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { BalanceItemWithPrivatePayments, OrderStatus, PrivateOrder } from '@stamhoofd/structures';
import { afterEach, expect, test, vi } from 'vitest';
import { OrderActionBuilder } from './OrderActionBuilder';

const stock = 'De voorraad komt opnieuw vrij en de tickets worden ongeldig.';
const open = 'Het openstaande bedrag vervalt.';
const refund = 'Reeds betaalde bedragen worden niet automatisch terugbetaald: dat moet je zelf doen.';
const email = 'Hiervan wordt geen e-mail verstuurd: je moet dit zelf communiceren.';

afterEach(() => {
    vi.restoreAllMocks();
    Toast.removeListener('test');
});

function setup() {
    const putPatches = vi.fn(async (patches: { changes: { patch: { id: string; status: OrderStatus } }[] }) => {
        return patches.changes.map(({ patch }) => PrivateOrder.create({ id: patch.id, status: patch.status }));
    });
    const builder = new OrderActionBuilder({
        webshopManager: {
            preview: { hasTickets: true },
            orders: { putPatches },
            syncSignal: new AbortController().signal,
            assertCachedOrderAccess: vi.fn(),
            backgroundReloadWebshop: vi.fn(),
        },
    } as unknown as ConstructorParameters<typeof OrderActionBuilder>[0]);

    const cancelAction = builder.getStatusActions().find(a => a.destructive) as InMemoryTableAction<PrivateOrder>;
    const toasts: string[] = [];
    Toast.addListener('test', toast => toasts.push(toast.message));
    return { builder, putPatches, cancelAction, toasts };
}

function createOrder({ id, price, paid, status }: { id?: string; price: number; paid: number; status?: OrderStatus }) {
    const order = PrivateOrder.create({ id: id ?? 'order', number: 124, status: status ?? OrderStatus.Created });
    order.data.customer.firstName = 'Lotte';
    order.data.customer.lastName = 'Voorbeeld';
    order.data.administrationFee = price;
    order.balanceItems = [BalanceItemWithPrivatePayments.create({ pricePaid: paid })];
    return order;
}

test('declining the confirmation leaves the order status unchanged', async () => {
    const order = createOrder({ price: 10_0000, paid: 0 });
    const { putPatches, cancelAction, toasts } = setup();
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(false);

    await cancelAction.handler([order], false);

    expect(confirm).toHaveBeenCalledOnce();
    expect(putPatches).not.toHaveBeenCalled();
    expect(order.status).toBe(OrderStatus.Created);
    expect(toasts).toEqual([]);
});

test('does not cancel when the selection changed during the confirmation', async () => {
    const order = createOrder({ price: 10_0000, paid: 0 });
    const { putPatches, cancelAction } = setup();
    vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);

    await cancelAction.handler([order], false, async () => false);

    expect(putPatches).not.toHaveBeenCalled();
    expect(order.status).toBe(OrderStatus.Created);
});

test('confirming cancels the orders that are not cancelled yet and mentions how many', async () => {
    const orders = [
        createOrder({ id: 'first', price: 10_0000, paid: 0 }),
        createOrder({ id: 'second', price: 10_0000, paid: 10_0000, status: OrderStatus.Prepared }),
        createOrder({ id: 'third', price: 10_0000, paid: 0, status: OrderStatus.Canceled }),
    ];
    const { putPatches, cancelAction, toasts } = setup();
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);

    await cancelAction.handler(orders, false);

    expect(confirm.mock.calls[0][0].title).toBe('2 bestellingen annuleren?');
    expect(confirm.mock.calls[0][0].description).toBe([stock, open, refund, email].join('\n\n'));
    expect(putPatches).toHaveBeenCalledOnce();
    expect(orders.map(o => o.status)).toEqual([OrderStatus.Canceled, OrderStatus.Canceled, OrderStatus.Canceled]);
    expect(toasts).toEqual([$t('%VI')]);
});

test.each([
    { name: 'free', price: 0, paid: 0, expected: [stock, email] },
    { name: 'unpaid', price: 10_0000, paid: 0, expected: [stock, open, email] },
    { name: 'partly paid', price: 10_0000, paid: 4_0000, expected: [stock, open, refund, email] },
    { name: 'paid', price: 10_0000, paid: 10_0000, expected: [stock, refund, email] },
])('names the consequences for a $name order', async ({ price, paid, expected }) => {
    const order = createOrder({ price, paid });
    const { builder } = setup();
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(false);

    await builder.markAs([order], OrderStatus.Canceled);

    expect(confirm.mock.calls[0][0].title).toBe('Bestelling 124 (Lotte Voorbeeld) annuleren?');
    expect(confirm.mock.calls[0][0].description).toBe(expected.join('\n\n'));
});

test('leaves a missing number or customer name out of the title', async () => {
    const { builder } = setup();
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(false);

    const withoutName = createOrder({ price: 0, paid: 0 });
    withoutName.data.customer.firstName = '';
    withoutName.data.customer.lastName = '';
    await builder.markAs([withoutName], OrderStatus.Canceled);

    const withoutNumber = createOrder({ price: 0, paid: 0 });
    withoutNumber.number = null;
    await builder.markAs([withoutNumber], OrderStatus.Canceled);

    expect(confirm.mock.calls.map(call => call[0].title)).toEqual(['Bestelling 124 annuleren?', 'Deze bestelling annuleren?']);
});

test('does not ask for confirmation for other statuses or already cancelled orders', async () => {
    const canceled = createOrder({ id: 'canceled', price: 10_0000, paid: 0, status: OrderStatus.Canceled });
    const created = createOrder({ id: 'created', price: 10_0000, paid: 0 });
    const { builder, putPatches } = setup();
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(false);

    await builder.markAs([canceled], OrderStatus.Canceled);
    await builder.markAs([created], OrderStatus.Prepared);

    expect(confirm).not.toHaveBeenCalled();
    expect(putPatches).toHaveBeenCalledTimes(2);
    expect(created.status).toBe(OrderStatus.Prepared);
});

test.each([
    ['', 'Notities toevoegen'],
    ['Bel aan.', 'Notities bewerken'],
])('the menu of an order with the notes "%s" has the action %s', async (comments, name) => {
    const { builder } = setup();
    const edit = vi.spyOn(builder, 'editOrder').mockResolvedValue();
    const order = createOrder({ price: 0, paid: 0 });
    order.data.comments = comments;
    const action = builder.getCommentsAction(order) as InMemoryTableAction<PrivateOrder>;

    expect(action.name).toBe(name);
    await action.handler([order], false);
    expect(edit).toHaveBeenCalledExactlyOnceWith(order, 'comments');
});
