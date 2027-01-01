import {
    ArrayDecoder,
    AutoEncoder,
    BooleanDecoder,
    DateDecoder,
    EnumDecoder,
    field,
    IntegerDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';

/**
 * What the reservations service, the API and the webshop send to each other. Never contains names,
 * email addresses or other personal data.
 */

export enum ReservationSaleStatus {
    Active = 'active',
    /** No new reservations. Orders that are being paid are finished. */
    Paused = 'paused',
}

export class ReservationSeat extends AutoEncoder {
    @field({ decoder: StringDecoder })
    key: string;

    /** Only administrators can choose this seat */
    @field({ decoder: BooleanDecoder })
    adminOnly = false;
}

/** One thing in a webshop that can run out. */
export class ReservationStock extends AutoEncoder {
    /** Unique within the webshop, e.g. `product:<id>` */
    @field({ decoder: StringDecoder })
    key: string;

    @field({ decoder: IntegerDecoder })
    capacity = 0;

    /** Most units in the cart of one visitor */
    @field({ decoder: IntegerDecoder, nullable: true })
    maximumPerVisitor: number | null = null;

    /** Every unit is one of these seats. The capacity is the number of seats then. */
    @field({ decoder: new ArrayDecoder(ReservationSeat), nullable: true })
    seats: ReservationSeat[] | null = null;
}

/** Everything that can run out in one webshop. Sent by the API every time the webshop is saved. */
export class ReservationSale extends AutoEncoder {
    /** Id of the webshop */
    @field({ decoder: StringDecoder })
    id: string;

    /** Time just before the API read the webshop. The service ignores a message that is older than the last one. */
    @field({ decoder: IntegerDecoder })
    version: number;

    @field({ decoder: new EnumDecoder(ReservationSaleStatus) })
    status = ReservationSaleStatus.Active;

    @field({ decoder: new ArrayDecoder(ReservationStock) })
    stocks: ReservationStock[] = [];
}

export class ReservationItem extends AutoEncoder {
    /** Key of the stock */
    @field({ decoder: StringDecoder })
    stock: string;

    @field({ decoder: IntegerDecoder })
    quantity = 1;

    /** Keys of the seats, as many as the quantity */
    @field({ decoder: new ArrayDecoder(StringDecoder), nullable: true })
    seats: string[] | null = null;
}

/** One line of the cart of a visitor. */
export class ReservationRequest extends AutoEncoder {
    /** Chosen by the browser, so a request that is sent twice reserves nothing twice */
    @field({ decoder: StringDecoder })
    id: string;

    @field({ decoder: new ArrayDecoder(ReservationItem) })
    items: ReservationItem[] = [];

    /** Reserve as many complete pieces as possible instead of all or nothing */
    @field({ decoder: BooleanDecoder })
    partial = false;
}

export class Reservation extends AutoEncoder {
    @field({ decoder: StringDecoder })
    id: string;

    @field({ decoder: new ArrayDecoder(ReservationItem) })
    items: ReservationItem[] = [];

    /** Signed by the service. The API refuses an order without a valid proof before it does any work. */
    @field({ decoder: StringDecoder })
    proof: string;
}

/** The whole cart of a visitor, also what is reserved already. What is missing here is let go. */
export class ReservationCartRequest extends AutoEncoder {
    /** Higher for every request of this visitor, also from another tab: the service ignores an older cart */
    @field({ decoder: IntegerDecoder })
    version: number;

    @field({ decoder: new ArrayDecoder(ReservationRequest) })
    reservations: ReservationRequest[] = [];
}

export enum ReservationProblemReason {
    /** Not enough is free at this moment */
    NotAvailable = 'not_available',
    /** More than one visitor can have at the same time */
    MaximumReached = 'maximum_reached',
    /** The webshop changed after the visitor opened it */
    UnknownStock = 'unknown_stock',
    /** The reservation is part of an order already. It returns to the cart if the payment fails. */
    Ordered = 'ordered',
    /** The time is over. The id can not be used again. */
    Expired = 'expired',
}

/** Why something in the cart is not (completely) reserved. */
export class ReservationProblem extends AutoEncoder {
    /** Id of the reservation */
    @field({ decoder: StringDecoder })
    id: string;

    @field({ decoder: new EnumDecoder(ReservationProblemReason) })
    reason: ReservationProblemReason;

    /** Keys of the stocks that caused it */
    @field({ decoder: new ArrayDecoder(StringDecoder) })
    stocks: string[] = [];
}

/** Everything a visitor currently holds. */
export class ReservationCart extends AutoEncoder {
    /** Time that is left when the service answered, in milliseconds. Not a date: the clock of a visitor can be wrong. */
    @field({ decoder: IntegerDecoder, nullable: true })
    expiresIn: number | null = null;

    @field({ decoder: new ArrayDecoder(Reservation) })
    reservations: Reservation[] = [];

    /** Only in the answer to a cart that the visitor sent */
    @field({ decoder: new ArrayDecoder(ReservationProblem) })
    problems: ReservationProblem[] = [];
}

export class ReservationSession extends AutoEncoder {
    @field({ decoder: StringDecoder })
    token: string;
}

export class StockAvailability extends AutoEncoder {
    /** Key of the stock */
    @field({ decoder: StringDecoder })
    key: string;

    @field({ decoder: IntegerDecoder })
    free = 0;

    /** Units that are in a cart or in a payment, so they can become free again */
    @field({ decoder: IntegerDecoder })
    held = 0;

    /** Keys of the seats that can not be chosen now */
    @field({ decoder: new ArrayDecoder(StringDecoder), nullable: true })
    takenSeats: string[] | null = null;
}

/** What is free in a webshop at this moment. The same for every visitor. */
export class SaleAvailability extends AutoEncoder {
    @field({ decoder: new EnumDecoder(ReservationSaleStatus) })
    status = ReservationSaleStatus.Active;

    @field({ decoder: new ArrayDecoder(StockAvailability) })
    stocks: StockAvailability[] = [];
}

/** One line of an order. */
export class OrderReservationLine extends AutoEncoder {
    /** Id of the line in the order */
    @field({ decoder: StringDecoder })
    id: string;

    @field({ decoder: new ArrayDecoder(ReservationItem) })
    items: ReservationItem[] = [];

    /** Only needed to start the payment */
    @field({ decoder: StringDecoder, nullable: true })
    reservationId: string | null = null;
}

export enum OrderReservationState {
    /** Waits for an online payment */
    Payment = 'payment',
    /** The order is valid */
    Final = 'final',
    /** The payment failed: the visitor keeps the reservation for a few minutes to try again */
    Failed = 'failed',
    /** The order no longer takes stock */
    Canceled = 'canceled',
}

export class OrderReservations extends AutoEncoder {
    /** Time just before the API read the order. The service ignores a message that is older than the last one. */
    @field({ decoder: IntegerDecoder })
    version: number;

    @field({ decoder: new EnumDecoder(OrderReservationState) })
    state = OrderReservationState.Final;

    @field({ decoder: new ArrayDecoder(OrderReservationLine) })
    lines: OrderReservationLine[] = [];
}

/** How many units of a stock are part of an order, to compare with the orders in the API. */
export class StockUsage extends AutoEncoder {
    @field({ decoder: StringDecoder })
    key: string;

    @field({ decoder: IntegerDecoder })
    payment = 0;

    @field({ decoder: IntegerDecoder })
    final = 0;
}

/** An order that has been waiting for its payment for a while, so the API can check whether it exists. */
export class PendingOrderReservation extends AutoEncoder {
    /** Id of the webshop */
    @field({ decoder: StringDecoder })
    saleId: string;

    @field({ decoder: StringDecoder })
    orderId: string;

    @field({ decoder: DateDecoder })
    since: Date;
}
