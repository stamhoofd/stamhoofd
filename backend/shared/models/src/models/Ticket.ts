import type { ManyToOneRelation } from '@stamhoofd/node-database';
import { column } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';
import { CartReservedSeat } from '@stamhoofd/structures';
import basex from 'base-x';
import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import type { Order } from './Order.js';
import type { Organization } from './Organization.js';
import type { Webshop } from './Webshop.js';

// Note: 0 and O is removed to prevent typing it in wrong
const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const bs58 = basex(ALPHABET);

async function randomBytes(size: number): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        crypto.randomBytes(size, (err: Error | null, buf: Buffer) => {
            if (err) {
                reject(err);
                return;
            }
            resolve(buf);
        });
    });
}

/**
 * Use this method when you don't need access to the items of an order.
 * This avoids the select in the database, saving some bytes in network communication
 * (especially needed when clients requests all the changed tickets)
 */
export class Ticket extends QueryableModel {
    static table = 'webshop_tickets';

    // Columns
    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    /**
     * Unique per webshop. Used for lookups
     */
    @column({ type: 'string' })
    secret!: string;

    @column({ type: 'string' })
    organizationId: string;

    @column({ type: 'string' })
    webshopId: string;

    /**
     * Important note: access to a ticket doesn't guarantee access to an order
     * because one person could buy 10 tickets and share them with friends.
     * The order details should remain private to a ticket holder except for the item details
     * + also the orderID should remain private for the holder (since this provides access via URL, need to add a secret here)
     */
    @column({ type: 'string' })
    orderId: string;

    /**
     * null = whole order
     */
    @column({ type: 'string', nullable: true })
    itemId: string | null = null;

    /**
     * If multiple items are made for the same product, this contains the index
     */
    @column({ type: 'number' })
    index = 0;

    /**
     * total items with index
     */
    @column({ type: 'number' })
    total = 0;

    /**
     * If multiple items are made for the same product, this contains the index
     */
    @column({ type: 'json', nullable: true, decoder: CartReservedSeat })
    seat: CartReservedSeat | null = null;

    /**
     * In case the seat is changed, this contains the first assigned seat
     */
    @column({ type: 'json', nullable: true, decoder: CartReservedSeat })
    originalSeat: CartReservedSeat | null = null;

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
        beforeSave(old?: Date) {
            const date = new Date();
            date.setMilliseconds(0);
            // Ticket scanners keep the version with the latest updatedAt, so don't go back when the clock of this server
            // is behind the clock of the server that saved the loaded version
            if (old && old > date) {
                return old;
            }
            return date;
        },
        skipUpdate: true,
    })
    updatedAt: Date;

    @column({ type: 'datetime', nullable: true })
    deletedAt: Date | null = null;

    @column({ type: 'datetime', nullable: true })
    scannedAt: Date | null = null;

    @column({ type: 'string', nullable: true })
    scannedBy: string | null = null;

    static webshop: ManyToOneRelation<'webshop', Webshop>;
    static order: ManyToOneRelation<'order', Order>;
    static organization: ManyToOneRelation<'organization', Organization>;

    getUrl(this: Ticket & { webshop: Webshop & { organization: Organization } }) {
        return 'https://' + this.webshop.getHost() + '/ticket/' + this.secret;
    }

    get isDeleted() {
        return this.deletedAt !== null;
    }

    async softDelete() {
        if (this.isDeleted) {
            return;
        }
        this.deletedAt = new Date();
        await this.save();
    }

    async save() {
        if (!this.secret) {
            this.secret = bs58.encode(await randomBytes(10));
        }
        return super.save();
    }
}
