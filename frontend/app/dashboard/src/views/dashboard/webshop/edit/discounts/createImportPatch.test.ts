import { PrivateDiscountCode } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import type { ParsedDiscountCodeRow } from './createImportPatch';
import { createImportPatch, ImportProgress } from './createImportPatch';

function runImport(rows: ParsedDiscountCodeRow[], saved: PrivateDiscountCode[] = [], progress = new ImportProgress()) {
    return createImportPatch({
        rows,
        existingByCode: new Map(saved.map(c => [c.code.toLowerCase(), c])),
        existingByEmail: new Map(saved.flatMap(c => c.email ? [[c.email, c] as const] : [])),
        progress,
    });
}

/**
 * Creates one row, and remembers it like the view does once it is saved
 */
function createSaved(row: ParsedDiscountCodeRow, progress: ImportProgress) {
    const { patch, createdRows } = runImport([row], [], progress);
    const [{ put }] = patch.getPuts();
    progress.createdCodes.set(createdRows.get(put.code)!, put.code);
    return put;
}

test('trying again after a part was saved creates no code twice', () => {
    const rows = Array.from({ length: 450 }, (_, row) => ({ row, code: null, email: null }));
    const progress = new ImportProgress();
    const first = runImport(rows, [], progress).patch.getPuts().map(p => p.put);
    expect(new Set(first.map(c => c.code)).size).toBe(450);

    // Also when the response got lost: then only the codes that were made up are known
    const saved = first.slice(0, 200);
    const { patch } = runImport(rows, saved, progress);
    expect(patch.getPatches().map(p => p.id)).toEqual(saved.map(c => c.id));
    expect(patch.getPuts().map(p => p.put.code)).toEqual(first.slice(200).map(c => c.code));
});

test('updates existing codes by code, and otherwise by email address', () => {
    const byCode = PrivateDiscountCode.create({ code: 'NOOR' });
    const byEmail = PrivateDiscountCode.create({ code: 'OLD', email: 'lena@test.be' });
    const { patch, createdRows } = runImport([
        { row: 1, code: 'NOOR', email: null, maximumUsage: 1 },
        { row: 2, code: null, email: 'lena@test.be' },
        { row: 3, code: 'NEW', email: null },
    ], [byCode, byEmail]);
    expect(patch.getPatches().map(p => [p.id, p.code, p.maximumUsage])).toEqual([[byCode.id, 'NOOR', 1], [byEmail.id, 'OLD', undefined]]);
    expect(patch.getPuts().map(p => p.put.code)).toEqual(['NEW']);
    // The other codes were not created by this import
    expect([...createdRows]).toEqual([['NEW', 3]]);
});

describe('the columns can change before trying again', () => {
    test('a made up code never replaces an existing code', () => {
        const progress = new ImportProgress();
        // The column of the email addresses was not chosen the first time, and nothing was saved
        runImport([{ row: 1, code: null, email: null }], [], progress);
        const existing = PrivateDiscountCode.create({ code: 'OLD', email: 'lena@test.be' });
        const { patch } = runImport([{ row: 1, code: null, email: 'lena@test.be' }], [existing], progress);
        expect(patch.getPuts()).toEqual([]);
        expect(patch.getPatches().map(p => [p.id, p.code])).toEqual([[existing.id, 'OLD']]);
    });

    test('a saved row with a made up code gets the code of the file', () => {
        const progress = new ImportProgress();
        const saved = createSaved({ row: 1, code: null, email: null }, progress);
        const { patch, createdRows } = runImport([{ row: 1, code: '1A', email: null }], [saved], progress);
        expect(patch.getPuts()).toEqual([]);
        expect(patch.getPatches().map(p => [p.id, p.code])).toEqual([[saved.id, '1A']]);
        expect([...createdRows]).toEqual([['1A', 1]]);
    });

    test('a saved row is found when the column of the codes is no longer chosen', () => {
        const progress = new ImportProgress();
        const saved = createSaved({ row: 1, code: '9000', email: null }, progress);
        const { patch } = runImport([{ row: 1, code: null, email: null }], [saved], progress);
        expect(patch.getPuts()).toEqual([]);
        expect(patch.getPatches().map(p => p.id)).toEqual([saved.id]);
    });

    test('a code of the file that was not saved is not used when its column is no longer chosen', () => {
        const progress = new ImportProgress();
        runImport([{ row: 1, code: '1A', email: null }], [], progress);
        const [created] = runImport([{ row: 1, code: null, email: null }], [], progress).patch.getPuts();
        expect(created.put.code).not.toBe('1A');
    });
});
