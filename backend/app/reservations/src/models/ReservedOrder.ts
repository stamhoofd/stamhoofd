import { column } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';

/** Remembers the last message about an order. Has the id of the order in the API. */
export class ReservedOrder extends QueryableModel {
    static table = 'reservation_orders';

    @column({ primary: true, type: 'string' })
    id: string;

    @column({ type: 'string' })
    saleId: string;

    /** Time at which the API read the order, so an older message never replaces a newer one */
    @column({ type: 'integer' })
    version: number;
}
