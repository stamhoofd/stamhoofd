import { column } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';

/** The cart of one visitor. Locked during every change, so requests of one visitor wait for each other. */
export class Cart extends QueryableModel {
    static table = 'reservation_carts';

    @column({ primary: true, type: 'string' })
    sessionId: string;

    /** Counted by the browser, so an older cart never replaces a newer one */
    @column({ type: 'integer' })
    version: number;

    @column({ type: 'datetime' })
    changedAt: Date;
}
