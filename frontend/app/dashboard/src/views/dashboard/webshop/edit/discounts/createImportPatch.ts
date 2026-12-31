import type { PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import type { SeatCategoryReference } from '@stamhoofd/structures';
import { PrivateDiscountCode } from '@stamhoofd/structures';
import { generateDiscountCode } from './discountCodeGenerator';

export type ParsedDiscountCodeRow = {
    row: number;
    code: string | null;
    email: string | null;
    description?: string;
    maximumUsage?: number | null;
    unlockedProductIds?: string[];
    unlockedSeatCategories?: SeatCategoryReference[];
};

/**
 * Updates the codes that already exist, and creates the others.
 *
 * @param existing the codes in the webshop, by their lowercase code and email address
 * @param generatedCodes the codes that were made up for the rows without a code, by row. New ones are added. Pass them again
 * when trying again after a part was saved, also in `existingByCode`: then those rows are found instead of created twice.
 */
export function createImportPatch({ rows, existingByCode, existingByEmail, generatedCodes }: {
    rows: ParsedDiscountCodeRow[];
    existingByCode: Map<string, PrivateDiscountCode>;
    existingByEmail: Map<string, PrivateDiscountCode>;
    generatedCodes: Map<number, string>;
}): PatchableArrayAutoEncoder<PrivateDiscountCode> {
    const usedCodes = new Set([...rows.flatMap(row => row.code ? [row.code] : []), ...generatedCodes.values()]);
    // Not with addPatch: that searches all earlier changes, which takes minutes for 100 000 rows
    const changes: PatchableArrayAutoEncoder<PrivateDiscountCode>['changes'] = [];

    for (const row of rows) {
        const generatedCode = generatedCodes.get(row.row);
        // Matching on code first keeps a re-import of a partially imported file idempotent
        const existing = (row.code ? existingByCode.get(row.code.toLowerCase()) : undefined)
            ?? (row.email ? existingByEmail.get(row.email) : undefined)
            ?? (generatedCode ? existingByCode.get(generatedCode.toLowerCase()) : undefined);

        if (existing) {
            changes.push({
                patch: PrivateDiscountCode.patch({
                    id: existing.id,
                    code: row.code ?? existing.code,
                    email: row.email ?? existing.email,
                    description: row.description,
                    maximumUsage: row.maximumUsage,
                    unlockedProductIds: row.unlockedProductIds as any,
                    unlockedSeatCategories: row.unlockedSeatCategories,
                }),
            });
            continue;
        }

        let code = row.code ?? generatedCode;
        if (!code) {
            code = generateUniqueDiscountCode(usedCodes);
            generatedCodes.set(row.row, code);
        }
        changes.push({
            put: PrivateDiscountCode.create({
                code,
                email: row.email,
                description: row.description ?? '',
                maximumUsage: row.maximumUsage ?? null,
                unlockedProductIds: row.unlockedProductIds ?? [],
                unlockedSeatCategories: row.unlockedSeatCategories ?? [],
            }),
        });
    }

    return new PatchableArray(changes);
}

function generateUniqueDiscountCode(usedCodes: Set<string>) {
    let code = generateDiscountCode();
    while (usedCodes.has(code)) {
        code = generateDiscountCode();
    }
    usedCodes.add(code);
    return code;
}
