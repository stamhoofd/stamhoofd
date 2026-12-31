import { column } from '../decorators/Column.js';
import { Database } from './Database.js';
import { DatabaseError } from './DatabaseError.js';
import { Model } from './Model.js';

class Entry extends Model {
    static table = 'testInsertOrGet';

    @column({ type: 'integer', primary: true })
    id: number | null = null;

    @column({ type: 'string' })
    tenant = 'first';

    @column({ type: 'string', beforeSave: (name: string) => name.trim() })
    name = 'example';

    @column({ type: 'string' })
    label = 'original';
}

describe('Model.insertOrGet', () => {
    beforeEach(async () => {
        await Database.delete('DELETE FROM testInsertOrGet');
    });

    afterEach(() => {
        Entry.modelEventBus.removeListener(Entry);
    });

    test('inserts once and returns the persisted values without updating or emitting another event', async () => {
        const events: string[] = [];
        Entry.modelEventBus.addListener(Entry, (event) => {
            events.push(event.type);
        });
        const entry = new Entry();
        expect(await entry.insertOrGet(['label'])).toBe(entry);
        expect(entry.id).toEqual(expect.any(Number));
        expect(entry.existsInDatabase).toBe(true);

        const duplicate = new Entry();
        duplicate.name = 'different';
        const existing = await duplicate.insertOrGet(['label']);
        expect(existing).toBeInstanceOf(Entry);
        expect(existing.id).toBe(entry.id);
        expect(existing.name).toBe('example');
        expect(existing.existsInDatabase).toBe(true);
        expect(duplicate.existsInDatabase).toBe(false);
        expect(await existing.save()).toBe(false);
        expect(events).toEqual(['created']);
        expect((await Entry.getByID(entry.id!))?.name).toBe('example');
    });

    test('uses every composite key column after beforeSave transforms', async () => {
        await new Entry().save();
        const other = new Entry();
        other.tenant = 'second';
        other.label = 'other';
        await other.save();

        const candidate = new Entry();
        candidate.tenant = 'second';
        candidate.name = ' example ';
        candidate.label = 'ignored';
        expect((await candidate.insertOrGet(['tenant', 'name'])).id).toBe(other.id);
    });

    test('concurrent inserts return the same row', async () => {
        const entries = [new Entry(), new Entry()];
        entries[1].label = 'other';
        const [a, b] = await Promise.all(
            entries.map((entry) => entry.insertOrGet(['tenant', 'name'])),
        );
        expect(a.id).toBe(b.id);
        expect(a.label).toBe(b.label);
        expect(entries.filter((entry) => entry.existsInDatabase)).toHaveLength(1);
    });

    test('reads the winner even if a transaction already observed a missing row', async () => {
        await Database.beginTransaction(async () => {
            expect(await Entry.all()).toHaveLength(0);
            const winner = new Entry();
            await Database.instance.outsideTransaction(() => winner.save());
            const candidate = new Entry();
            candidate.label = 'ignored';
            expect((await candidate.insertOrGet(['tenant', 'name'])).id).toBe(winner.id);
        });
    });

    test('propagates a duplicate on another constraint when the requested key is absent', async () => {
        await new Entry().save();
        const candidate = new Entry();
        candidate.tenant = 'other';
        await expect(candidate.insertOrGet(['tenant', 'name'])).rejects.toMatchObject({
            code: 'ER_DUP_ENTRY',
        });
    });

    test('does not pick an arbitrary row if the lookup is ambiguous', async () => {
        await new Entry().save();
        const other = new Entry();
        other.label = 'other';
        other.name = 'another';
        await other.save();
        await expect(new Entry().insertOrGet(['tenant'])).rejects.toMatchObject({
            code: 'ER_DUP_ENTRY',
        });
    });

    test('propagates other insert errors even if the requested row exists', async () => {
        await new Entry().save();
        const candidate = new Entry();
        candidate.label = 'x'.repeat(33);
        await expect(candidate.insertOrGet(['tenant', 'name'])).rejects.toMatchObject({
            code: 'ER_DATA_TOO_LONG',
        });
    });

    test('propagates duplicate errors from beforeSave even when the requested row exists', async () => {
        await new Entry().save();
        const error = new DatabaseError(
            'beforeSave',
            Object.assign(new Error(), { code: 'ER_DUP_ENTRY' }),
        );
        const candidate = new Entry();
        candidate.beforeSave = () => {
            throw error;
        };
        await expect(candidate.insertOrGet(['label'])).rejects.toBe(error);
    });

    test('propagates duplicate errors from listeners after a successful insert', async () => {
        const error = new DatabaseError(
            'listener',
            Object.assign(new Error(), { code: 'ER_DUP_ENTRY' }),
        );
        Entry.modelEventBus.addListener(Entry, () => {
            throw error;
        });
        await expect(new Entry().insertOrGet(['label'])).rejects.toBe(error);
    });

    test('leaves inserts and creation events subject to rollback', async () => {
        const listener = vi.fn();
        Entry.modelEventBus.addListener(Entry, listener);
        await expect(
            Database.beginTransaction(async () => {
                await new Entry().insertOrGet(['label']);
                expect(await Entry.all()).toHaveLength(1);
                throw new Error('roll back');
            }),
        ).rejects.toThrow('roll back');
        expect(await Entry.all()).toHaveLength(0);
        expect(listener).not.toHaveBeenCalled();
    });

    test('rejects invalid keys before inserting and never updates a saved instance', async () => {
        const entry = new Entry();
        await expect(entry.insertOrGet([])).rejects.toThrow();
        await expect(entry.insertOrGet(['existsInDatabase'])).rejects.toThrow();
        await expect(entry.insertOrGet(['id'])).rejects.toThrow();
        expect(await Entry.all()).toHaveLength(0);
        await entry.save();
        entry.label = 'changed';
        await expect(entry.insertOrGet(['label'])).rejects.toThrow();
        expect((await Entry.getByID(entry.id!))?.label).toBe('original');
    });
});
