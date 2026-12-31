import { column, Database } from '@stamhoofd/node-database';
import { ArrayDecoder, StringDecoder } from '@stamhoofd/common-encoding';
import { QueryableModel } from '@stamhoofd/node-sql';
import {
    Discount,
    DiscountCode,
    PrivateDiscountCode,
    SeatCategoryReference,
} from '@stamhoofd/structures';
import { v4 as uuidv4 } from 'uuid';

export class WebshopDiscountCode extends QueryableModel {
    static table = 'webshop_discount_codes';

    // Columns
    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    @column({ type: 'string' })
    organizationId: string;

    @column({ type: 'string' })
    webshopId: string;

    @column({ type: 'string' })
    code: string;

    @column({ type: 'string' })
    description = '';

    /**
     * Optional email address this code is associated with. Used to send the code to a recipient and to
     * upsert codes by email on import. Not unique.
     */
    @column({ type: 'string', nullable: true })
    email: string | null = null;

    @column({ type: 'json', decoder: new ArrayDecoder(Discount) })
    discounts: Discount[] = [];

    /**
     * Hidden products that become visible by using this code. Null for codes from before this existed.
     */
    @column({ type: 'json', decoder: new ArrayDecoder(StringDecoder), nullable: true })
    unlockedProductIds: string[] | null = null;

    /**
     * Categories of seats that can be ordered by using this code. Null for codes from before this existed.
     */
    @column({ type: 'json', decoder: new ArrayDecoder(SeatCategoryReference), nullable: true })
    unlockedSeatCategories: SeatCategoryReference[] | null = null;

    @column({ type: 'integer' })
    usageCount = 0;

    @column({ type: 'integer', nullable: true })
    maximumUsage: number | null = null;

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

    get isActive() {
        return this.maximumUsage === null || this.maximumUsage > this.usageCount;
    }

    getStructure(): DiscountCode {
        return DiscountCode.create({
            ...this,
            unlockedProductIds: this.unlockedProductIds ?? [],
            unlockedSeatCategories: this.unlockedSeatCategories ?? [],
        });
    }

    getPrivateStructure(): PrivateDiscountCode {
        return PrivateDiscountCode.create({
            ...this,
            unlockedProductIds: this.unlockedProductIds ?? [],
            unlockedSeatCategories: this.unlockedSeatCategories ?? [],
        });
    }

    static async getActiveCodes(webshopId: string, codes: string[]) {
        if (codes.length === 0) {
            return [];
        }

        const models = await WebshopDiscountCode.where({
            webshopId,
            code: {
                sign: 'IN',
                value: codes,
            },
        });

        // Remove used discount codes
        return models.filter((c) => c.isActive);
    }

    /**
     * In one query, because other customers wait while an order updates its codes
     */
    static async addUsage(id: string, amount: number) {
        await Database.update(
            `UPDATE ${this.table} SET usageCount = GREATEST(CAST(usageCount AS SIGNED) + ?, 0), updatedAt = ? WHERE id = ?`,
            [amount, new Date(), id],
        );
    }
}
