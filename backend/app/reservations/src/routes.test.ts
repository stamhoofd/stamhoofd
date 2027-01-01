import { signInternal } from '@stamhoofd/backend-env';
import { SQLDateAddSeconds } from '@stamhoofd/node-sql';
import { importJWK, jwtVerify } from 'jose';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createServer } from './boot.js';
import { now } from './database.js';
import { Reservation } from './models/Reservation.js';
import { resetRateLimit } from './rate-limit.js';
import { releaseExpired } from './release.js';
import { maxFreeUnits } from './stocks.js';

describe('routes', () => {
    let base: string;
    let version = 0;
    let close: () => Promise<void>;

    beforeAll(async () => {
        const server = await createServer();
        server.listen(0);
        await new Promise((resolve) => server.server!.once('listening', resolve));
        base = `http://127.0.0.1:${(server.server!.address() as AddressInfo).port}/v1`;
        close = () => server.close();
    });
    afterAll(() => close());
    beforeEach(() => resetRateLimit());

    async function send(
        method: string,
        path: string,
        { body, headers }: { body?: object; headers?: Record<string, string> } = {},
    ) {
        const response = await fetch(base + path, {
            method,
            headers: { 'Content-Type': 'application/json', ...headers },
            body: body && JSON.stringify(body),
        });
        const text = await response.text();
        return { status: response.status, body: text ? JSON.parse(text) : undefined };
    }

    async function sendInternal(method: string, path: string, body?: object, time = Date.now()) {
        const content = [method, path, String(time), body ? JSON.stringify(body) : ''];
        return await send(method, path, {
            body,
            headers: {
                'X-Timestamp': String(time),
                'X-Signature': signInternal('reservations', ...content),
            },
        });
    }

    async function createSale(capacity = 5) {
        const id = randomUUID();
        const { status } = await sendInternal('POST', '/internal/sales', {
            id,
            version: 1,
            status: 'active',
            stocks: [{ key: 'product:a', capacity }],
        });
        expect(status).toBe(200);
        return id;
    }

    async function createVisitor(saleId: string) {
        const { body } = await send('POST', `/sales/${saleId}/sessions`);
        return { Authorization: 'Bearer ' + body.token };
    }

    const request = (quantity: number, id: string = randomUUID()) => ({
        id,
        items: [{ stock: 'product:a', quantity }],
    });

    test('a visitor reserves, changes, extends and removes', async () => {
        const saleId = await createSale();
        const headers = await createVisitor(saleId);
        const id = randomUUID();

        await send('POST', `/sales/${saleId}/cart`, {
            headers,
            body: { version: ++version, reservations: [request(1, id)] },
        });
        const changed = await send('POST', `/sales/${saleId}/cart`, {
            headers,
            body: { version: ++version, reservations: [request(2, id)] },
        });
        expect(changed.status).toBe(200);
        expect(changed.body).toMatchObject({
            problems: [],
            reservations: [{ id, items: [{ stock: 'product:a', quantity: 2 }] }],
        });
        expect(changed.body.expiresIn).toBeGreaterThan(590_000);

        const extended = await send('POST', `/sales/${saleId}/cart/extend`, { headers });
        expect(extended.body.reservations).toHaveLength(1);
        const cart = await send('GET', `/sales/${saleId}/cart`, { headers });
        expect(cart.body.reservations).toHaveLength(1);

        const removed = await send('POST', `/sales/${saleId}/cart`, {
            headers,
            body: { version: ++version, reservations: [] },
        });
        expect(removed.body).toMatchObject({ expiresIn: null, reservations: [] });
    });

    test('the proof belongs to the reservation and the webshop', async () => {
        const saleId = await createSale();
        const headers = await createVisitor(saleId);
        const { body } = await send('POST', `/sales/${saleId}/cart`, {
            headers,
            body: { version: ++version, reservations: [request(1)] },
        });

        const key = await importJWK(STAMHOOFD.RESERVATIONS_PUBLIC_KEY, 'EdDSA');
        const { payload } = await jwtVerify(body.reservations[0].proof, key, { audience: 'proof' });
        expect(payload).toMatchObject({ sub: body.reservations[0].id, sale: saleId });
    });

    test('a session of another webshop, a proof and a made up token are refused', async () => {
        const saleId = await createSale();
        const headers = await createVisitor(saleId);
        const { body } = await send('POST', `/sales/${saleId}/cart`, {
            headers,
            body: { version: ++version, reservations: [request(1)] },
        });
        const invalid = [
            {},
            { Authorization: 'Bearer nonsense' },
            { Authorization: 'Bearer ' + body.reservations[0].proof },
            await createVisitor(await createSale()),
        ];

        for (const headers of invalid) {
            const response = await send('GET', `/sales/${saleId}/cart`, { headers });
            expect(response.status).toBe(401);
            expect(response.body.errors[0].code).toBe('invalid_session');
        }
    });

    test('the order of a visitor goes from the payment to final', async () => {
        const saleId = await createSale();
        const headers = await createVisitor(saleId);
        const reservation = request(2);
        await send('POST', `/sales/${saleId}/cart`, {
            headers,
            body: { version: ++version, reservations: [reservation] },
        });
        const path = `/internal/sales/${saleId}/orders/${randomUUID()}`;
        const lines = [{ id: 'line', items: reservation.items, reservationId: reservation.id }];

        expect((await sendInternal('POST', path + '/payment', { version: 1, lines })).status).toBe(
            200,
        );
        expect((await sendInternal('GET', `/internal/sales/${saleId}/usage`)).body).toEqual([
            { key: 'product:a', payment: 2, final: 0 },
        ]);

        await sendInternal('POST', path, { version: 2, state: 'final', lines });
        expect((await sendInternal('GET', `/internal/sales/${saleId}/usage`)).body).toEqual([
            { key: 'product:a', payment: 0, final: 2 },
        ]);
    });

    test('everybody sees what is free and what can still become free', async () => {
        const saleId = await createSale(3);
        const headers = await createVisitor(saleId);
        await send('POST', `/sales/${saleId}/cart`, {
            headers,
            body: { version: ++version, reservations: [request(1)] },
        });
        await releaseExpired();

        const { status, body } = await send('GET', `/sales/${saleId}/availability`);
        expect(status).toBe(200);
        expect(body).toMatchObject({
            status: 'active',
            stocks: [{ key: 'product:a', free: 2, held: 1, takenSeats: null }],
        });
    });

    test('a visitor can not touch the reservation of another visitor', async () => {
        const saleId = await createSale();
        const owner = await createVisitor(saleId);
        const other = await createVisitor(saleId);
        const id = randomUUID();
        const path = `/sales/${saleId}/cart`;
        await send('POST', path, {
            headers: owner,
            body: { version: ++version, reservations: [request(2, id)] },
        });

        const changed = await send('POST', path, {
            headers: other,
            body: { version: ++version, reservations: [request(1, id)] },
        });
        expect(changed.body).toMatchObject({
            reservations: [],
            problems: [{ id, reason: 'expired', stocks: [] }],
        });

        const { body } = await send('GET', `/sales/${saleId}/cart`, { headers: owner });
        expect(body.reservations).toMatchObject([{ id, items: [{ quantity: 2 }] }]);
    });

    test('the availability of seats shows the taken ones, and does not count those of administrators', async () => {
        const id = randomUUID();
        await sendInternal('POST', '/internal/sales', {
            id,
            version: 1,
            status: 'active',
            stocks: [
                {
                    key: 'seats:a',
                    capacity: 3,
                    seats: [
                        { key: 'A1', adminOnly: false },
                        { key: 'A2', adminOnly: false },
                        { key: 'A3', adminOnly: true },
                    ],
                },
            ],
        });
        const headers = await createVisitor(id);
        await send('POST', `/sales/${id}/cart`, {
            headers,
            body: {
                version: ++version,
                reservations: [
                    {
                        id: randomUUID(),
                        items: [{ stock: 'seats:a', quantity: 1, seats: ['A1'] }],
                    },
                ],
            },
        });

        const { body } = await send('GET', `/sales/${id}/availability`);
        expect(body.stocks).toMatchObject([{ free: 1, held: 1, takenSeats: ['A1'] }]);
    });

    test('a big stock shows everything that is free', async () => {
        const saleId = await createSale(maxFreeUnits + 5000);
        const { body } = await send('GET', `/sales/${saleId}/availability`);
        expect(body.stocks).toMatchObject([{ free: maxFreeUnits + 5000 }]);
    });

    test('orders that wait for their payment for a while', async () => {
        const saleId = await createSale();
        const orderId = randomUUID();
        const lines = [{ id: 'line', items: [{ stock: 'product:a', quantity: 1 }] }];
        const path = `/internal/sales/${saleId}`;
        const getPending = async () => {
            const { body } = await sendInternal('GET', '/internal/pending-orders/0');
            return (body as { saleId: string }[]).filter((order) => order.saleId === saleId);
        };
        const missing = await sendInternal('POST', `${path}/orders/${orderId}/payment`, {
            version: 1,
            lines,
        });
        expect(missing.body.errors[0].code).toBe('missing_reservation');

        const saved = await sendInternal('POST', `${path}/orders/${orderId}`, {
            version: 1,
            state: 'payment',
            lines,
        });
        expect(saved).toMatchObject({ status: 200 });
        expect(await getPending()).toEqual([]);
        const { changedRows } = await Reservation.update()
            .set('statusSince', new SQLDateAddSeconds(now, -6 * 60))
            .where('orderId', orderId)
            .update();
        expect(changedRows).toBe(1);
        expect(await getPending()).toMatchObject([{ saleId, orderId }]);

        const { body } = await sendInternal('GET', `/internal/pending-orders/${orderId}`);
        expect((body as { orderId: string }[]).map((order) => order.orderId)).not.toContain(
            orderId,
        );
    });

    test('refuses a big body before reading it, also on the internal routes', async () => {
        const body = { text: 'a'.repeat(101 * 1024) };
        const saleId = await createSale();
        const visitor = await send('POST', `/sales/${saleId}/cart`, { body });
        expect(visitor.status).toBe(413);
        const api = await send('POST', '/internal/sales', {
            body: { text: 'a'.repeat(21 * 1024 * 1024) },
        }).catch(() => ({ status: 413 }));
        expect(api.status).toBe(413);
    });

    test('nobody but the API can use the internal routes', async () => {
        const id = randomUUID();
        const body = { id, version: 1, status: 'active', stocks: [] };
        const time = String(Date.now());
        const signature = signInternal(
            'reservations',
            'POST',
            '/internal/sales',
            time,
            JSON.stringify({ ...body, id: randomUUID() }),
        );

        const attempts = [
            await send('POST', '/internal/sales', { body }),
            await send('POST', '/internal/sales', {
                body,
                headers: { 'X-Timestamp': time, 'X-Signature': signature },
            }),
            await sendInternal('POST', '/internal/sales', body, Date.now() - 2 * 60 * 1000),
            await send('GET', `/internal/sales/${id}/usage`),
            await send('GET', `/internal/pending-orders/0`),
            await send('POST', `/internal/sales/${id}/orders/${id}`, { body: { version: 1 } }),
            await send('POST', `/internal/sales/${id}/orders/${id}/payment`, {
                body: { version: 1 },
            }),
        ];
        expect(attempts.map((attempt) => attempt.status)).toEqual(attempts.map(() => 401));
    });

    test('one address can not send an unlimited number of changes', async () => {
        const saleId = await createSale();
        const statuses: number[] = [];
        for (let index = 0; index < 620; index += 20) {
            const responses = await Promise.all(
                Array.from({ length: 20 }, () => send('POST', `/sales/${saleId}/sessions`)),
            );
            statuses.push(...responses.map((response) => response.status));
        }
        expect(statuses.filter((status) => status === 200)).toHaveLength(600);
        expect(statuses.filter((status) => status === 429)).toHaveLength(20);
    });
});
