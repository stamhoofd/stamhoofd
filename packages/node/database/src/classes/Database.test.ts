import { logs } from '@opentelemetry/api';
import type { LogRecord } from '@opentelemetry/api';
import { setExceptionReporter, SimpleError } from '@stamhoofd/common-errors';
import { AsyncLocalStorage } from 'node:async_hooks';

import { Database, DatabaseInstance } from './Database.js';

const emit = vi.fn<(record: LogRecord) => void>();

beforeAll(() => {
    logs.setGlobalLoggerProvider({ getLogger: () => ({ emit, enabled: () => true }) });
});

beforeEach(() => {
    emit.mockClear();
});

afterEach(() => {
    setExceptionReporter(undefined);
});

afterAll(() => {
    logs.disable();
});

function transactionWarnings() {
    return emit.mock.calls.filter(
        ([record]) =>
            typeof record.body === 'string' &&
            record.body.startsWith('A query or transaction started after its transaction ended'),
    );
}

describe('Database.beginTransaction', () => {
    // Counter to generate unique names so tests don't interfere with each other.
    let nameCounter = 0;
    function uniqueName(): string {
        nameCounter += 1;
        return `tx-test-${Date.now()}-${nameCounter}`;
    }

    async function insertModel(name: string, options?: { connection?: any }) {
        await Database.insert(
            'INSERT INTO testModels (name, count, isActive, createdOn, testDecoder) VALUES (?, ?, ?, ?, ?)',
            [name, 1, 1, new Date(), JSON.stringify({ id: 12 })],
            options?.connection,
        );
    }

    async function countModels(name: string): Promise<number> {
        const [rows] = await Database.select('SELECT * from testModels where name = ?', [name]);
        return rows.length;
    }

    async function getCount(
        name: string,
        options?: { connection?: any },
    ): Promise<number | undefined> {
        const [rows] = await Database.select(
            'SELECT count from testModels where name = ?',
            [name],
            { connection: options?.connection, nestTables: false },
        );
        return rows[0]?.count as number | undefined;
    }

    async function updateCount(name: string, count: number, useConnection?: any) {
        await Database.update(
            'UPDATE testModels SET count = ? where name = ?',
            [count, name],
            useConnection,
        );
    }

    async function deleteModel(name: string, useConnection?: any) {
        await Database.delete('DELETE FROM testModels where name = ?', [name], useConnection);
    }

    test('Commits the changes when the method returns without throwing', async () => {
        const name = uniqueName();

        await Database.beginTransaction(async () => {
            await insertModel(name);
        });

        expect(await countModels(name)).toEqual(1);

        await Database.delete('DELETE FROM testModels where name = ?', [name]);
    });

    test('Commits an update query when the method returns without throwing', async () => {
        const name = uniqueName();
        await insertModel(name);

        await Database.beginTransaction(async () => {
            await updateCount(name, 5);
        });

        expect(await getCount(name)).toEqual(5);

        await Database.delete('DELETE FROM testModels where name = ?', [name]);
    });

    test('Only uses the isolation level in that transaction', async () => {
        const name = uniqueName();
        await insertModel(name);
        const database = new DatabaseInstance({ connectionLimit: 1 });
        const readTwice = async () => {
            const read = async () => {
                const [rows] = await database.select(
                    'SELECT count from testModels where name = ?',
                    [name],
                    { nestTables: false },
                );
                return rows[0].count as number;
            };
            const first = await read();
            // On another connection
            await updateCount(name, first + 1);
            return (await read()) - first;
        };

        try {
            const isolationLevel = 'READ COMMITTED';
            expect(await database.beginTransaction(readTwice, { isolationLevel })).toBe(1);
            expect(await database.beginTransaction(readTwice)).toBe(0);
        } finally {
            await database.end();
            await deleteModel(name);
        }
    });

    test('Does not use a connection again when the transaction could not begin', async () => {
        const database = new DatabaseInstance({ connectionLimit: 1 });
        const getConnectionId = async () => {
            const [rows] = await database.select('SELECT CONNECTION_ID() AS id', [], {
                nestTables: false,
            });
            return rows[0].id;
        };

        try {
            const connection = await database.getConnection();
            const begin = vi
                .spyOn(Object.getPrototypeOf(connection), 'beginTransaction')
                .mockRejectedValueOnce(new Error('Query was killed'));
            connection.release();
            const before = await getConnectionId();

            await expect(
                database.beginTransaction(async () => {}, { isolationLevel: 'READ COMMITTED' }),
            ).rejects.toThrow('Query was killed');
            begin.mockRestore();
            expect(await getConnectionId()).not.toBe(before);
        } finally {
            await database.end();
        }
    });

    test('Rolls back an update query and rethrows when the method throws', async () => {
        const name = uniqueName();
        await insertModel(name);
        const error = new Error('Something went wrong inside the transaction');

        await expect(
            Database.beginTransaction(async () => {
                await updateCount(name, 5);
                throw error;
            }),
        ).rejects.toThrow(error);

        // The update must have been rolled back to its original value
        expect(await getCount(name)).toEqual(1);

        await Database.delete('DELETE FROM testModels where name = ?', [name]);
    });

    test('An update inside the transaction runs on the transaction connection', async () => {
        const name = uniqueName();
        await insertModel(name);

        await Database.beginTransaction(async () => {
            await updateCount(name, 5);

            // The same connection should see its own uncommitted update
            expect(await getCount(name)).toEqual(5);

            // A separate connection (outside the transaction) must NOT see the uncommitted update
            const outsideConnection = await Database.getConnection();
            try {
                expect(await getCount(name, { connection: outsideConnection })).toEqual(1);
            } finally {
                outsideConnection.release();
            }
        });

        // After commit the update is visible everywhere
        expect(await getCount(name)).toEqual(5);

        await Database.delete('DELETE FROM testModels where name = ?', [name]);
    });

    test('An explicitly passed connection takes precedence over the transaction connection for updates', async () => {
        const name = uniqueName();
        await insertModel(name);
        const explicitConnection = await Database.getConnection();

        try {
            await expect(
                Database.beginTransaction(async () => {
                    // This update runs on the explicit connection (auto-commit), not the transaction
                    await updateCount(name, 5, explicitConnection);
                    throw new Error('Roll back the transaction');
                }),
            ).rejects.toThrow();

            // The transaction was rolled back, but the explicit-connection update was committed independently
            expect(await getCount(name)).toEqual(5);
        } finally {
            explicitConnection.release();
        }

        await Database.delete('DELETE FROM testModels where name = ?', [name]);
    });

    test('Commits a delete query when the method returns without throwing', async () => {
        const name = uniqueName();
        await insertModel(name);

        await Database.beginTransaction(async () => {
            await deleteModel(name);
        });

        expect(await countModels(name)).toEqual(0);
    });

    test('Rolls back a delete query and rethrows when the method throws', async () => {
        const name = uniqueName();
        await insertModel(name);
        const error = new Error('Something went wrong inside the transaction');

        await expect(
            Database.beginTransaction(async () => {
                await deleteModel(name);
                throw error;
            }),
        ).rejects.toThrow(error);

        // The delete must have been rolled back, so the model still exists
        expect(await countModels(name)).toEqual(1);

        await Database.delete('DELETE FROM testModels where name = ?', [name]);
    });

    test('A delete inside the transaction runs on the transaction connection', async () => {
        const name = uniqueName();
        await insertModel(name);

        await Database.beginTransaction(async () => {
            await deleteModel(name);

            // The same connection should see its own uncommitted delete
            expect(await countModels(name)).toEqual(0);

            // A separate connection (outside the transaction) must still see the row
            const outsideConnection = await Database.getConnection();
            try {
                const [outsideRows] = await Database.select(
                    'SELECT * from testModels where name = ?',
                    [name],
                    { connection: outsideConnection, nestTables: true },
                );
                expect(outsideRows).toHaveLength(1);
            } finally {
                outsideConnection.release();
            }
        });

        // After commit the delete is visible everywhere
        expect(await countModels(name)).toEqual(0);
    });

    test('An explicitly passed connection takes precedence over the transaction connection for deletes', async () => {
        const name = uniqueName();
        await insertModel(name);
        const explicitConnection = await Database.getConnection();

        try {
            await expect(
                Database.beginTransaction(async () => {
                    // This delete runs on the explicit connection (auto-commit), not the transaction
                    await deleteModel(name, explicitConnection);
                    throw new Error('Roll back the transaction');
                }),
            ).rejects.toThrow();

            // The transaction was rolled back, but the explicit-connection delete was committed independently
            expect(await countModels(name)).toEqual(0);
        } finally {
            explicitConnection.release();
        }
    });

    test('Rolls back the changes and rethrows when the method throws', async () => {
        const name = uniqueName();
        const error = new Error('Something went wrong inside the transaction');

        await expect(
            Database.beginTransaction(async () => {
                await insertModel(name);
                throw error;
            }),
        ).rejects.toThrow(error);

        // The insert must have been rolled back
        expect(await countModels(name)).toEqual(0);
    });

    test('Returns the value returned by the transaction method', async () => {
        const result = await Database.beginTransaction(async () => {
            return Promise.resolve(42);
        });

        expect(result).toEqual(42);
    });

    test('Binds the transaction connection to the current async context', async () => {
        expect(Database.getTransactionConnection()).toBeUndefined();

        await Database.beginTransaction(async () => {
            expect(Database.getTransactionConnection()).toBeDefined();
            return Promise.resolve();
        });

        // The connection should no longer be available once the transaction finished
        expect(Database.getTransactionConnection()).toBeUndefined();
    });

    test('Queries inside the transaction run on the transaction connection', async () => {
        const name = uniqueName();

        await Database.beginTransaction(async () => {
            await insertModel(name);

            // The same connection should see its own uncommitted insert
            expect(await countModels(name)).toEqual(1);

            // A separate connection (outside the transaction) must NOT see the uncommitted insert
            const outsideConnection = await Database.getConnection();
            try {
                const [outsideRows] = await Database.select(
                    'SELECT * from testModels where name = ?',
                    [name],
                    { connection: outsideConnection, nestTables: true },
                );
                expect(outsideRows).toHaveLength(0);
            } finally {
                outsideConnection.release();
            }
        });

        await Database.delete('DELETE FROM testModels where name = ?', [name]);
    });

    test('An explicitly passed connection takes precedence over the transaction connection', async () => {
        const name = uniqueName();
        const explicitConnection = await Database.getConnection();

        try {
            await expect(
                Database.beginTransaction(async () => {
                    // This insert runs on the explicit connection (auto-commit), not the transaction
                    await insertModel(name, { connection: explicitConnection });
                    throw new Error('Roll back the transaction');
                }),
            ).rejects.toThrow();

            // The transaction was rolled back, but the explicit-connection insert was committed independently
            expect(await countModels(name)).toEqual(1);
        } finally {
            explicitConnection.release();
        }

        await Database.delete('DELETE FROM testModels where name = ?', [name]);
    });

    test('Queries outside of a transaction use a pool connection', async () => {
        expect(Database.getTransactionConnection()).toBeUndefined();

        const name = uniqueName();
        await insertModel(name);
        expect(await countModels(name)).toEqual(1);

        await Database.delete('DELETE FROM testModels where name = ?', [name]);
    });

    test('Releases the connection back to the pool on commit and on rollback', async () => {
        // The default connection limit is 10. If connections were leaked, running more
        // transactions than that sequentially would exhaust the pool and hang.
        for (let i = 0; i < 25; i++) {
            await Database.beginTransaction(async () => {
                await Database.select('SELECT 1 as v');
            });
        }

        for (let i = 0; i < 25; i++) {
            await expect(
                Database.beginTransaction(async () => {
                    await Database.select('SELECT 1 as v');
                    throw new Error('rollback');
                }),
            ).rejects.toThrow('rollback');
        }
    });

    describe('Work that outlives the transaction', () => {
        const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

        afterEach(() => {
            vi.restoreAllMocks();
        });

        test('Work that runs after the transaction ended does not get its connection, with one warning', async () => {
            // The connection is back in the pool by then, maybe in use by another transaction
            let later!: Promise<unknown[]>;

            await Database.beginTransaction(async () => {
                later = wait(50).then(() => [
                    Database.getTransactionConnection(),
                    Database.getTransactionConnection(),
                ]);
            });

            expect(await later).toEqual([undefined, undefined]);
            expect(transactionWarnings()).toHaveLength(1);
        });

        test('Queries of work that runs after a rollback throw: they belonged to the transaction', async () => {
            const name = uniqueName();
            let later!: Promise<void>;

            await expect(
                Database.beginTransaction(async () => {
                    later = wait(50).then(() => insertModel(name));
                    throw new Error('Roll back the transaction');
                }),
            ).rejects.toThrow('Roll back the transaction');

            await expect(later).rejects.toThrow('or after it failed');
            expect(await countModels(name)).toEqual(0);
        });

        test('A transaction inside another one is independent', async () => {
            const inner = uniqueName();
            const outer = uniqueName();

            await expect(
                Database.beginTransaction(async () => {
                    await insertModel(outer);
                    await Database.beginTransaction(async () => {
                        await insertModel(inner);
                    });
                    throw new Error('Roll back the outer transaction');
                }),
            ).rejects.toThrow('Roll back the outer transaction');

            expect(await countModels(inner)).toEqual(1);
            expect(await countModels(outer)).toEqual(0);
            await Database.delete('DELETE FROM testModels where name = ?', [inner]);
        });

        test('A transaction started by work that runs after a commit commits on its own, with a warning', async () => {
            const name = uniqueName();
            let later!: Promise<void>;

            await Database.beginTransaction(async () => {
                later = wait(50).then(() =>
                    Database.beginTransaction(async () => {
                        await insertModel(name);
                    }),
                );
            });
            await later;

            expect(await countModels(name)).toEqual(1);
            expect(transactionWarnings()).toHaveLength(1);
            await Database.delete('DELETE FROM testModels where name = ?', [name]);
        });

        test('A transaction started by work that runs after a rollback throws', async () => {
            // It would keep that work, while the rest of the transaction was rolled back
            const name = uniqueName();
            let later!: Promise<void>;

            await expect(
                Database.beginTransaction(async () => {
                    later = wait(50).then(() =>
                        Database.beginTransaction(async () => {
                            await insertModel(name);
                        }),
                    );
                    throw new Error('Roll back the transaction');
                }),
            ).rejects.toThrow('Roll back the transaction');

            await expect(later).rejects.toThrow('or after it failed');
            expect(await countModels(name)).toEqual(0);
        });

        test('Work started with outsideTransaction runs outside the transaction, without a warning', async () => {
            const name = uniqueName();
            let later!: Promise<unknown>;

            await expect(
                Database.beginTransaction(async () => {
                    await Database.outsideTransaction(() => insertModel(name));
                    later = Database.outsideTransaction(() =>
                        wait(50).then(() => Database.getTransactionConnection()),
                    );
                    throw new Error('Roll back the transaction');
                }),
            ).rejects.toThrow();

            // Not rolled back: it was not part of the transaction
            expect(await countModels(name)).toEqual(1);
            expect(await later).toBeUndefined();
            expect(transactionWarnings()).toHaveLength(0);

            await Database.delete('DELETE FROM testModels where name = ?', [name]);
        });

        test('afterCommit runs after the commit, outside the transaction', async () => {
            const name = uniqueName();
            const steps: string[] = [];
            // Asserted after the transaction: errors in the handler are only logged
            let connectionInHandler: unknown = 'not set';
            let countInHandler: number | undefined;

            await Database.beginTransaction(async () => {
                await insertModel(name);
                await Database.afterCommit(async () => {
                    steps.push('after commit');
                    connectionInHandler = Database.getTransactionConnection();

                    // On another connection: only visible when committed
                    countInHandler = await countModels(name);
                });
                steps.push('transaction');
            });

            expect(steps).toEqual(['transaction', 'after commit']);
            // Without a warning: outside the transaction, not in a transaction that ended
            expect(connectionInHandler).toBeUndefined();
            expect(transactionWarnings()).toHaveLength(0);
            expect(countInHandler).toEqual(1);
            await Database.delete('DELETE FROM testModels where name = ?', [name]);
        });

        test('afterCommit runs in the async context it was called in', async () => {
            // E.g. who made the change, for the audit log of what the handler changes
            const storage = new AsyncLocalStorage<string>();
            let valueInHandler: string | undefined;

            await Database.beginTransaction(async () => {
                await storage.run('inside', async () => {
                    await Database.afterCommit(async () => {
                        valueInHandler = storage.getStore();
                    });
                });
            });

            expect(valueInHandler).toEqual('inside');
        });

        test('afterCommit never runs when the transaction rolls back', async () => {
            let ran = false;

            await expect(
                Database.beginTransaction(async () => {
                    await Database.afterCommit(async () => {
                        ran = true;
                    });
                    throw new Error('Roll back the transaction');
                }),
            ).rejects.toThrow();

            expect(ran).toBe(false);
        });

        test('afterCommit from work that runs after a rollback never runs', async () => {
            let ran = false;
            let later!: Promise<void>;

            await expect(
                Database.beginTransaction(async () => {
                    later = wait(50).then(() =>
                        Database.afterCommit(async () => {
                            ran = true;
                        }),
                    );
                    throw new Error('Roll back the transaction');
                }),
            ).rejects.toThrow('Roll back the transaction');

            await later;
            expect(ran).toBe(false);
        });

        test('afterCommit from work that runs after the commit runs right away, outside it', async () => {
            let connectionInHandler: unknown = 'not set';
            let later!: Promise<void>;

            await Database.beginTransaction(async () => {
                later = wait(50).then(() =>
                    Database.afterCommit(async () => {
                        connectionInHandler = Database.getTransactionConnection();
                    }),
                );
            });

            await later;
            expect(connectionInHandler).toBeUndefined();
            expect(transactionWarnings()).toHaveLength(0);
        });

        test('isInTransaction is only true while the transaction is open, without a warning', async () => {
            let inside = false;
            let later!: Promise<boolean>;

            await Database.beginTransaction(async () => {
                inside = Database.isInTransaction();
                later = wait(50).then(() => Database.isInTransaction());
            });

            expect(inside).toBe(true);
            expect(await later).toBe(false);
            expect(Database.isInTransaction()).toBe(false);
            expect(transactionWarnings()).toHaveLength(0);
        });

        test('afterCommit while the transaction commits runs after the commit', async () => {
            let ran = false;
            let release!: () => void;
            const released = new Promise<void>((resolve) => (release = resolve));
            let stray!: Promise<void>;

            await Database.beginTransaction(async () => {
                // Work that isn't awaited, and calls afterCommit during the commit
                stray = released.then(() =>
                    Database.afterCommit(async () => {
                        ran = true;
                    }),
                );
                const connection = Database.getTransactionConnection()!;
                const commit = connection.commit.bind(connection);
                vi.spyOn(connection, 'commit').mockImplementation(async () => {
                    release();
                    await stray;
                    expect(ran).toBe(false);
                    return await commit();
                });
            });

            expect(ran).toBe(true);
        });

        test('When the commit fails, afterCommit never runs and the connection is not given back to the pool', async () => {
            let ran = false;
            let ranLater = false;
            let destroyed = false;
            let released = false;
            let later!: Promise<void>;
            // Logs the dropped handlers: the commit may have succeeded anyway

            await expect(
                Database.beginTransaction(async () => {
                    await Database.afterCommit(async () => {
                        ran = true;
                    });
                    later = wait(50).then(() =>
                        Database.afterCommit(async () => {
                            ranLater = true;
                        }),
                    );
                    const connection = Database.getTransactionConnection()!;
                    const rollback = connection.rollback.bind(connection);
                    const destroy = connection.destroy.bind(connection);
                    vi.spyOn(connection, 'commit').mockImplementation(async () => {
                        await rollback();
                        throw new Error('Commit failed');
                    });
                    vi.spyOn(connection, 'destroy').mockImplementation(() => {
                        destroyed = true;
                        destroy();
                    });
                    vi.spyOn(connection, 'release').mockImplementation(() => {
                        released = true;
                    });
                }),
            ).rejects.toThrow('Commit failed: COMMIT');

            await later;
            expect(ran).toBe(false);
            expect(ranLater).toBe(false);
            expect(emit).toHaveBeenCalledWith(
                expect.objectContaining({
                    body: 'Dropped afterCommit handlers of a transaction whose commit failed',
                    attributes: { afterCommitCount: 1 },
                }),
            );

            // The transaction may still be open on it
            expect(destroyed).toBe(true);
            expect(released).toBe(false);
        });

        test('Queries of work that runs while the transaction commits throw', async () => {
            // The commit can still fail: saved on its own, that work would be kept without the rest
            const name = uniqueName();
            let release!: () => void;
            const released = new Promise<void>((resolve) => (release = resolve));
            let stray!: Promise<void>;

            let inTransactionWhileCommitting: boolean | undefined;

            await Database.beginTransaction(async () => {
                stray = released.then(() => {
                    inTransactionWhileCommitting = Database.isInTransaction();
                    return insertModel(name);
                });
                const connection = Database.getTransactionConnection()!;
                const commit = connection.commit.bind(connection);
                vi.spyOn(connection, 'commit').mockImplementation(async () => {
                    release();
                    await stray.catch(() => undefined);
                    return await commit();
                });
            });

            await expect(stray).rejects.toThrow('started while its transaction was committing');
            expect(inTransactionWhileCommitting).toBe(false);
            expect(await countModels(name)).toEqual(0);
        });

        test('Reports a failed rollback, preserves the original rejection and destroys the connection', async () => {
            // The transaction may still be open on it
            let destroyed = false;
            let released = false;
            const transactionError = new Error('Roll back the transaction');
            const rollbackError = new Error('Rollback failed');
            const report = vi.fn();
            setExceptionReporter(report);

            await expect(
                Database.beginTransaction(async () => {
                    const connection = Database.getTransactionConnection()!;
                    const destroy = connection.destroy.bind(connection);
                    vi.spyOn(connection, 'rollback').mockRejectedValue(rollbackError);
                    vi.spyOn(connection, 'destroy').mockImplementation(() => {
                        destroyed = true;
                        destroy();
                    });
                    vi.spyOn(connection, 'release').mockImplementation(() => {
                        released = true;
                    });
                    throw transactionError;
                }),
            ).rejects.toBe(transactionError);

            expect(destroyed).toBe(true);
            expect(released).toBe(false);
            expect(report).toHaveBeenCalledExactlyOnceWith(
                'backend.database.rollback',
                expect.objectContaining({ message: 'Rollback failed: ROLLBACK' }),
            );
            expect(report.mock.calls[0][1]).toHaveProperty('cause', rollbackError);
        });

        test('afterCommit runs right away outside a transaction', async () => {
            let ran = false;
            await Database.afterCommit(async () => {
                ran = true;
            });
            expect(ran).toBe(true);
        });

        test('Reports unexpected afterCommit failures and still runs the remaining handlers', async () => {
            const name = uniqueName();
            const failure = new Error('Failed');
            const report = vi.fn();
            const later = vi.fn();
            setExceptionReporter(report);

            await Database.beginTransaction(async () => {
                await insertModel(name);
                await Database.afterCommit(() => Promise.reject(failure));
                await Database.afterCommit(() =>
                    Promise.reject(
                        new SimpleError({ code: 'expected', message: 'Expected failure' }),
                    ),
                );
                await Database.afterCommit(later);
            });

            expect(await countModels(name)).toEqual(1);
            await Database.delete('DELETE FROM testModels where name = ?', [name]);
            expect(emit).toHaveBeenCalledWith(
                expect.objectContaining({
                    body: 'Failed to run a handler after committing a transaction',
                }),
            );
            expect(later).toHaveBeenCalledOnce();
            expect(report).toHaveBeenCalledExactlyOnceWith(
                'backend.database.after_commit',
                failure,
            );
            expect(report.mock.calls[0][1]).toBe(failure);
        });
    });
});

describe('Database query errors', () => {
    test('A failing query has the stack of the code that ran it', async () => {
        async function selectFromMissingTable() {
            // Lowercase: a MySQL on macOS (lower_case_table_names=2) reports the name in lowercase.
            await Database.select('SELECT * FROM missing_table_for_stack_test');
        }

        const error = await selectFromMissingTable().catch((e: unknown) => e);

        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).toContain('missing_table_for_stack_test');
        expect((error as Error).stack).toContain('selectFromMissingTable');
    });
});
