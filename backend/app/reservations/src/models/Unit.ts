import { column } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';

/** One piece of a stock. Belongs to at most one reservation, so nothing can be sold twice. */
export class Unit extends QueryableModel {
    static table = 'reservation_units';

    @column({ primary: true, type: 'integer' })
    id: number;

    @column({ type: 'integer' })
    stockId: number;

    @column({ type: 'string', nullable: true })
    seatKey: string | null;

    /** Seat that only administrators can choose */
    @column({ type: 'boolean' })
    adminOnly: boolean;

    /** Seat that is gone from the seating plan: deleted once it is free */
    @column({ type: 'boolean' })
    removed: boolean;

    /** NULL when the unit is free */
    @column({ type: 'string', nullable: true })
    reservationId: string | null;
}
