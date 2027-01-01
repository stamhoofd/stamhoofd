import {
    ArrayDecoder,
    AutoEncoder,
    DateDecoder,
    field,
    IntegerDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import { Sorter } from '@stamhoofd/utility';
import { v4 as uuidv4 } from 'uuid';

import { CartReservedSeat } from '../SeatingPlan.js';
import { CartItem } from './CartItem.js';
import type { Order } from './Order.js';
import type { Webshop, WebshopPreview } from './Webshop.js';

export class Ticket extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    @field({ decoder: DateDecoder, nullable: true })
    scannedAt: Date | null = null;

    @field({ decoder: DateDecoder })
    createdAt: Date = new Date();

    @field({ decoder: DateDecoder })
    updatedAt: Date = new Date();

    /**
     * Unique secret (per webshop) that is printed on the ticket and is required for lookups
     * + inside QR-code
     */
    @field({ decoder: StringDecoder })
    secret: string;

    @field({ decoder: IntegerDecoder })
    index: number;

    @field({ decoder: IntegerDecoder })
    total: number;

    @field({ decoder: CartReservedSeat, nullable: true, version: 216 })
    seat: CartReservedSeat | null = null;

    @field({ decoder: CartReservedSeat, nullable: true, version: 216 })
    originalSeat: CartReservedSeat | null = null;
}

/**
 * Ticket extended with the order data. This is
 * required because the user doesn't have access
 * to the order. So we need to add the relevant data
 * */
export class TicketPublic extends Ticket {
    @field({ decoder: new ArrayDecoder(CartItem) })
    items: CartItem[] = [];

    get isSingle() {
        return this.items.length === 1 && this.items[0].product.isTicket;
    }

    /**
     * @returns null when the price depends on the UiTPAS number, but it isn't known which number belongs to this ticket
     */
    getPrice(order: Order): number;
    getPrice(order?: Order | null): number | null;
    getPrice(order?: Order | null): number | null {
        if (!this.isSingle) {
            if (order) {
                return order.data.totalPrice;
            }
            return Math.max(
                0,
                this.items.reduce((c, item) => c + (item.price ?? 0), 0),
            );
        }

        const item = this.items[0];
        if (item.uitpasNumbers.length > 0 && item.calculatedPrices.length > 0) {
            // The social tariff can differ for every number, and can include the seat
            const seat = this.seat;
            const seatIndex = seat ? item.seats.findIndex((s) => s.equals(seat)) : -1;
            if (seatIndex === -1 && !order) {
                const [{ price }] = item.calculatedPrices;
                return item.calculatedPrices.every((p) => p.price === price) ? price : null;
            }
            const index = seatIndex !== -1 ? seatIndex : this.getIndexInItem(item, order);
            return (item.calculatedPrices[index] ?? item.calculatedPrices[0]).price;
        }
        return (item.unitPrice ?? 0) + (this.seat?.price ?? 0);
    }

    /**
     * The index of a ticket counts on over all items with the same product
     */
    private getIndexInItem(item: CartItem, order?: Order | null) {
        let index = this.index - 1;
        for (const other of order?.data.cart.items ?? []) {
            if (other.id === item.id) {
                break;
            }
            if (other.product.id === item.product.id) {
                index -= other.amount;
            }
        }
        return index;
    }

    getTitle() {
        if (!this.isSingle) {
            return $t('%2K');
        }
        return this.items[0].product.name.toString();
    }

    getChangedSeatString(webshop: Webshop | WebshopPreview, isCustomer: boolean) {
        if (!this.isSingle) {
            return null;
        }
        const item = this.items[0];
        if (!item || !item.product.seatingPlanId) {
            return null;
        }
        if (!this.originalSeat) {
            return null;
        }
        if (!this.seat) {
            return null;
        }
        if (this.seat.equals(this.originalSeat)) {
            return null;
        }

        const to = this.seat.getNameString(webshop, item.product);
        const from = this.originalSeat.getNameString(webshop, item.product);

        if (isCustomer) {
            return $t('%tE', { from, to });
        }
        return $t('%tF', { from, to });
    }

