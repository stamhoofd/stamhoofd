import { logs } from '@opentelemetry/api';
import type { LogRecord } from '@opentelemetry/api';
import { Database } from './Database.js';
import { ModelEventBus } from './Model.js';

const emit = vi.fn<(record: LogRecord) => void>();

beforeAll(() => {
    logs.setGlobalLoggerProvider({ getLogger: () => ({ emit, enabled: () => true }) });
});

beforeEach(() => {
    emit.mockClear();
});

afterAll(() => {
    logs.disable();
});

describe('ModelEventBus', () => {
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    afterEach(() => {
        vi.restoreAllMocks();
    });

    test('An error of one listener is only thrown after every other listener finished', async () => {
        const bus = new ModelEventBus<string>();
        const error = new Error('Failed');
        let slowFinished = false;

        bus.addListener('failing', () => Promise.reject(error));
        bus.addListener('slow', async () => {
            await wait(50);
            slowFinished = true;
        });

        const sent = bus.sendEvent('event').then(
            () => undefined,
            (e: unknown) => ({ e, slowFinished }),
        );

        expect(await sent).toEqual({ e: error, slowFinished: true });
    });

    test('A listener that throws right away also waits for the other listeners', async () => {
        const bus = new ModelEventBus<string>();
        const error = new Error('Failed');
        let slowFinished = false;

        bus.addListener('slow', async () => {
            await wait(50);
            slowFinished = true;
        });
        bus.addListener('failing', () => {
            throw error;
        });

        const sent = bus.sendEvent('event').then(
            () => undefined,
            (e: unknown) => ({ e, slowFinished }),
        );

        expect(await sent).toEqual({ e: error, slowFinished: true });
    });

    test('Resolves when every listener succeeds', async () => {
        const bus = new ModelEventBus<string>();
        const received: string[] = [];
        bus.addListener('first', async (value) => {
            received.push(value);
        });
        bus.addListener('second', async (value) => {
            received.push(value);
        });

        await bus.sendEvent('event');
        expect(received).toEqual(['event', 'event']);
    });

    test('Inside a transaction, listeners receive the event after the commit', async () => {
        const bus = new ModelEventBus<string>();
        const steps: string[] = [];
        // Asserted after the transaction: errors of listeners after the commit are only logged
        let connectionInListener: unknown = 'not set';
        bus.addListener('listener', async () => {
            steps.push('listener');
            connectionInListener = Database.getTransactionConnection();
        });

        await Database.beginTransaction(async () => {
            await bus.sendEvent('event');
            steps.push('transaction');
        });

        expect(steps).toEqual(['transaction', 'listener']);
        // Without a warning: outside the transaction, not in a transaction that ended
        expect(connectionInListener).toBeUndefined();
        expect(emit).not.toHaveBeenCalledWith(
            expect.objectContaining({
                body: expect.stringContaining(
                    'A query or transaction started after its transaction ended',
                ),
            }),
        );
    });

    test('Transactional listeners receive the event right away, inside the transaction', async () => {
        const bus = new ModelEventBus<string>();
        const steps: string[] = [];
        bus.addListener(
            'listener',
            async () => {
                steps.push('listener');
                expect(Database.getTransactionConnection()).toBeDefined();
            },
            { transactional: true },
        );

        await Database.beginTransaction(async () => {
            await bus.sendEvent('event');
            steps.push('transaction');
        });

        expect(steps).toEqual(['listener', 'transaction']);
    });

    test('When a transactional listener fails and the transaction still commits, the others receive the event', async () => {
        const bus = new ModelEventBus<string>();
        const received: string[] = [];
        bus.addListener('failing', () => Promise.reject(new Error('Failed')), {
            transactional: true,
        });
        bus.addListener('listener', async (value) => {
            received.push(value);
        });

        await Database.beginTransaction(async () => {
            await expect(bus.sendEvent('event')).rejects.toThrow('Failed');
        });

        expect(received).toEqual(['event']);
    });

    test('Outside a transaction, transactional and other listeners run together', async () => {
        const bus = new ModelEventBus<string>();
        const error = new Error('Failed');
        const started: string[] = [];
        let slowFinished = false;

        bus.addListener(
            'transactional',
            async () => {
                started.push('transactional');
                await wait(50);
                slowFinished = true;
            },
            { transactional: true },
        );
        bus.addListener('failing', () => {
            started.push('failing');
            throw error;
        });

        const sent = bus.sendEvent('event').then(
            () => undefined,
            (e: unknown) => ({ e, slowFinished }),
        );

        // Both started before either finished
        expect([...started].sort()).toEqual(['failing', 'transactional']);
        expect(await sent).toEqual({ e: error, slowFinished: true });
    });

    test('An event sent while the transaction commits reaches every listener after the commit', async () => {
        // E.g. a save that wasn't awaited and finishes during the commit: its change commits
        const bus = new ModelEventBus<string>();
        const steps: string[] = [];
        bus.addListener(
            'transactional',
            async () => {
                steps.push('transactional');
            },
            { transactional: true },
        );
        bus.addListener('other', async () => {
            steps.push('other');
        });
        let release!: () => void;
        const released = new Promise<void>((resolve) => (release = resolve));
        let stray!: Promise<void>;

        await Database.beginTransaction(async () => {
            stray = released.then(() => bus.sendEvent('event'));
            const connection = Database.getTransactionConnection()!;
            const commit = connection.commit.bind(connection);
            vi.spyOn(connection, 'commit').mockImplementation(async () => {
                release();
                await stray;
                const result = await commit();
                steps.push('commit');
                return result;
            });
        });

        expect(steps).toEqual(['commit', 'transactional', 'other']);
    });

    test('An event sent by work that runs after the commit reaches every listener right away', async () => {
        const bus = new ModelEventBus<string>();
        const error = new Error('Failed');
        const connections: unknown[] = [];
        bus.addListener(
            'transactional',
            async () => {
                connections.push(Database.getTransactionConnection());
            },
            { transactional: true },
        );
        bus.addListener('failing', async () => {
            connections.push(Database.getTransactionConnection());
            throw error;
        });
        let later!: Promise<void>;

        await Database.beginTransaction(async () => {
            later = wait(50).then(() => bus.sendEvent('event'));
        });

        await expect(later).rejects.toBe(error);
        // Outside the transaction, not in a transaction that ended
        expect(connections).toEqual([undefined, undefined]);
        expect(emit).not.toHaveBeenCalledWith(
            expect.objectContaining({
                body: expect.stringContaining(
                    'A query or transaction started after its transaction ended',
                ),
            }),
        );
    });

    test('Listeners never receive an event sent while the transaction rolls back', async () => {
        // E.g. a save that wasn't awaited and finishes during the rollback: its change is rolled back
        const bus = new ModelEventBus<string>();
        const received: string[] = [];
        bus.addListener('listener', async (value) => {
            received.push(value);
        });
        let release!: () => void;
        const released = new Promise<void>((resolve) => (release = resolve));
        let stray!: Promise<void>;

        await expect(
            Database.beginTransaction(async () => {
                stray = released.then(() => bus.sendEvent('event'));
                const connection = Database.getTransactionConnection()!;
                const rollback = connection.rollback.bind(connection);
                vi.spyOn(connection, 'rollback').mockImplementation(async () => {
                    release();
                    await stray;
                    return await rollback();
                });
                throw new Error('Roll back the transaction');
            }),
        ).rejects.toThrow('Roll back the transaction');

        expect(received).toEqual([]);
    });

    test('Listeners never receive the events of a transaction that rolled back', async () => {
        const bus = new ModelEventBus<string>();
        const received: string[] = [];
        bus.addListener('listener', async (value) => {
            received.push(value);
        });

        await expect(
            Database.beginTransaction(async () => {
                await bus.sendEvent('event');
                throw new Error('Roll back the transaction');
            }),
        ).rejects.toThrow();

        expect(received).toEqual([]);
    });
});
