import { SQLDateAddSeconds } from '@stamhoofd/node-sql';
import { STExpect } from '@stamhoofd/test-utils';
import { randomUUID } from 'node:crypto';
import { countUnits, createSale, expire, getStatus, reserve, setCart } from '../tests/helpers.js';
import { getCart } from './cart.js';
import { now } from './database.js';
import { Reservation } from './models/Reservation.js';
import { saveOrder, startPayment } from './orders.js';
import { releaseExpired } from './release.js';
import { saveSale } from './stocks.js';

const expired = STExpect.simpleError({ code: 'reservation_expired' });

describe('orders', () => {
    const line = (reservationId: string, quantity: number, id = 'line') => ({
        id,
        reservationId,
        items: [{ stock: 'product:a', quantity }],
    });

    test('a payment holds the stock without a timer until it is final', async () => {
        const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
        const { id } = await reserve(saleId, 2);
        const order = { saleId, orderId: randomUUID(), version: 1, lines: [line(id, 2)] };

        await startPayment(order);
        await startPayment(order);
        expect(await getStatus(id)).toBe('payment');

        await saveOrder({ ...order, state: 'final' });
        await releaseExpired();
        expect(await getStatus(id)).toBe('final');
        expect(await countUnits(saleId)).toEqual({ 'product:a': { free: 3, taken: 2 } });
    });

    test('refuses an order as a whole when one reservation expired', async () => {
        const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
        const valid = await reserve(saleId, 1);
        const gone = await reserve(saleId, 1);
        await expire(gone.id);

        await expect(
            startPayment({
                saleId,
                orderId: randomUUID(),
                version: 1,
                lines: [line(valid.id, 1, 'a'), line(gone.id, 1, 'b')],
            }),
        ).rejects.toMatchObject({
            code: 'reservation_expired',
            meta: { reservations: [gone.id] },
        });
        expect(await getStatus(valid.id)).toBe('cart');
    });

    test('refuses an order that contains more than its reservation', async () => {
        const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
        const { id } = await reserve(saleId, 1);

        await expect(
            startPayment({ saleId, orderId: randomUUID(), version: 1, lines: [line(id, 2)] }),
        ).rejects.toThrow(expired);

        const item = { stock: 'product:a', quantity: 1 };
        await expect(
            startPayment({
                saleId,
                orderId: randomUUID(),
                version: 1,
                lines: [{ id: 'line', reservationId: id, items: [item, item] }],
            }),
        ).rejects.toThrow(expired);
    });

    test('refuses an order with a stock that the service does not know yet', async () => {
        const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
        const { id } = await reserve(saleId, 1);
        const items = ['product:a', 'price:new'].map((stock) => ({ stock, quantity: 1 }));

        await expect(
            startPayment({
                saleId,
                orderId: randomUUID(),
                version: 1,
                lines: [{ id: 'line', reservationId: id, items }],
            }),
        ).rejects.toThrow(expired);
    });

    test('refuses one reservation for two lines or two orders', async () => {
        const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
        const { id } = await reserve(saleId, 1);

        await expect(
            startPayment({
                saleId,
                orderId: randomUUID(),
                version: 1,
                lines: [line(id, 1, 'a'), line(id, 1, 'b')],
            }),
        ).rejects.toThrow(expired);

        await startPayment({ saleId, orderId: randomUUID(), version: 1, lines: [line(id, 1)] });
        await expect(
            startPayment({ saleId, orderId: randomUUID(), version: 1, lines: [line(id, 1)] }),
        ).rejects.toThrow(expired);
    });

    test('a failed payment goes back to the cart for five minutes', async () => {
        const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
        const { id, sessionId } = await reserve(saleId, 2);
        const order = { saleId, orderId: randomUUID(), version: 1, lines: [line(id, 2)] };
        await startPayment(order);

        await saveOrder({ ...order, state: 'failed' });

        const { expiresIn } = await getCart(saleId, sessionId);
        expect(expiresIn! / 1000).toBeCloseTo(300, -1);

        await startPayment({ ...order, orderId: randomUUID(), version: 1 });
        expect(await getStatus(id)).toBe('payment');
    });

    test('the visitor can try again when the order also contained something without a limit', async () => {
        const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
        const { id } = await reserve(saleId, 2);
        const order = { saleId, orderId: randomUUID(), lines: [line(id, 2)] };
        await startPayment({ ...order, version: 1 });

        const items = [...order.lines[0].items, { stock: 'price:a', quantity: 2, seats: null }];
        const lines = [{ ...order.lines[0], items }];
        await saveOrder({ ...order, lines, version: 2, state: 'payment' });
        await saveOrder({ ...order, lines, version: 3, state: 'failed' });

        await startPayment({ ...order, orderId: randomUUID(), version: 1 });
        expect(await getStatus(id)).toBe('payment');
    });

    test('a payment that arrives late always gets its stock back', async () => {
        const saleId = await createSale([{ key: 'product:a', capacity: 2 }]);
        const { id } = await reserve(saleId, 2);
        const order = { saleId, orderId: randomUUID(), version: 1, lines: [line(id, 2)] };
        await startPayment(order);
        await saveOrder({ ...order, state: 'failed' });
        await expire(id);
        const other = await reserve(saleId, 1);

        await saveOrder({ ...order, state: 'final' });
        expect(await countUnits(saleId)).toEqual({ 'product:a': { free: 0, taken: 3 } });

        // The extra unit disappears instead of becoming free
        await expire(other.id);
        expect(await countUnits(saleId)).toEqual({ 'product:a': { free: 0, taken: 2 } });
    });

    test('ignores a message that is older than the last one', async () => {
        const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
        const order = {
            saleId,
            orderId: randomUUID(),
            lines: [{ id: 'line', items: [{ stock: 'product:a', quantity: 1 }] }],
        };
        await saveOrder({ ...order, version: 2, state: 'final' });
        await saveOrder({ ...order, version: 1, state: 'canceled' });
        await releaseExpired();
        expect(await countUnits(saleId)).toEqual({ 'product:a': { free: 4, taken: 1 } });

        await saveOrder({ ...order, version: 3, state: 'canceled' });
        await saveOrder({ ...order, version: 2, state: 'payment' });
        await releaseExpired();
        expect(await countUnits(saleId)).toEqual({ 'product:a': { free: 5, taken: 0 } });
    });

    test('an order that was canceled before its payment started holds nothing', async () => {
        const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
        const { id } = await reserve(saleId, 1);
        const order = { saleId, orderId: randomUUID(), lines: [line(id, 1)] };

        await saveOrder({ ...order, version: 2, state: 'canceled' });
        await expect(startPayment({ ...order, version: 1 })).rejects.toThrow(expired);
        expect(await getStatus(id)).toBe('cart');
    });

    test('starting the payment again does not undo a payment that succeeded', async () => {
        const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
        const { id } = await reserve(saleId, 1);
        const order = { saleId, orderId: randomUUID(), version: 1, lines: [line(id, 1)] };
        await startPayment(order);
        await saveOrder({ ...order, state: 'final' });

        await startPayment(order);
        expect(await getStatus(id)).toBe('final');
    });

    test('refuses an order that was reserved while the stock had no limit', async () => {
        const saleId = await createSale([{ key: 'product:a', capacity: 1 }]);
        const limit = (version: number, capacity?: number) =>
            saveSale({
                id: saleId,
                version,
                status: 'active',
                stocks: capacity ? [{ key: 'product:a', capacity }] : [],
            });
        await limit(2);
        const reservation = await reserve(saleId, 1);
        await limit(3, 1);
        const order = () => ({
            saleId,
            orderId: randomUUID(),
            version: 1,
            lines: [line(reservation.id, 1)],
        });

        await expect(startPayment(order())).rejects.toThrow(expired);

        // The browser reserves again with the same id
        await reserve(saleId, 1, reservation);
        await startPayment(order());
    });

    test('something added after a failed payment gets the same end time', async () => {
        const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
        const { id, sessionId } = await reserve(saleId, 1);
        const order = { saleId, orderId: randomUUID(), version: 1, lines: [line(id, 1)] };
        await startPayment(order);
        await Reservation.update()
            .set('heldSince', new SQLDateAddSeconds(now, -40 * 60))
            .where('id', id)
            .update();
        await saveOrder({ ...order, state: 'failed' });

        await reserve(saleId, 1, { sessionId });
        const { expiresIn } = await getCart(saleId, sessionId);
        expect(expiresIn! / 1000).toBeCloseTo(300, -1);
    });

    test('merges the same stock within a line', async () => {
        const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
        const item = { stock: 'product:a', quantity: 1 };
        const order = {
            saleId,
            orderId: randomUUID(),
            version: 1,
            state: 'final' as const,
            lines: [{ id: 'line', items: [item, item] }],
        };
        await saveOrder(order);
        await saveOrder(order);
        await releaseExpired();
        expect(await countUnits(saleId)).toEqual({ 'product:a': { free: 3, taken: 2 } });
    });

    test('follows an order of an administrator, also above the capacity', async () => {
        const saleId = await createSale([{ key: 'product:a', capacity: 2 }]);
        const orderId = randomUUID();
        const save = (quantities: number[]) =>
            saveOrder({
                saleId,
                orderId,
                version: 1,
                state: 'final',
                lines: quantities.map((quantity, index) => ({
                    id: 'line' + index,
                    items: [{ stock: 'product:a', quantity }],
                })),
            });

        await save([1, 3]);
        await save([1, 3]);
        expect(await countUnits(saleId)).toEqual({ 'product:a': { free: 0, taken: 4 } });

        await save([1]);
        await releaseExpired();
        expect(await countUnits(saleId)).toEqual({ 'product:a': { free: 1, taken: 1 } });

        await saveOrder({ saleId, orderId, version: 1, state: 'canceled', lines: [] });
        await releaseExpired();
        expect(await countUnits(saleId)).toEqual({ 'product:a': { free: 2, taken: 0 } });
    });

    test('removing from the cart does not release what is in an order', async () => {
        const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
        const { id, sessionId } = await reserve(saleId, 1);
        await startPayment({ saleId, orderId: randomUUID(), version: 1, lines: [line(id, 1)] });

        await setCart({ saleId, sessionId, lines: [] });
        const again = { id, items: [{ stock: 'product:a', quantity: 1 }] };
        expect(await setCart({ saleId, sessionId, lines: [again] })).toEqual([
            { id, reason: 'ordered', stocks: [] },
        ]);
        await releaseExpired();

        expect(await getStatus(id)).toBe('payment');
    });

    test('visitors, orders and the release job together keep the numbers right', async () => {
        const capacity = 30;
        const saleId = await createSale([{ key: 'product:a', capacity }]);

        const visitor = async (index: number) => {
            const id = randomUUID();
            const cart = { saleId, sessionId: randomUUID() };
            const request = { stock: 'product:a', quantity: 1 + (index % 3) };
            await setCart({ ...cart, lines: [{ id, items: [request], partial: true }] });
            const { reservations } = await getCart(saleId, cart.sessionId);
            if (reservations.length === 0) {
                return 0;
            }
            if (index % 2) {
                await setCart({ ...cart, lines: [] });
                return 0;
            }
            const { items } = reservations[0];
            const lines = [{ id: 'line', reservationId: id, items }];
            const order = { saleId, orderId: randomUUID(), version: 1, lines };
            await startPayment(order);
            if (index % 4 === 0) {
                await saveOrder({ ...order, state: 'canceled' });
                return 0;
            }
            await saveOrder({ ...order, state: 'final' });
            return items[0].quantity;
        };

        let done = false;
        const releasing = (async () => {
            while (!done) {
                await Promise.all([releaseExpired(), releaseExpired()]);
            }
        })();
        const sold = await Promise.all(Array.from({ length: 200 }, (_, index) => visitor(index)));
        done = true;
        await releasing;
        await releaseExpired();

        const taken = sold.reduce((total, quantity) => total + quantity, 0);
        expect(taken).toBeLessThanOrEqual(capacity);
        expect(await countUnits(saleId)).toEqual({
            'product:a': { free: capacity - taken, taken },
        });
    });
});
