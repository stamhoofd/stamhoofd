import { AsyncLocalStorage } from 'node:async_hooks';
import { QueueHandler } from './QueueHandler.js';

describe('QueueHandler', () => {
    it('Guards against deadlocks', async () => {
        const result = await QueueHandler.schedule('test', async () => {
            return QueueHandler.schedule('test', async () => {
                return 'test';
            });
        });

        expect(result).toBe('test');
    });

    it('Work started in a queue run that finished waits for the queue again', async () => {
        // E.g. a timer or a promise that isn't awaited: it is no longer part of that run
        const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
        const steps: string[] = [];
        let later!: Promise<void>;

        await QueueHandler.schedule('test-finished-run', async () => {
            later = wait(20).then(() =>
                QueueHandler.schedule('test-finished-run', async () => {
                    steps.push('later');
                }),
            );
        });

        const other = QueueHandler.schedule('test-finished-run', async () => {
            steps.push('other started');
            await wait(50);
            steps.push('other finished');
        });

        await Promise.all([later, other]);
        expect(steps).toEqual(['other started', 'other finished', 'later']);
    });

    it('Another async context keeps the queue runs it was given, until they finish', async () => {
        const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
        const steps: string[] = [];
        let queues!: ReturnType<typeof QueueHandler.asyncLocalStorage.getStore>;

        await QueueHandler.schedule('test-passed-store', async () => {
            queues = QueueHandler.asyncLocalStorage.getStore();
            // Would wait for itself without the store
            await QueueHandler.outsideQueues(() =>
                QueueHandler.asyncLocalStorage.run(queues ?? [], () =>
                    QueueHandler.schedule('test-passed-store', async () => {
                        steps.push('during run');
                    }),
                ),
            );
        });

        const other = QueueHandler.schedule('test-passed-store', async () => {
            steps.push('other started');
            await wait(50);
            steps.push('other finished');
        });
        const after = QueueHandler.outsideQueues(() =>
            QueueHandler.asyncLocalStorage.run(queues ?? [], () =>
                QueueHandler.schedule('test-passed-store', async () => {
                    steps.push('after run');
                }),
            ),
        );

        await Promise.all([other, after]);
        expect(steps).toEqual(['during run', 'other started', 'other finished', 'after run']);
    });

    it('Guards against deep deadlocks', async () => {
        const result = await QueueHandler.schedule('test', async () => {
            return QueueHandler.schedule('other', async () => {
                return QueueHandler.schedule('test', async () => {
                    return QueueHandler.schedule('other', async () => {
                        return QueueHandler.schedule('test', async () => {
                            return 'test';
                        });
                    });
                });
            });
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
                    return await QueueHandler.schedule('test', async () => {
                        await new Promise<void>((resolve) => {
                            setTimeout(() => {
                                resolve();
                            }, 100);
                        });

                        if (i.toString() === context.getStore()) {
                            ranContexts.push(context.getStore() ?? '');
                        }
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
                    await QueueHandler.schedule(
                        'test',
                        async () => {
                            await new Promise<void>((resolve) => {
                                setTimeout(() => {
                                    resolve();
                                }, 100);
                            });

                            if (i.toString() === context.getStore()) {
                                ranContexts.push(context.getStore() ?? '');
                            }
                        },
                        5,
                    );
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
