import { column } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';

/** One thing in a sale that can run out: a product, a price, an option, seats or a time slot. */
export class Stock extends QueryableModel {
    static table = 'reservation_stocks';

    @column({ primary: true, type: 'integer' })
    id: number;

    @column({ type: 'string' })
    saleId: string;

    /** Unique within the sale, e.g. `product:<id>` */
    @column({ type: 'string' })
    key: string;

    /** NULL when the administrator removed the limit */
    @column({ type: 'integer', nullable: true })
    capacity: number | null;

    /** Most units in the cart of one visitor */
    @column({ type: 'integer', nullable: true })
    maximumPerVisitor: number | null;

    /** Every unit is one specific seat */
    @column({ type: 'boolean' })
    hasSeats: boolean;
}
