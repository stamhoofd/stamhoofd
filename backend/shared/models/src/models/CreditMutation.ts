import { EnumDecoder } from '@stamhoofd/common-encoding';
import { column } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';
import { CreditMutationType } from '@stamhoofd/structures/billing/CreditBalance.js';
import { v4 as uuidv4 } from 'uuid';

/**
 * A change of the balance of a CreditAccount. Never edited or deleted: a correction is a new mutation.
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
     * The balance item these credits were bought with
     */
    @column({ type: 'string', nullable: true })
    balanceItemId: string | null = null;

    /**
     * The payment (with method Credits) that used these credits
     */
    @column({ type: 'string', nullable: true })
    paymentId: string | null = null;

    /**
     * The payment of the other part, when these credits only pay a part. The credits are returned when it fails.
     */
    @column({ type: 'string', nullable: true })
    otherPaymentId: string | null = null;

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
}
