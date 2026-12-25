import { Database } from '@stamhoofd/node-database';
import { randomUUID } from 'node:crypto';
import { SequenceCounter } from './SequenceCounter.js';

afterEach(async () => {
    await SequenceCounter.delete();
});

test('concurrent allocations share a series and respect its minimum', async () => {
    const series = `test:${randomUUID()}`;
    const numbers = await Promise.all(
        Array.from({ length: 8 }, () => SequenceCounter.next(series)),
    );
    expect(numbers.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(await SequenceCounter.next(series, 42)).toBe(42);
    expect(await SequenceCounter.next(series, 10)).toBe(43);
    expect(await SequenceCounter.next(series.toUpperCase(), 5)).toBe(5);
});

test('a sequence cannot allocate an integer that JavaScript would round', async () => {
    const series = `test:${randomUUID()}`;
    expect(await SequenceCounter.next(series, Number.MAX_SAFE_INTEGER)).toBe(
        Number.MAX_SAFE_INTEGER,
    );
    await expect(SequenceCounter.next(series)).rejects.toMatchObject({
        code: 'ER_CHECK_CONSTRAINT_VIOLATED',
    });
});

test('rolling back releases both new and existing sequence numbers', async () => {
    const series = `test:${randomUUID()}`;
    expect(await SequenceCounter.next(series)).toBe(1);
    await expect(
        Database.instance.beginTransaction(async () => {
            expect(await SequenceCounter.next(series)).toBe(2);
            expect(await SequenceCounter.next(`${series}:new`)).toBe(1);
            throw new Error('rollback');
        }),
    ).rejects.toThrow('rollback');
    expect(await SequenceCounter.next(series)).toBe(2);
    expect(await SequenceCounter.next(`${series}:new`)).toBe(1);
});
