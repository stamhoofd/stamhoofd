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
 * What an import did before a part of it failed, by row. Needed to try again: then the rows that are already saved are found
 * instead of created twice, also when other columns are chosen.
 */
export class ImportProgress {
    /** The codes that were made up for rows without a code. A failed request can still have saved them. */
    generatedCodes = new Map<number, string>();
    /** The codes that this import created */
    createdCodes = new Map<number, string>();

    get codes() {
        return [...this.generatedCodes.values(), ...this.createdCodes.values()];
    }

    clear() {
        this.generatedCodes.clear();
        this.createdCodes.clear();
    }
}

/**
 * Updates the codes that already exist, and creates the others.
 *
 * @param existingByCode the codes in the webshop, by their lowercase code: also search for those of the progress
 * @param existingByEmail the codes in the webshop, by their lowercase email address
 * @returns createdRows the rows of the codes that this import creates, or created before: add them to the progress once saved
 */
export function createImportPatch({ rows, existingByCode, existingByEmail, progress }: {
    rows: ParsedDiscountCodeRow[];
    existingByCode: Map<string, PrivateDiscountCode>;
    existingByEmail: Map<string, PrivateDiscountCode>;
    progress: ImportProgress;
}): { patch: PatchableArrayAutoEncoder<PrivateDiscountCode>; createdRows: Map<string, number> } {
    const usedCodes = new Set([...rows.flatMap(row => row.code ? [row.code] : []), ...progress.codes]);
    const createdRows = new Map<string, number>();
    const findByCode = (code: string | null | undefined) => code ? existingByCode.get(code.toLowerCase()) : undefined;
    // Not with addPatch: that searches all earlier changes, which takes minutes for 100 000 rows
    const changes: PatchableArrayAutoEncoder<PrivateDiscountCode>['changes'] = [];

    for (const row of rows) {
        const generatedCode = progress.generatedCodes.get(row.row);
        const created = findByCode(progress.createdCodes.get(row.row)) ?? findByCode(generatedCode);
        // Matching on code first keeps a re-import of a partially imported file idempotent
        const existing = findByCode(row.code) ?? (row.email ? existingByEmail.get(row.email) : undefined) ?? created;

        if (existing) {
            if (existing === created) {
                createdRows.set(row.code ?? existing.code, row.row);
            }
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
            progress.generatedCodes.set(row.row, code);
        }
        createdRows.set(code, row.row);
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

    return { patch: new PatchableArray(changes), createdRows };
}

function generateUniqueDiscountCode(usedCodes: Set<string>) {
    let code = generateDiscountCode();
    while (usedCodes.has(code)) {
        code = generateDiscountCode();
    }
    usedCodes.add(code);
    return code;
}
