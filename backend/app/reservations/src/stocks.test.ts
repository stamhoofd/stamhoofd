import { STExpect } from '@stamhoofd/test-utils';
import { randomUUID } from 'node:crypto';
import { addToCart, countUnits, createSale, expire, reserve } from '../tests/helpers.js';
import { getCart } from './cart.js';
import { releaseExpired } from './release.js';
import { saveOrder } from './orders.js';
import { saveSale } from './stocks.js';

const notAvailable = STExpect.simpleError({ code: 'not_available' });

describe('stocks', () => {
    test('more capacity adds free units', async () => {
        const saleId = await createSale([{ key: 'product:a', capacity: 2 }]);
        await reserve(saleId, 2);

        await saveSale({
            id: saleId,
            version: 2,
            status: 'active',
            stocks: [{ key: 'product:a', capacity: 5 }],
        });

        expect(await countUnits(saleId)).toEqual({ 'product:a': { free: 3, taken: 2 } });
    });

    test('less capacity than what is taken leaves nothing free', async () => {
        const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
        const { id } = await reserve(saleId, 4);

        await saveSale({
            id: saleId,
            version: 2,
            status: 'active',
            stocks: [{ key: 'product:a', capacity: 3 }],
        });
        expect(await countUnits(saleId)).toEqual({ 'product:a': { free: 0, taken: 4 } });

        await expire(id);
        expect(await countUnits(saleId)).toEqual({ 'product:a': { free: 3, taken: 0 } });
    });

    test('ignores a message that is older than the last one', async () => {
        const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
        const save = (version: number, capacity: number) =>
            saveSale({
                id: saleId,
                version,
                status: 'active',
                stocks: [{ key: 'product:a', capacity }],
            });
        await save(3, 10);
        await save(2, 1);
        expect(await countUnits(saleId)).toEqual({ 'product:a': { free: 10, taken: 0 } });
    });

    test('a stock that is not in the list any more is not limited', async () => {
        const saleId = await createSale([{ key: 'product:a', capacity: 1 }]);
        await saveSale({ id: saleId, version: 2, status: 'active', stocks: [] });

        const { sessionId } = await reserve(saleId, 100);
        expect((await getCart(saleId, sessionId)).reservations).toMatchObject([
            { items: [{ stock: 'product:a', quantity: 100 }] },
        ]);
    });

    describe('seats', () => {
        const seats = ['A1', 'A2', 'A3'].map((key) => ({ key, adminOnly: key === 'A3' }));
        const createSeatedSale = () => createSale([{ key: 'seats:a', capacity: 0, seats }]);
        const choose = (
            saleId: string,
            chosen: string[],
            { sessionId, id }: { sessionId: string; id: string } = {
                sessionId: randomUUID(),
                id: randomUUID(),
            },
        ) =>
            addToCart(saleId, sessionId, {
                id,
                items: [{ stock: 'seats:a', quantity: chosen.length, seats: chosen }],
            });

        test('only one visitor gets a seat', async () => {
            const saleId = await createSeatedSale();
            const results = await Promise.allSettled(
                Array.from({ length: 20 }, () => choose(saleId, ['A1'])),
            );
            expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
        });

        test('a visitor can not take a seat for administrators', async () => {
            const saleId = await createSeatedSale();
            await expect(choose(saleId, ['A3'])).rejects.toThrow(notAvailable);
        });

        test('a visitor can switch seats', async () => {
            const saleId = await createSeatedSale();
            const visitor = { sessionId: randomUUID(), id: randomUUID() };
            await choose(saleId, ['A1'], visitor);
            await choose(saleId, ['A2'], visitor);
            await releaseExpired();

            await expect(choose(saleId, ['A2'])).rejects.toThrow(notAvailable);
            await choose(saleId, ['A1']);
        });

        test('a seat that was sold twice becomes free only after both let it go', async () => {
            const saleId = await createSeatedSale();
            const orders = [randomUUID(), randomUUID()];
            const save = (orderId: string, state: 'final' | 'canceled') =>
                saveOrder({
                    saleId,
                    orderId,
                    version: Date.now(),
                    state,
                    lines: [
                        { id: 'line', items: [{ stock: 'seats:a', quantity: 1, seats: ['A1'] }] },
                    ],
                });
            await save(orders[0], 'final');
            await save(orders[1], 'final');

            await save(orders[0], 'canceled');
            await releaseExpired();
            await expect(choose(saleId, ['A1'])).rejects.toThrow(notAvailable);

            await save(orders[1], 'canceled');
            await releaseExpired();
            await choose(saleId, ['A1']);
            expect(await countUnits(saleId)).toEqual({ 'seats:a': { free: 2, taken: 1 } });
        });

        test('a seat for administrators that was sold twice stays for administrators', async () => {
            const saleId = await createSeatedSale();
            const orders = [randomUUID(), randomUUID()];
            for (const state of ['final', 'canceled'] as const) {
                for (const orderId of orders) {
                    await saveOrder({
                        saleId,
                        orderId,
                        version: Date.now(),
                        state,
                        lines: [
                            {
                                id: 'line',
                                items: [{ stock: 'seats:a', quantity: 1, seats: ['A3'] }],
                            },
                        ],
                    });
                    await releaseExpired();
                }
            }
            expect(await countUnits(saleId)).toEqual({ 'seats:a': { free: 3, taken: 0 } });
            await expect(choose(saleId, ['A3'])).rejects.toThrow(notAvailable);
        });

        test('an order for a seat that no longer exists does not add a seat', async () => {
            const saleId = await createSeatedSale();
            const order = {
                saleId,
                orderId: randomUUID(),
                lines: [{ id: 'line', items: [{ stock: 'seats:a', quantity: 1, seats: ['Z9'] }] }],
            };
            await saveOrder({ ...order, version: 1, state: 'final' });
            await saveOrder({ ...order, version: 2, state: 'canceled' });
            await releaseExpired();
            expect(await countUnits(saleId)).toEqual({ 'seats:a': { free: 3, taken: 0 } });
        });

        test('a seat that is gone from the seating plan is deleted once it is free', async () => {
            const saleId = await createSeatedSale();
            const id = randomUUID();
            await choose(saleId, ['A1'], { id, sessionId: randomUUID() });
            await saveSale({
                id: saleId,
                version: 2,
                status: 'active',
                stocks: [{ key: 'seats:a', capacity: 0, seats: seats.slice(1) }],
            });
            expect(await countUnits(saleId)).toEqual({ 'seats:a': { free: 2, taken: 1 } });

            await expire(id);
            expect(await countUnits(saleId)).toEqual({ 'seats:a': { free: 2, taken: 0 } });
        });
    });
});
