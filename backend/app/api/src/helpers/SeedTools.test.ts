import { Organization, OrganizationFactory } from '@stamhoofd/models';
import { Database, DatabaseInstance } from '@stamhoofd/node-database';

import { SeedTools } from './SeedTools.js';

describe('SeedTools.createBatchProcessor', () => {
    test('With a transaction per batch, every action runs in the transaction of its batch', async () => {
        const inTransaction: boolean[] = [];
        const processor = SeedTools.createBatchProcessor<number>({
            batchSize: 2,
            useTransactionPerBatch: true,
            action: async () => {
                inTransaction.push(Database.instance.getTransactionConnection() !== undefined);
            },
        });

        for (const item of [1, 2, 3]) {
            await processor.execute(item);
        }
        await processor.finish();

        expect(inTransaction).toEqual([true, true, true]);
    });

    test('With a transaction per batch, a failing action rolls back the other actions of its batch', async () => {
        const organization = await new OrganizationFactory({}).create();
        const originalName = organization.name;
        const processor = SeedTools.createBatchProcessor<string>({
            batchSize: 2,
            useTransactionPerBatch: true,
            action: async (name) => {
                if (name === 'fail') {
                    throw new Error('Failed');
                }
                organization.name = name;
                await organization.save();
            },
        });

        await processor.execute('Changed');
        await processor.execute('fail');
        await expect(processor.finish()).rejects.toThrow('Failed');

        expect((await Organization.getByID(organization.id))?.name).toBe(originalName);
    });

    test('With a transaction per batch, no action of the batch runs after a failing one', async () => {
        // After a deadlock, MySQL already ended the transaction: later actions would be saved on their own
        const started: string[] = [];
        const processor = SeedTools.createBatchProcessor<string>({
            batchSize: 3,
            useTransactionPerBatch: true,
            action: async (item) => {
                started.push(item);
                if (item === 'fail') {
                    throw new Error('Failed');
                }
            },
        });

        for (const item of ['a', 'fail', 'b']) {
            await processor.execute(item);
        }
        await expect(processor.finish()).rejects.toThrow('Failed');

        expect(started).toEqual(['a', 'fail']);
    });

    test('Finishing without items starts no transaction', async () => {
        const beginTransaction = vi.spyOn(DatabaseInstance.prototype, 'beginTransaction');
        const processor = SeedTools.createBatchProcessor<number>({
            batchSize: 2,
            useTransactionPerBatch: true,
            action: async () => {},
        });

        await processor.finish();

        expect(beginTransaction).not.toHaveBeenCalled();
        beginTransaction.mockRestore();
    });

    test('With a transaction per batch, a failing batch keeps the batches before it', async () => {
        const organization = await new OrganizationFactory({}).create();
        const processor = SeedTools.createBatchProcessor<string>({
            batchSize: 1,
            useTransactionPerBatch: true,
            action: async (name) => {
                if (name === 'fail') {
                    throw new Error('Failed');
                }
                organization.name = name;
                await organization.save();
            },
        });

        await processor.execute('First batch');
        await processor.execute('fail');
        await expect(processor.finish()).rejects.toThrow('Failed');

        expect((await Organization.getByID(organization.id))?.name).toBe('First batch');
    });

    test('Without a transaction per batch, an action that fails while the next item is fetched fails the batch', async () => {
        // Not an unhandled rejection, which would stop the process
        const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
        const processor = SeedTools.createBatchProcessor<number>({
            batchSize: 1,
            action: async () => {
                await wait(10);
                throw new Error('Failed');
            },
        });

        await processor.execute(1);
        // E.g. fetching the next page of items
        await wait(50);
        await expect(processor.execute(2)).rejects.toThrow('Failed');
    });

    test('Without a transaction per batch, every action runs', async () => {
        const processed: number[] = [];
        const processor = SeedTools.createBatchProcessor<number>({
            batchSize: 2,
            action: async (item) => {
                processed.push(item);
            },
        });

        for (const item of [1, 2, 3]) {
            await processor.execute(item);
        }
        await processor.finish();

        expect(processed).toEqual([1, 2, 3]);
    });
});