    getIndexDescriptionString(webshop: Webshop | WebshopPreview) {
        if (!this.isSingle) {
            return '';
        }
        const description = this.getIndexDescription(webshop);
        return description.map((d) => d.title + ': ' + d.value).join('\n');
    }

    getIndexDescription(webshop: Webshop | WebshopPreview): { title: string; value: string }[] {
        if (!this.isSingle) {
            return [];
        }
        const item = this.items[0];
        if (!item || !item.product.seatingPlanId) {
            return [];
        }

        const seat = this.seat;
        if (seat) {
            const r = seat.getName(webshop, item.product);
            if (r.length > 0) {
                return r;
            }
        }
        return [
            {
                title: $t('%sA'),
                value: $t('%tG'),
            },
        ];
    }

    getSeatingPlanId() {
        if (!this.isSingle) {
            return null;
        }
        return this.items[0].product.seatingPlanId;
    }

    getIndexText(): string | null {
        if (this.items.length !== 1) {
            if (this.total > 1) {
                return this.index + ' / ' + this.total;
            }
            return null;
        }

        const item = this.items[0];
        const nameField = item.fieldAnswers.findIndex((a) =>
            a.field.name.values.some((name) => name.toLowerCase().includes('naam')),
        );
        if (nameField !== -1) {
            return item.fieldAnswers[nameField].answer;
        }

        if (this.total > 1) {
            return this.index + ' / ' + this.total;
        }
        return null;
    }

    static sort(a: TicketPublic, b: TicketPublic) {
        return Sorter.stack(
            Sorter.byNumberValue(a.items.length, b.items.length),
            Sorter.byStringValue(
                a.items[0]?.product?.name.toString() ?? '',
                b.items[0]?.product?.name.toString() ?? '',
            ),
            Sorter.byStringValue(a.items[0]?.id ?? '', b.items[0]?.id ?? ''), // group same options and items
            -1 * Sorter.byNumberValue(a.index, b.index),
        );
    }

    get isValid() {
        return this.items.length > 0;
    }
}

/**
 * Structure if you do have access to the order (needs proof first: be an admin or pass the order id along the request)
 */
export class TicketOrder extends Ticket {
    /**
     * The orderId is private for every ticket because it provides access to the order
     */
    @field({ decoder: StringDecoder })
    orderId: string;

    /**
     * itemId is private because access to the order is needed to be able to look it up.
     */
    @field({ decoder: StringDecoder, nullable: true })
    itemId: string | null = null;

    getPublic(order: Order): TicketPublic {
        if (this.itemId) {
            const item = order.data.cart.items.find((i) => i.id === this.itemId);
            return TicketPublic.create({
                ...this,
                items: item ? [item] : [],
            });
        } else {
            return TicketPublic.create({
                ...this,
                items: order.data.cart.items,
            });
        }
    }
}

export class TicketPublicPrivate extends TicketPublic {
    /**
     * Private information
     */
    @field({ decoder: StringDecoder, nullable: true })
    scannedBy: string | null = null;

    @field({ decoder: DateDecoder, nullable: true, version: 229 })
    deletedAt: Date | null = null;

    getPublic(): TicketPublicPrivate {
        return this;
    }
}

/**
 * Structure if you do have access to the order (needs proof first: be an admin or pass the order id along the request)
 */
export class TicketPrivate extends TicketOrder {
    /**
     * Private information
     */
    @field({ decoder: StringDecoder, nullable: true })
    scannedBy: string | null = null;

    @field({ decoder: DateDecoder, nullable: true, version: 229 })
    deletedAt: Date | null = null;

    getPublic(order: Order): TicketPublicPrivate {
        return TicketPublicPrivate.create({
            ...super.getPublic(order),
            scannedBy: this.scannedBy,
            deletedAt: this.deletedAt,
        });
    }
}
