import { STExpect } from '@stamhoofd/test-utils';
import { randomUUID } from 'node:crypto';
import { countUnits, createSale, expire, getStatus, passTime, reserve } from '../tests/helpers.js';
import { execute, getReservationsDatabase, selectRows, transaction } from './database.js';
import { releaseExpired } from './release.js';
import {
    extendCart,
    getCart,
    releaseReservation,
    saveOrder,
    setReservation,
    startPayment,
} from './reservations.js';
import { maxFreeUnits, saveSale } from './stocks.js';

const notAvailable = STExpect.simpleError({ code: 'not_available' });
const expired = STExpect.simpleError({ code: 'reservation_expired' });

function secondsUntil(date: Date | null) {
    return (date!.getTime() - Date.now()) / 1000;
}

describe('reservations', () => {
    describe('setReservation', () => {
        test('holds the stock for ten minutes', async () => {
            const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
            const reservation = await reserve(saleId, 2);

            expect(reservation.items).toEqual([{ stock: 'product:a', quantity: 2 }]);
            expect(secondsUntil(reservation.expiresAt)).toBeCloseTo(600, -1);
            expect(await countUnits(saleId)).toEqual({ 'product:a': { free: 3, taken: 2 } });
        });

        test('never sells a unit twice when everybody orders at the same moment', async () => {
            const saleId = await createSale([
                { key: 'product:a', capacity: 50 },
                { key: 'price:a', capacity: 200 },
            ]);

            const results = await Promise.allSettled(
                Array.from({ length: 150 }, () =>
                    setReservation({
                        saleId,
                        sessionId: randomUUID(),
                        id: randomUUID(),
                        items: [
                            { stock: 'product:a', quantity: 1 },
                            { stock: 'price:a', quantity: 1 },
                        ],
                    }),
                ),
            );

            const succeeded = results.filter((result) => result.status === 'fulfilled').length;
            const failures = results
                .filter((result) => result.status === 'rejected')
                .map((result) => (result.reason as { code: string }).code);
            expect(succeeded).toBe(50);
            expect(new Set(failures)).toEqual(new Set(['not_available']));
            expect(await countUnits(saleId)).toEqual({
                'product:a': { free: 0, taken: 50 },
                'price:a': { free: 150, taken: 50 },
            });
        });

        test('reserves nothing twice when the same request arrives twice', async () => {
            const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
            const id = randomUUID();
            const sessionId = randomUUID();

            await Promise.all([1, 2, 3].map(() => reserve(saleId, 2, { id, sessionId })));

            await releaseExpired();
            expect(await countUnits(saleId)).toEqual({ 'product:a': { free: 3, taken: 2 } });
        });

        test('waits for units that another visitor only looks at', async () => {
            const saleId = await createSale([{ key: 'product:a', capacity: 1 }]);
            let reservation: Promise<unknown>;

            await transaction(async () => {
                await selectRows(
                    'SELECT `units`.`id` FROM `units` INNER JOIN `stocks` ON `stocks`.`id` = `stockId` WHERE `saleId` = ? FOR UPDATE',
                    [saleId],
                );
                reservation = getReservationsDatabase().outsideTransaction(() =>
                    reserve(saleId, 1),
                );
                await new Promise((resolve) => setTimeout(resolve, 20));
            });
            await reservation!;
        });

        test('adds free units to a big stock when they run out', async () => {
            const saleId = await createSale([{ key: 'product:a', capacity: maxFreeUnits + 100 }]);
            await saveOrder({
                saleId,
                orderId: randomUUID(),
                version: 1,
                state: 'final',
                lines: [{ id: 'line', items: [{ stock: 'product:a', quantity: maxFreeUnits }] }],
            });
            expect(await countUnits(saleId)).toEqual({
                'product:a': { free: 0, taken: maxFreeUnits },
            });

            await reserve(saleId, 1);
            expect((await countUnits(saleId))['product:a'].free).toBe(99);
        });

        test('changes the quantity, and only the release job makes the rest free', async () => {
            const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
            const first = await reserve(saleId, 1);

            await reserve(saleId, 4, first);
            expect(await countUnits(saleId)).toEqual({ 'product:a': { free: 1, taken: 4 } });

            await reserve(saleId, 1, first);
            expect(await countUnits(saleId)).toEqual({ 'product:a': { free: 1, taken: 4 } });

            await releaseExpired();
            expect(await countUnits(saleId)).toEqual({ 'product:a': { free: 4, taken: 1 } });
        });

        test('keeps what was reserved when more is not available', async () => {
            const saleId = await createSale([{ key: 'product:a', capacity: 3 }]);
            const first = await reserve(saleId, 2);

            await expect(reserve(saleId, 4, first)).rejects.toThrow(notAvailable);

            expect(await getCart(saleId, first.sessionId)).toMatchObject([
                { id: first.id, items: [{ stock: 'product:a', quantity: 2 }] },
            ]);
            expect(await countUnits(saleId)).toEqual({ 'product:a': { free: 1, taken: 2 } });
        });

        test('gives as many complete pieces as possible with partial', async () => {
            const saleId = await createSale([
                { key: 'product:a', capacity: 10 },
                { key: 'option:a', capacity: 2 },
            ]);

            const reservation = await setReservation({
                saleId,
                sessionId: randomUUID(),
                id: randomUUID(),
                items: [
                    { stock: 'product:a', quantity: 4 },
                    { stock: 'option:a', quantity: 4 },
                ],
                partial: true,
            });

            expect(reservation.items).toEqual([
                { stock: 'product:a', quantity: 2 },
                { stock: 'option:a', quantity: 2 },
            ]);
            expect(await countUnits(saleId)).toEqual({
                'product:a': { free: 8, taken: 2 },
                'option:a': { free: 0, taken: 2 },
            });
        });

        test('switches to another option of the same product', async () => {
            const saleId = await createSale([
                { key: 'product:a', capacity: 1 },
                { key: 'option:a', capacity: 1 },
                { key: 'option:b', capacity: 1 },
            ]);
            const request = { saleId, sessionId: randomUUID(), id: randomUUID() };
            const items = (option: string) => [
                { stock: 'product:a', quantity: 1 },
                { stock: option, quantity: 1 },
            ];

            await setReservation({ ...request, items: items('option:a') });
            await setReservation({ ...request, items: items('option:b') });
            await releaseExpired();

            expect(await countUnits(saleId)).toEqual({
                'product:a': { free: 0, taken: 1 },
                'option:a': { free: 1, taken: 0 },
                'option:b': { free: 0, taken: 1 },
            });
        });

        test('refuses the reservation of somebody else', async () => {
            const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
            const { id } = await reserve(saleId, 1);

            await expect(reserve(saleId, 2, { id, sessionId: randomUUID() })).rejects.toThrow(
                expired,
            );
        });

        test.each([0, -1, 1.5, 201])('refuses a quantity of %s', async (quantity) => {
            const saleId = await createSale([{ key: 'product:a', capacity: 500 }]);
            await expect(reserve(saleId, quantity)).rejects.toThrow(
                STExpect.simpleError({ code: 'invalid_items' }),
            );
        });

        test('refuses new reservations while the sale is paused', async () => {
            const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
            await saveSale({
                id: saleId,
                version: 2,
                status: 'paused',
                stocks: [{ key: 'product:a', capacity: 5 }],
            });

            await expect(reserve(saleId, 1)).rejects.toThrow(
                STExpect.simpleError({ code: 'sale_paused' }),
            );
        });
    });

    describe('timer', () => {
        test('is the same for the whole cart and starts again with every change', async () => {
            const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
            const first = await reserve(saleId, 1);
            await passTime(first.id, 5 * 60);

            await reserve(saleId, 1, { sessionId: first.sessionId });

            const cart = await getCart(saleId, first.sessionId);
            expect(cart).toHaveLength(2);
            expect(cart[0].expiresAt).toEqual(cart[1].expiresAt);
            expect(secondsUntil(cart[0].expiresAt)).toBeCloseTo(600, -1);
        });

        test('never holds a cart longer than thirty minutes', async () => {
            const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
            const { id, sessionId } = await reserve(saleId, 1);

            for (let step = 0; step < 3; step++) {
                await passTime(id, 9 * 60);
                await extendCart({ saleId, sessionId });
            }

            const [reservation] = await getCart(saleId, sessionId);
            expect(secondsUntil(reservation.expiresAt)).toBeCloseTo(3 * 60, -1);
        });

        test('makes everything free when the time is over', async () => {
            const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
            const { id, sessionId } = await reserve(saleId, 5);

            await expire(id);

            expect(await countUnits(saleId)).toEqual({ 'product:a': { free: 5, taken: 0 } });
            expect(await getCart(saleId, sessionId)).toEqual([]);
            await expect(reserve(saleId, 5, { id, sessionId })).rejects.toThrow(expired);
            await reserve(saleId, 5, { sessionId });
        });

        test('does not run while the service is down', async () => {
            const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
            const { id, sessionId } = await reserve(saleId, 1);
            await releaseExpired();

            // The last round of the release job was 20 minutes ago, just after the reservation
            await passTime(id, 20 * 60);
            await execute(
                'UPDATE `service_state` SET `heartbeatAt` = NOW(3) - INTERVAL 20 MINUTE',
                [],
            );
            await releaseExpired();

            const [reservation] = await getCart(saleId, sessionId);
            expect(secondsUntil(reservation.expiresAt)).toBeCloseTo(600, -1);
        });
    });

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

            const [reservation] = await getCart(saleId, sessionId);
            expect(secondsUntil(reservation.expiresAt)).toBeCloseTo(300, -1);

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
            await execute(
                'UPDATE `reservations` SET `heldSince` = NOW(3) - INTERVAL 40 MINUTE WHERE `id` = ?',
                [id],
            );
            await saveOrder({ ...order, state: 'failed' });

            const added = await reserve(saleId, 1, { sessionId });
            expect(secondsUntil(added.expiresAt)).toBeCloseTo(300, -1);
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

            await releaseReservation({ saleId, sessionId, id });
            await releaseExpired();

            expect(await getStatus(id)).toBe('payment');
        });
    });

    test('visitors, orders and the release job together keep the numbers right', async () => {
        const capacity = 30;
        const saleId = await createSale([{ key: 'product:a', capacity }]);

        const visitor = async (index: number) => {
            const reservation = await reserve(saleId, 1 + (index % 3), { partial: true }).catch(
                () => undefined,
            );
            if (!reservation) {
                return 0;
            }
            if (index % 2) {
                await releaseReservation({ saleId, ...reservation });
                return 0;
            }
            const lines = [{ id: 'line', reservationId: reservation.id, items: reservation.items }];
            const order = { saleId, orderId: randomUUID(), version: 1, lines };
            await startPayment(order);
            if (index % 4 === 0) {
                await saveOrder({ ...order, state: 'canceled' });
                return 0;
            }
            await saveOrder({ ...order, state: 'final' });
            return reservation.items[0].quantity;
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
