import { column } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';
import { File, InvoiceStruct } from '@stamhoofd/structures';
import { v4 as uuidv4 } from 'uuid';

/**
 * See ProFormaInvoice in the structures. Kept apart from the invoices, because it has its own numbering and
 * never appears in the bookkeeping.
 */
export class ProFormaInvoice extends QueryableModel {
    static table = 'pro_forma_invoices';

    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    @column({ type: 'string' })
    number: string;

    /**
     * Seller
     */
    @column({ type: 'string' })
    organizationId: string;

    @column({ type: 'string' })
    payingOrganizationId: string;

    @column({ type: 'string', nullable: true })
    userId: string | null = null;

    /**
     * What will be invoiced, without the payment. The balance item of bought credits doesn't exist yet if there is no
     * payment: it is created with the id in this invoice.
     */
    @column({ type: 'json', decoder: InvoiceStruct })
    invoice: InvoiceStruct;

    @column({ type: 'integer' })
    credits = 0;

    @column({ type: 'string', nullable: true })
    purchaseOrderNumber: string | null = null;

    /**
     * The transfer to pay the pro forma invoice or its invoice. Not set until the buyer chooses to pay or to get the
     * invoice, because a pending payment postpones charging outstanding amounts.
     */
    @column({ type: 'string', nullable: true })
    paymentId: string | null = null;

    /**
     * The last online payment. It replaces the transfer until it fails.
     */
    @column({ type: 'string', nullable: true })
    onlinePaymentId: string | null = null;

    /**
     * Set while the transfer failed because of the online payment. Without it, a failed transfer was canceled.
     */
    @column({ type: 'datetime', nullable: true })
    transferSuspendedAt: Date | null = null;

    @column({ type: 'string', nullable: true })
    invoiceId: string | null = null;

    @column({ type: 'json', decoder: File, nullable: true })
    pdf: File | null = null;

    @column({ type: 'datetime', nullable: true })
    convertedAt: Date | null = null;

    @column({ type: 'datetime', nullable: true })
    canceledAt: Date | null = null;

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
