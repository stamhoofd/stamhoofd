import { EnumDecoder } from '@stamhoofd/common-encoding';
import { column, Database } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';
import { CreditMutationType } from '@stamhoofd/structures/billing/CreditBalance.js';
import { v4 as uuidv4 } from 'uuid';

/**
 * A change of the balance of a CreditAccount. Never edited or deleted once it is valid: a correction is a new mutation.
 */
export class CreditMutation extends QueryableModel {
    static table = 'credit_mutations';

    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    @column({ type: 'string' })
    accountId: string;

    @column({ type: 'string', decoder: new EnumDecoder(CreditMutationType) })
    type: CreditMutationType;

    @column({ type: 'integer' })
    amount: number;

    @column({ type: 'string' })
    description = '';

    /**
     * The balance item these credits were bought with. Used credits also refer to it, so their VAT and invoice are known.
     */
    @column({ type: 'string', nullable: true })
    balanceItemId: string | null = null;

    /**
     * The payment (with method Credits) that used these credits
     */
    @column({ type: 'string', nullable: true })
    paymentId: string | null = null;

    /**
     * Only set when the credits pay a part of an amount: the payment of the rest, on which these credits depend.
     *
     * E.g. € 150 is paid with € 100 of credits and € 50 via Bancontact. That gives two payments: `paymentId` is the
     * payment of € 100 (with method Credits), `dependingOnPaymentId` is the payment of € 50.
     *
     * - The credits stay reserved until that payment succeeds, and are returned when it fails. Unless another payment of
     *   the same pro forma invoice replaces it, e.g. an online payment instead of the transfer.
     * - Reserved credits without this payment are returned too: the checkout was interrupted before it was created.
     * - The invoices cron places both payments on the same invoice, unless that payment already has its own invoice via
     *   a pro forma invoice.
     */
    @column({ type: 'string', nullable: true })
    dependingOnPaymentId: string | null = null;

    /**
     * Null for bought credits that are not paid yet. Those are not part of the balance.
     */
    @column({ type: 'datetime', nullable: true })
    validAt: Date | null = null;

    @column({
        type: 'datetime',
        beforeSave(old?: any) {
            if (old !== undefined) {
                return old;
            }
            const date = new Date();
            date.setMilliseconds(0);
            return date;
        },
    })
    createdAt: Date;

    /**
     * What is left of every purchase, the oldest first. Negative when the purchase was refunded after using the credits.
     */
    static async getRemaining(accountIds: string[]) {
        if (accountIds.length === 0) {
            return [];
        }
        const [rows] = await Database.select(
            `SELECT accountId, balanceItemId, SUM(amount) AS remaining, MIN(validAt) AS firstValidAt
            FROM credit_mutations
            WHERE accountId IN (?) AND validAt IS NOT NULL
            GROUP BY accountId, balanceItemId
            ORDER BY firstValidAt, balanceItemId`,
            [accountIds],
        );
        return rows.map((row) => {
            const { accountId, balanceItemId } = row['credit_mutations'] as {
                accountId: string;
                balanceItemId: string | null;
            };
            return { accountId, balanceItemId, remaining: Number(row['']['remaining']) };
        });
    }
}
