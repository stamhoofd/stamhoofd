import { ArrayDecoder } from '@stamhoofd/common-encoding';
import { column } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';
import { ReservationItem } from '@stamhoofd/structures/reservations/Reservation.js';

/**
 * cart: held for a visitor until it expires.
 * payment: part of an order that is not paid yet, never expires on its own.
 * final: part of a valid order.
 * releasing: let go, its units become free in the next round of the release job.
 * released: holds nothing any more.
 */
export type ReservationStatus = 'cart' | 'payment' | 'final' | 'releasing' | 'released';

/**
 * Holds units for a visitor or an order.
 *
 * Times are only written in queries, with the clock of MySQL (`now`): saving a date of a model drops
 * its milliseconds.
 */
export class Reservation extends QueryableModel {
    static table = 'reservations';

    /** Chosen by the browser, so a repeated request reserves nothing twice */
    @column({ primary: true, type: 'string' })
    id: string;

    @column({ type: 'string' })
    saleId: string;

    /** NULL for orders entered by an administrator or imported */
    @column({ type: 'string', nullable: true })
    sessionId: string | null;

    @column({ type: 'string' })
    status: ReservationStatus;

    /** Kept after the release, so a late payment can still be processed */
    @column({ type: 'json', decoder: new ArrayDecoder(ReservationItem) })
    items: ReservationItem[];

    @column({ type: 'string', nullable: true })
    orderId: string | null;

    /** Line of the order */
    @column({ type: 'string', nullable: true })
    lineId: string | null;

    /** Only for carts */
    @column({ type: 'datetime', nullable: true })
    expiresAt: Date | null;

    /** Start of the cart, limits the total time */
    @column({ type: 'datetime' })
    heldSince: Date;

    @column({ type: 'datetime' })
    statusSince: Date;

    setItems(items: { stock: string; quantity: number; seats?: string[] | null }[]) {
        this.items = items.map((item) => ReservationItem.create(item));
    }
}
