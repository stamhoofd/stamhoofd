import { Database } from '@stamhoofd/node-database';
import { SQL, SQLDateAddSeconds } from '@stamhoofd/node-sql';
import { STExpect } from '@stamhoofd/test-utils';
import { randomUUID } from 'node:crypto';
import { countUnits, createSale, expire, passTime, reserve, setCart } from '../tests/helpers.js';
import type { CartLine } from './cart.js';
import { extendCart, getCart, maxReservations, setCart as setCartVersion } from './cart.js';
import { now, transaction } from './database.js';
import { ServiceState } from './models/ServiceState.js';
import { Stock } from './models/Stock.js';
import { Unit } from './models/Unit.js';
import { saveOrder } from './orders.js';
import { releaseExpired } from './release.js';
import { maxFreeUnits, saveSale } from './stocks.js';

const notAvailable = STExpect.simpleError({ code: 'not_available' });
const expired = STExpect.simpleError({ code: 'expired' });
const invalid = STExpect.simpleError({ code: 'invalid_cart' });

function line(stocks: string[], quantity = 1): CartLine {
    return { id: randomUUID(), items: stocks.map((stock) => ({ stock, quantity })) };
}

describe('cart', () => {
    describe('setCart', () => {
        test('holds the stock for ten minutes', async () => {
            const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
            const { id, sessionId } = await reserve(saleId, 2);

            const { expiresIn, reservations } = await getCart(saleId, sessionId);
            expect(reservations).toMatchObject([
                { id, items: [{ stock: 'product:a', quantity: 2 }] },
            ]);
            expect(expiresIn! / 1000).toBeCloseTo(600, -1);
            expect(await countUnits(saleId)).toEqual({ 'product:a': { free: 3, taken: 2 } });
        });

        test('never sells a unit twice when everybody orders at the same moment', async () => {
            const saleId = await createSale([
                { key: 'product:a', capacity: 50 },
                { key: 'price:a', capacity: 200 },
            ]);

            const results = await Promise.all(
                Array.from({ length: 150 }, () =>
                    setCart({
                        saleId,
                        sessionId: randomUUID(),
                        lines: [line(['product:a', 'price:a'])],
                    }),
                ),
            );

            expect(results.filter((problems) => problems.length === 0)).toHaveLength(50);
            expect(new Set(results.flat().map((problem) => problem.reason))).toEqual(
                new Set(['not_available']),
            );
            expect(await countUnits(saleId)).toEqual({
                'product:a': { free: 0, taken: 50 },
                'price:a': { free: 150, taken: 50 },
            });
        });

        test('reserves nothing twice when the same request arrives twice', async () => {
            const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
            const cart = {
                saleId,
                sessionId: randomUUID(),
                version: 1,
                lines: [line(['product:a'], 2)],
            };

            const problems = await Promise.all([1, 2, 3].map(() => setCartVersion(cart)));
            expect(problems).toEqual([[], [], []]);

            await releaseExpired();
            expect(await countUnits(saleId)).toEqual({ 'product:a': { free: 3, taken: 2 } });
        });

        test('waits for units that another visitor only looks at', async () => {
            const saleId = await createSale([{ key: 'product:a', capacity: 1 }]);
            let reservation: Promise<unknown>;

            await transaction(async () => {
                await Unit.select()
                    .join(
                        SQL.innerJoin(Stock.table)
                            .where('id', SQL.parentColumn('stockId'))
                            .where('saleId', saleId),
                    )
                    .forUpdate()
                    .fetch();
                reservation = Database.instance.outsideTransaction(() => reserve(saleId, 1));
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

            expect((await getCart(saleId, first.sessionId)).reservations).toMatchObject([
                { id: first.id, items: [{ stock: 'product:a', quantity: 2 }] },
            ]);
            expect(await countUnits(saleId)).toEqual({ 'product:a': { free: 1, taken: 2 } });
        });

        test('gives as many complete pieces as possible with partial', async () => {
            const saleId = await createSale([
                { key: 'product:a', capacity: 10 },
                { key: 'option:a', capacity: 2 },
            ]);

            const sessionId = randomUUID();
            const request = { ...line(['product:a', 'option:a'], 4), partial: true };
            const problems = await setCart({ saleId, sessionId, lines: [request] });

            expect(problems).toEqual([
                { id: request.id, reason: 'not_available', stocks: ['option:a'] },
            ]);
            expect((await getCart(saleId, sessionId)).reservations).toMatchObject([
                {
                    items: [
                        { stock: 'product:a', quantity: 2 },
                        { stock: 'option:a', quantity: 2 },
                    ],
                },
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
            const cart = { saleId, sessionId: randomUUID() };
            const first = line(['product:a', 'option:a']);
            const other = { ...line(['product:a', 'option:b']), id: first.id };

            expect(await setCart({ ...cart, lines: [first] })).toEqual([]);
            expect(await setCart({ ...cart, lines: [other] })).toEqual([]);
            await releaseExpired();

            expect(await countUnits(saleId)).toEqual({
                'product:a': { free: 0, taken: 1 },
                'option:a': { free: 1, taken: 0 },
                'option:b': { free: 0, taken: 1 },
            });
        });

        test('moves the last units from one line to another', async () => {
            const saleId = await createSale([
                { key: 'product:a', capacity: 2 },
                { key: 'option:a', capacity: 2 },
                { key: 'option:b', capacity: 2 },
            ]);
            const cart = { saleId, sessionId: randomUUID() };
            const first = line(['product:a', 'option:a'], 2);
            await setCart({ ...cart, lines: [first] });

            // The new line comes first, so it needs a unit that the other one still has
            const split = [
                line(['product:a', 'option:b']),
                { ...line(['product:a', 'option:a']), id: first.id },
            ];
            expect(await setCart({ ...cart, lines: split })).toEqual([]);
            // Replaced by a line with another id, for example after a reload
            const replaced = split.map((item) => ({ ...item, id: randomUUID() }));
            expect(await setCart({ ...cart, lines: replaced })).toEqual([]);

            await releaseExpired();
            expect((await getCart(saleId, cart.sessionId)).reservations).toHaveLength(2);
            expect(await countUnits(saleId)).toEqual({
                'product:a': { free: 0, taken: 2 },
                'option:a': { free: 1, taken: 1 },
                'option:b': { free: 1, taken: 1 },
            });
        });

        test('moves a seat to another line', async () => {
            const saleId = await createSale([
                { key: 'seats:a', capacity: 1, seats: [{ key: 'A1', adminOnly: false }] },
            ]);
            const cart = { saleId, sessionId: randomUUID() };
            const seat = () => ({
                id: randomUUID(),
                items: [{ stock: 'seats:a', quantity: 1, seats: ['A1'] }],
            });
            expect(await setCart({ ...cart, lines: [seat()] })).toEqual([]);
            expect(await setCart({ ...cart, lines: [seat()] })).toEqual([]);
        });

        test('a visitor can take back what was removed, until it is free for everybody', async () => {
            const saleId = await createSale([{ key: 'product:a', capacity: 1 }]);
            const cart = { saleId, sessionId: randomUUID() };
            await setCart({ ...cart, lines: [line(['product:a'])] });
            await setCart({ ...cart, lines: [] });
            await expect(reserve(saleId, 1)).rejects.toThrow(notAvailable);

            expect(await setCart({ ...cart, lines: [line(['product:a'])] })).toEqual([]);
            await releaseExpired();
            expect(await countUnits(saleId)).toEqual({ 'product:a': { free: 0, taken: 1 } });
        });

        test('one line that is not available does not stop the others', async () => {
            const saleId = await createSale([
                { key: 'product:a', capacity: 1 },
                { key: 'product:b', capacity: 1 },
            ]);
            await reserve(saleId, 1);
            const cart = { saleId, sessionId: randomUUID() };
            const lines = [line(['product:a']), line(['product:b']), line(['product:c'])];

            expect(await setCart({ ...cart, lines })).toEqual([
                { id: lines[0].id, reason: 'not_available', stocks: ['product:a'] },
                { id: lines[2].id, reason: 'unknown_stock', stocks: ['product:c'] },
            ]);
            expect((await getCart(saleId, cart.sessionId)).reservations).toMatchObject([
                { id: lines[1].id },
            ]);
        });

        test('the same cart again changes nothing, also not the timer', async () => {
            const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
            const { id, sessionId } = await reserve(saleId, 1);
            await passTime(id, 5 * 60);
            await reserve(saleId, 1, { id, sessionId });

            const { expiresIn } = await getCart(saleId, sessionId);
            expect(expiresIn! / 1000).toBeCloseTo(300, -1);
        });

        test('an older cart never replaces a newer one', async () => {
            const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
            const cart = { saleId, sessionId: randomUUID() };
            const lines = [line(['product:a']), line(['product:a'])];
            await setCartVersion({ ...cart, version: 2, lines });

            await expect(setCartVersion({ ...cart, version: 1, lines: [] })).rejects.toThrow(
                STExpect.simpleError({ code: 'old_cart' }),
            );
            expect((await getCart(saleId, cart.sessionId)).reservations).toHaveLength(2);
        });

        test('trying again does not undo a newer cart', async () => {
            const saleId = await createSale([
                { key: 'product:a', capacity: 1 },
                { key: 'product:b', capacity: 1 },
            ]);
            const cart = { saleId, sessionId: randomUUID() };
            const [first, second] = [line(['product:a']), line(['product:b'])];
            let older: Promise<unknown>;
            await transaction(async () => {
                await Unit.select()
                    .join(
                        SQL.innerJoin(Stock.table)
                            .where('id', SQL.parentColumn('stockId'))
                            .where('saleId', saleId)
                            .where('key', 'product:a'),
                    )
                    .forUpdate()
                    .fetch();
                older = Database.instance.outsideTransaction(() =>
                    setCartVersion({ ...cart, version: 1, lines: [first] }).catch(() => {}),
                );
                await new Promise((resolve) => setTimeout(resolve, 15));
                await Database.instance.outsideTransaction(() =>
                    setCartVersion({ ...cart, version: 2, lines: [first, second] }),
                );
            });
            await older!;
            const { reservations } = await getCart(saleId, cart.sessionId);
            expect(reservations.map((reservation) => reservation.id)).toContain(second.id);
        });

        test('a line that is sold out does not stop another one from trying again', async () => {
            const saleId = await createSale([
                { key: 'product:a', capacity: 0 },
                { key: 'product:b', capacity: maxFreeUnits + 100 },
            ]);
            await saveOrder({
                saleId,
                orderId: randomUUID(),
                version: 1,
                state: 'final',
                lines: [{ id: 'line', items: [{ stock: 'product:b', quantity: maxFreeUnits }] }],
            });
            const lines = [line(['product:a']), line(['product:b'])];
            expect(await setCart({ saleId, sessionId: randomUUID(), lines })).toMatchObject([
                { id: lines[0].id, reason: 'not_available' },
            ]);
        });

        test('a partial line that shrinks gives back what it does not need', async () => {
            const saleId = await createSale([
                { key: 'product:a', capacity: 5 },
                { key: 'option:a', capacity: 5 },
                { key: 'option:b', capacity: 1 },
            ]);
            const cart = { saleId, sessionId: randomUUID() };
            const first = { ...line(['product:a', 'option:a'], 3), partial: true };
            await setCart({ ...cart, lines: [first] });

            // Only one piece of the other option is free, so two units of the product are too many
            const other = { ...line(['product:a', 'option:b'], 3), id: first.id, partial: true };
            expect(await setCart({ ...cart, lines: [other] })).toMatchObject([
                { reason: 'not_available', stocks: ['option:b'] },
            ]);
            await releaseExpired();
            expect(await countUnits(saleId)).toEqual({
                'product:a': { free: 4, taken: 1 },
                'option:a': { free: 5, taken: 0 },
                'option:b': { free: 0, taken: 1 },
            });
        });

        test('a line that changes to something sold out holds nothing any more', async () => {
            const saleId = await createSale([
                { key: 'product:a', capacity: 1 },
                { key: 'product:b', capacity: 0 },
            ]);
            const cart = { saleId, sessionId: randomUUID() };
            const first = line(['product:a']);
            await setCart({ ...cart, lines: [first] });
            await setCart({ ...cart, lines: [{ ...line(['product:b']), id: first.id }] });

            await releaseExpired();
            expect((await getCart(saleId, cart.sessionId)).reservations).toEqual([]);
            expect((await countUnits(saleId))['product:a']).toEqual({ free: 1, taken: 0 });
        });

        test('a limit that disappears while visitors reserve keeps the numbers right', async () => {
            const stock = { key: 'product:a', capacity: 20 };
            const saleId = await createSale([stock]);
            await Promise.all([
                ...Array.from({ length: 30 }, () =>
                    setCart({ saleId, sessionId: randomUUID(), lines: [line(['product:a'])] }),
                ),
                saveSale({ id: saleId, version: 2, status: 'active', stocks: [] }),
                saveSale({
                    id: saleId,
                    version: 3,
                    status: 'active',
                    stocks: [{ ...stock, capacity: 25 }],
                }),
            ]);
            const { free, taken } = (await countUnits(saleId))['product:a'];
            expect(free + taken).toBe(25);
        });

        test('refuses the reservation of somebody else', async () => {
            const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
            const { id } = await reserve(saleId, 1);

            await expect(reserve(saleId, 2, { id, sessionId: randomUUID() })).rejects.toThrow(
                expired,
            );
        });

        test.each([0, -1, 1.5])('refuses a quantity of %s', async (quantity) => {
            const saleId = await createSale([{ key: 'product:a', capacity: 500 }]);
            await expect(reserve(saleId, quantity)).rejects.toThrow(invalid);
        });

        test('one line can not have more than 200 of a stock', async () => {
            const saleId = await createSale([{ key: 'product:a', capacity: 500 }]);
            await reserve(saleId, 200);
            await expect(reserve(saleId, 201)).rejects.toThrow(
                STExpect.simpleError({ code: 'maximum_reached' }),
            );
        });

        test('counts everything in the cart for the maximum per visitor', async () => {
            const saleId = await createSale([
                { key: 'product:a', capacity: 10, maximumPerVisitor: 3 },
            ]);
            const first = await reserve(saleId, 2);
            const tooMany = STExpect.simpleError({ code: 'maximum_reached' });

            await expect(reserve(saleId, 2, { sessionId: first.sessionId })).rejects.toThrow(
                tooMany,
            );
            await expect(reserve(saleId, 4, first)).rejects.toThrow(tooMany);
            await reserve(saleId, 3, first);
            await reserve(saleId, 3);
        });

        test('two requests at the same time can not pass the maximum together', async () => {
            const saleId = await createSale([
                { key: 'product:a', capacity: 100, maximumPerVisitor: 3 },
            ]);
            for (let round = 0; round < 5; round++) {
                const sessionId = randomUUID();
                const cart = { saleId, sessionId, version: 1 };
                await Promise.all([
                    setCartVersion({ ...cart, lines: [line(['product:a'], 3)] }),
                    setCartVersion({ ...cart, lines: [line(['product:a'], 3)] }),
                ]);
                // The last request decides what is in the cart
                expect((await getCart(saleId, sessionId)).reservations).toHaveLength(1);
            }
            await releaseExpired();
            expect((await countUnits(saleId))['product:a'].taken).toBe(15);
        });

        test('the maximum does not count a cart that expired', async () => {
            const saleId = await createSale([
                { key: 'product:a', capacity: 10, maximumPerVisitor: 3 },
            ]);
            const first = await reserve(saleId, 3);
            await passTime(first.id, 11 * 60);
            await reserve(saleId, 3, { sessionId: first.sessionId });
        });

        test('the maximum disappears together with the limit', async () => {
            const saleId = await createSale([
                { key: 'product:a', capacity: 10, maximumPerVisitor: 3 },
            ]);
            await saveSale({ id: saleId, version: 2, status: 'active', stocks: [] });
            await reserve(saleId, 5);
        });

        test('refuses an invalid id, too many items or lines, and a stock that almost has the right name', async () => {
            const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
            const attempt = (lines: CartLine[]) =>
                setCart({ saleId, sessionId: randomUUID(), lines });
            const many = (count: number) =>
                Array.from({ length: count }, (_, index) => 'product:' + index);

            await expect(attempt([{ ...line(['product:a']), id: 'é'.repeat(40) }])).rejects.toThrow(
                invalid,
            );
            await expect(attempt([line(many(101))])).rejects.toThrow(invalid);
            await expect(
                attempt(many(maxReservations + 1).map(() => line(['product:a']))),
            ).rejects.toThrow(invalid);
            const same = line(['product:a']);
            await expect(attempt([same, same])).rejects.toThrow(invalid);
            await expect(attempt([line(['product:a '])])).rejects.toThrow(invalid);
            await expect(attempt([line(['product:é'])])).rejects.toThrow(invalid);
            await expect(attempt(Array.from({ length: 6 }, () => line(many(90))))).rejects.toThrow(
                invalid,
            );
            expect(await attempt([line(['product:A'])])).toMatchObject([
                { reason: 'unknown_stock' },
            ]);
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
            expect(cart.reservations).toHaveLength(2);
            expect(cart.expiresIn! / 1000).toBeCloseTo(600, -1);
        });

        test('never holds a cart longer than thirty minutes', async () => {
            const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
            const { id, sessionId } = await reserve(saleId, 1);

            for (let step = 0; step < 3; step++) {
                await passTime(id, 9 * 60);
                await extendCart({ saleId, sessionId });
            }

            const { expiresIn } = await getCart(saleId, sessionId);
            expect(expiresIn! / 1000).toBeCloseTo(3 * 60, -1);
        });

        test('makes everything free when the time is over', async () => {
            const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
            const { id, sessionId } = await reserve(saleId, 5);

            await expire(id);

            expect(await countUnits(saleId)).toEqual({ 'product:a': { free: 5, taken: 0 } });
            expect(await getCart(saleId, sessionId)).toEqual({ expiresIn: null, reservations: [] });
            await reserve(saleId, 5, { id, sessionId });
        });

        test('does not run while the service is down', async () => {
            const saleId = await createSale([{ key: 'product:a', capacity: 5 }]);
            const { id, sessionId } = await reserve(saleId, 1);
            await releaseExpired();

            // The last round of the release job was 20 minutes ago, just after the reservation
            await passTime(id, 20 * 60);
            await ServiceState.update()
                .set('heartbeatAt', new SQLDateAddSeconds(now, -20 * 60))
                .where('id', 1)
                .update();
            await releaseExpired();

            const { expiresIn } = await getCart(saleId, sessionId);
            expect(expiresIn! / 1000).toBeCloseTo(600, -1);
        });
    });
});
