import { PrivateDiscountCode } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import type { ParsedDiscountCodeRow } from './createImportPatch';
import { createImportPatch } from './createImportPatch';

function runImport(rows: ParsedDiscountCodeRow[], saved: PrivateDiscountCode[] = [], generatedCodes = new Map<number, string>()) {
    return createImportPatch({
        rows,
        existingByCode: new Map(saved.map(c => [c.code.toLowerCase(), c])),
        existingByEmail: new Map(saved.flatMap(c => c.email ? [[c.email, c] as const] : [])),
        generatedCodes,
    });
}

test('trying again after a part was saved creates no code twice', () => {
    const rows = Array.from({ length: 450 }, (_, row) => ({ row, code: null, email: null }));
    const generatedCodes = new Map<number, string>();
    const first = runImport(rows, [], generatedCodes).getPuts().map(p => p.put);
    expect(new Set(first.map(c => c.code)).size).toBe(450);

    const saved = first.slice(0, 200);
    const second = runImport(rows, saved, generatedCodes);
    expect(second.getPatches().map(p => p.id)).toEqual(saved.map(c => c.id));
    expect(second.getPuts().map(p => p.put.code)).toEqual(first.slice(200).map(c => c.code));
});

test('updates existing codes by code, and otherwise by email address', () => {
    const byCode = PrivateDiscountCode.create({ code: 'NOOR' });
    const byEmail = PrivateDiscountCode.create({ code: 'OLD', email: 'lena@test.be' });
    const patch = runImport([
        { row: 1, code: 'NOOR', email: null, maximumUsage: 1 },
        { row: 2, code: null, email: 'lena@test.be' },
        { row: 3, code: 'NEW', email: null },
    ], [byCode, byEmail]);
    expect(patch.getPatches().map(p => [p.id, p.code, p.maximumUsage])).toEqual([[byCode.id, 'NOOR', 1], [byEmail.id, 'OLD', undefined]]);
    expect(patch.getPuts().map(p => p.put.code)).toEqual(['NEW']);
});

describe('the columns can change before trying again', () => {
    test('a made up code never replaces an existing code', () => {
        const generatedCodes = new Map<number, string>();
        // The column of the email addresses was not chosen the first time, and nothing was saved
        runImport([{ row: 1, code: null, email: null }], [], generatedCodes);
        const existing = PrivateDiscountCode.create({ code: 'OLD', email: 'lena@test.be' });
        const patch = runImport([{ row: 1, code: null, email: 'lena@test.be' }], [existing], generatedCodes);
        expect(patch.getPuts()).toEqual([]);
        expect(patch.getPatches().map(p => [p.id, p.code])).toEqual([[existing.id, 'OLD']]);
    });

    test('a saved row gets the code of the file instead of a second code', () => {
        const generatedCodes = new Map<number, string>();
        const saved = runImport([{ row: 1, code: null, email: null }], [], generatedCodes).getPuts().map(p => p.put);
        const patch = runImport([{ row: 1, code: '1A', email: null }], saved, generatedCodes);
        expect(patch.getPuts()).toEqual([]);
        expect(patch.getPatches().map(p => [p.id, p.code])).toEqual([[saved[0].id, '1A']]);
    });

    test('a code of the file is not used when its column is no longer chosen', () => {
        const generatedCodes = new Map<number, string>();
        runImport([{ row: 1, code: '1A', email: null }], [], generatedCodes);
        const [created] = runImport([{ row: 1, code: null, email: null }], [], generatedCodes).getPuts();
        expect(created.put.code).not.toBe('1A');
    });
});
