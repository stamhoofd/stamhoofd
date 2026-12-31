import { PrivateDiscountCode } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import type { ParsedDiscountCodeRow } from './createImportPatch';
import { createImportPatch } from './createImportPatch';

function runImport(rows: ParsedDiscountCodeRow[], saved: PrivateDiscountCode[] = [], generatedCodes = new Map<number, string>()) {
    return createImportPatch({
        // Like the view does when it tries again
        rows: rows.map(row => ({ ...row, code: row.code ?? generatedCodes.get(row.row) ?? null })),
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

test('only remembers the codes that were made up, because the column of the codes can change before trying again', () => {
    const generatedCodes = new Map<number, string>();
    runImport([{ row: 1, code: '1A', email: null }, { row: 2, code: null, email: null }], [], generatedCodes);
    expect([...generatedCodes.keys()]).toEqual([2]);
});
