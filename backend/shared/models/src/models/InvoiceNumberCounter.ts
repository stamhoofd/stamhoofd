import { column } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';
import { v4 as uuidv4 } from 'uuid';

/**
 * The last number of a series of invoices (or receipts) of an organization that was deleted by data retention.
 * InvoiceCounter continues from the latest of this and the remaining invoices, so a number is never used twice
 * when every invoice of the series is deleted.
 */
export class InvoiceNumberCounter extends QueryableModel {
    static table = 'invoice_number_counters';

    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    @column({ type: 'string' })
    organizationId: string;

    @column({ type: 'boolean' })
    isReceipt = false;

    @column({ type: 'string' })
    number: string;

    @column({ type: 'datetime' })
    invoicedAt: Date;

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

    @column({
        type: 'datetime',
        beforeSave() {
            const date = new Date();
            date.setMilliseconds(0);
            return date;
        },
        skipUpdate: true,
    })
    updatedAt: Date;
}
