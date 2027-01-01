import { PrivateWebshop, Product, TranslatedString, WebshopMetaData, WebshopStatus } from '@stamhoofd/structures';
import { describe, expect, it } from 'vitest';
import { createWebshopDuplicate } from './createWebshopDuplicate';

describe('createWebshopDuplicate', () => {
    it('opens the copy of a webshop that closed in the past', () => {
        const original = PrivateWebshop.create({
            meta: WebshopMetaData.create({
                name: TranslatedString.create('Spaghettiavond'),
                status: WebshopStatus.Open,
                availableUntil: new Date(Date.now() - 24 * 60 * 60 * 1000),
            }),
        });
        expect(original.isClosed()).toBe(true);

        const duplicate = createWebshopDuplicate(original);

        expect(duplicate.id).not.toBe(original.id);
        expect(duplicate.meta.name.toString()).toBe('Spaghettiavond');
        expect(duplicate.meta.availableUntil).toBeNull();
        expect(duplicate.isClosed()).toBe(false);
    });

    it('does not copy the hidden closing date of a webshop that is already open', () => {
        const original = PrivateWebshop.create({
            meta: WebshopMetaData.create({
                status: WebshopStatus.Open,
                openAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
                availableUntil: new Date(Date.now() + 24 * 60 * 60 * 1000),
            }),
        });

        const duplicate = createWebshopDuplicate(original);

        expect(duplicate.meta.openAt).toBeNull();
        expect(duplicate.meta.availableUntil).toBeNull();
    });

    it('[Regression] keeps the opening and closing date of a webshop that still has to open', () => {
        const original = PrivateWebshop.create({
            meta: WebshopMetaData.create({
                status: WebshopStatus.Open,
                openAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
                availableUntil: new Date(Date.now() + 48 * 60 * 60 * 1000),
            }),
        });
        expect(original.isClosed()).toBe(true);

        const duplicate = createWebshopDuplicate(original);

        expect(duplicate.meta.openAt).toEqual(original.meta.openAt);
        expect(duplicate.meta.availableUntil).toEqual(original.meta.availableUntil);
        expect(duplicate.isClosed()).toBe(true);
    });

    it('opens the copy of an archived webshop and charges service fees again', () => {
        const original = PrivateWebshop.create({
            meta: WebshopMetaData.create({
                status: WebshopStatus.Archived,
                noServiceFees: true,
            }),
        });

        const duplicate = createWebshopDuplicate(original);

        expect(duplicate.meta.status).toBe(WebshopStatus.Open);
        expect(duplicate.meta.noServiceFees).toBe(false);
        expect(original.meta.status).toBe(WebshopStatus.Archived);
    });

    it('resets the used stock of the copy', () => {
        const original = PrivateWebshop.create({
            products: [Product.create({ name: TranslatedString.create('Spaghetti'), usedStock: 12 })],
        });

        const duplicate = createWebshopDuplicate(original);

        expect(duplicate.products[0].usedStock).toBe(0);
        expect(original.products[0].usedStock).toBe(12);
    });
});
