import { AsyncLocalStorage } from 'node:async_hooks';
import { isDebouncedError, QueueHandler } from './QueueHandler.js';

describe('QueueHandler', () => {
    it('recurses only for an exact key and reports the active queue scopes', async () => {
        const outer = { queue: 'test' } as const;
        const inner = { queue: 'test', id: '' } as const;

        await QueueHandler.schedule({
            ...outer,
            handler: async () => {
                await QueueHandler.schedule({
                    ...inner,
                    handler: async () => {
                        expect(QueueHandler.currentQueues()).toEqual([outer, inner]);
                        await QueueHandler.schedule({
                            ...outer,
                            handler: async () => {
                                expect(QueueHandler.currentQueues()).toEqual([outer, inner]);
                            },
                        });
                    },
                });
            },
        });

        expect(QueueHandler.currentQueues()).toEqual([]);
    });

    it('serializes and cancels only jobs with the exact queue key', async () => {
        const key = { queue: 'test', id: 'scope/1' } as const;
        let release!: () => void;
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        const active = QueueHandler.schedule({
            ...key,
            handler: async ({ abort }) => {
                await gate;
                abort.throwIfAborted();
            },
        });
        const handler = vi.fn(async () => {});
        const queued = QueueHandler.schedule({ ...key, handler });
        const outcome = Promise.allSettled([active, queued]);
        const reason = new Error('Canceled');

        try {
            expect(QueueHandler.getSize({ ...key })).toBe(2);
            expect(QueueHandler.isRunning({ queue: 'test' })).toBe(false);
            QueueHandler.cancel({ queue: 'test' });
            await QueueHandler.schedule({
                queue: 'test',
                id: 'scope/2',
                handler: async () => {
                    expect(QueueHandler.getSize(key)).toBe(2);
                },
            });
            QueueHandler.cancel({ ...key }, reason);
            expect(handler).not.toHaveBeenCalled();
        } finally {
            release();
            expect(await outcome).toEqual([
                { status: 'fulfilled', value: undefined },
                { status: 'rejected', reason },
            ]);
        }

        expect(handler).not.toHaveBeenCalled();
        expect(QueueHandler.getSize(key)).toBe(0);
    });

    it('resets a debounce only for the same queue key', async () => {
        vi.useFakeTimers();
        try {
            const key = { queue: 'test', id: 'debounce' } as const;
            const replaced = QueueHandler.debounce({
                ...key,
                handler: async () => 'old',
                timeout: 10,
            });
            const wasDebounced = replaced.catch(isDebouncedError);
            const unaffected = QueueHandler.debounce({
                queue: 'test',
                handler: async () => 'other',
                timeout: 10,
            });

            await vi.advanceTimersByTimeAsync(5);
            const latestHandler = vi.fn(async () => 'latest');
            const latest = QueueHandler.debounce({ ...key, handler: latestHandler, timeout: 10 });

            await vi.advanceTimersByTimeAsync(5);
            expect(await wasDebounced).toBe(true);
            expect(await unaffected).toBe('other');
            expect(latestHandler).not.toHaveBeenCalled();

            await vi.advanceTimersByTimeAsync(5);
            expect(await latest).toBe('latest');
        } finally {
            vi.useRealTimers();
        }
    });

    it('Guards against deadlocks', async () => {
        const result = await QueueHandler.schedule({
            queue: 'test',
            handler: async () => {
                return QueueHandler.schedule({
                    queue: 'test',
                    handler: async () => {
                        return 'test';
                    },
                });
            },
        });

        expect(result).toBe('test');
    });

    it('Work started in a queue run that finished waits for the queue again', async () => {
        // E.g. a timer or a promise that isn't awaited: it is no longer part of that run
        const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
        const steps: string[] = [];
        let later!: Promise<void>;

        await QueueHandler.schedule({
            queue: 'test',
            id: 'test-finished-run',
            handler: async () => {
                later = wait(20).then(() =>
                    QueueHandler.schedule({
                        queue: 'test',
                        id: 'test-finished-run',
                        handler: async () => {
                            steps.push('later');
                        },
                    }),
                );
            },
        });

        const other = QueueHandler.schedule({
            queue: 'test',
            id: 'test-finished-run',
            handler: async () => {
                steps.push('other started');
                await wait(50);
                steps.push('other finished');
            },
        });

        await Promise.all([later, other]);
        expect(steps).toEqual(['other started', 'other finished', 'later']);
    });

    it('Another async context keeps the queue runs it was given, until they finish', async () => {
        const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
        const steps: string[] = [];
        let queues!: ReturnType<typeof QueueHandler.asyncLocalStorage.getStore>;

        await QueueHandler.schedule({
            queue: 'test',
            id: 'test-passed-store',
            handler: async () => {
                queues = QueueHandler.asyncLocalStorage.getStore();
                // Would wait for itself without the store
                await QueueHandler.outsideQueues(() =>
                    QueueHandler.asyncLocalStorage.run(queues ?? [], () =>
                        QueueHandler.schedule({
                            queue: 'test',
                            id: 'test-passed-store',
                            handler: async () => {
                                steps.push('during run');
                            },
                        }),
                    ),
                );
            },
        });

        const other = QueueHandler.schedule({
            queue: 'test',
            id: 'test-passed-store',
            handler: async () => {
                steps.push('other started');
                await wait(50);
                steps.push('other finished');
            },
        });
        const after = QueueHandler.outsideQueues(() =>
            QueueHandler.asyncLocalStorage.run(queues ?? [], () =>
                QueueHandler.schedule({
                    queue: 'test',
                    id: 'test-passed-store',
                    handler: async () => {
                        steps.push('after run');
                    },
                }),
            ),
        );

        await Promise.all([other, after]);
        expect(steps).toEqual(['during run', 'other started', 'other finished', 'after run']);
    });

    it('Guards against deep deadlocks', async () => {
        const result = await QueueHandler.schedule({
            queue: 'test',
            handler: async () => {
                return QueueHandler.schedule({
                    queue: 'other',
                    handler: async () => {
                        return QueueHandler.schedule({
                            queue: 'test',
                            handler: async () => {
                                return QueueHandler.schedule({
                                    queue: 'other',
                                    handler: async () => {
                                        return QueueHandler.schedule({
                                            queue: 'test',
                                            handler: async () => {
                                                return 'test';
                                            },
                                        });
                                    },
                                });
                            },
                        });
                    },
                });
            },
        });

        expect(result).toBe('test');
    });

    it('Inherits the right AsyncLocalStorage context', async () => {
        const context = new AsyncLocalStorage<string>();

        const ranContexts: string[] = [];
        const promises: Promise<void>[] = [];

        // Do some quick scheduling
        for (let i = 0; i < 20; i++) {
            promises.push(
                context.run(i.toString(), async () => {
                    return await QueueHandler.schedule({
                        queue: 'test',
                        handler: async () => {
                            await new Promise<void>((resolve) => {
                                setTimeout(() => {
                                    resolve();
                                }, 100);
                            });

                            if (i.toString() === context.getStore()) {
                                ranContexts.push(context.getStore() ?? '');
                            }
                        },
                    });
                }),
            );
        }

        await Promise.allSettled(promises);

        expect(ranContexts).toHaveLength(20);
        expect(ranContexts.sort()).toEqual(
            [
                '0',
                '1',
                '2',
                '3',
                '4',
                '5',
                '6',
                '7',
                '8',
                '9',
                '10',
                '11',
                '12',
                '13',
                '14',
                '15',
                '16',
                '17',
                '18',
                '19',
            ].sort(),
        );
    });

    it('Inherits the right AsyncLocalStorage context with parallel execution', async () => {
        const context = new AsyncLocalStorage<string>();

        const ranContexts: string[] = [];
        const promises: Promise<void>[] = [];

        // Do some quick scheduling
        for (let i = 0; i < 50; i++) {
            promises.push(
                context.run(i.toString(), async () => {
                    await QueueHandler.schedule({
                        queue: 'test',
                        handler: async () => {
                            await new Promise<void>((resolve) => {
                                setTimeout(() => {
                                    resolve();
                                }, 100);
                            });

                            if (i.toString() === context.getStore()) {
                                ranContexts.push(context.getStore() ?? '');
                            }
                        },
                        parallel: 5,
                    });
                }),
            );
        }

        await Promise.allSettled(promises);

        expect(ranContexts).toHaveLength(50);
        expect(ranContexts.sort()).toEqual(
            [
                '0',
                '1',
                '2',
                '3',
                '4',
                '5',
                '6',
                '7',
                '8',
                '9',
                '10',
                '11',
                '12',
                '13',
                '14',
                '15',
                '16',
                '17',
                '18',
                '19',
                '20',
                '21',
                '22',
                '23',
                '24',
                '25',
                '26',
                '27',
                '28',
                '29',
                '30',
                '31',
                '32',
                '33',
                '34',
                '35',
                '36',
                '37',
                '38',
                '39',
                '40',
                '41',
                '42',
                '43',
                '44',
                '45',
                '46',
                '47',
                '48',
                '49',
            ].sort(),
        );
    });
});
