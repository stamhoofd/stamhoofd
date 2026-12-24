import type { Settlement } from '@stamhoofd/structures/settlements/Settlement.js';

/**
 * A payout is known by its reference on the bank statement. Not every provider gives one.
 */
export function getSettlementTitle(settlement: Settlement): string {
    return settlement.reference || $t('Uitbetaling');
}
