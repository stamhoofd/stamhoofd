import { column } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';
import type { ReservationSaleStatus } from '@stamhoofd/structures/reservations/Reservation.js';

/** Everything that can run out in one webshop. Has the id of the webshop. */
export class Sale extends QueryableModel {
    static table = 'reservation_sales';

    @column({ primary: true, type: 'string' })
    id: string;

    /** A paused sale gives no new reservations */
    @column({ type: 'string' })
    status: ReservationSaleStatus;

    /** Time at which the API read the webshop, so an older message never replaces a newer one */
    @column({ type: 'integer' })
    version: number;

    @column({ type: 'datetime' })
    createdAt: Date;
}
