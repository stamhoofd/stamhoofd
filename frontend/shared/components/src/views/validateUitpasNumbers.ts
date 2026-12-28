import type { Decoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import type { Server } from '@stamhoofd/common-networking';
import { Request } from '@stamhoofd/common-networking';
import type { CartItem } from '@stamhoofd/structures';
import { UitpasPriceCheckRequest, UitpasPriceCheckResponse } from '@stamhoofd/structures';

/**
 * Verify the UiTPAS numbers of a cart item are valid for the social tariff and store the reduced prices on the item.
 * Throws when a number is invalid (same check as CartItemView).
 *
 * @returns false when the request was aborted, e.g. because the view was closed: then nothing should be saved
 */
export async function validateUitpasNumbers(cartItem: CartItem, server: Server, owner: object): Promise<boolean> {
    if (cartItem.productPrice.uitpasBaseProductPriceId === null) {
        cartItem.uitpasNumbers = [];
        return true;
    }

    const baseProductPrice = cartItem.product.prices.find(p => p.id === cartItem.productPrice.uitpasBaseProductPriceId);
    if (!baseProductPrice) {
        return true;
    }

    const regularPrices = cartItem.uitpasNumbers.map((_, index) => cartItem.getUitpasRegularPrice(index) ?? baseProductPrice.price);

    try {
        const response = await server.request({
            method: 'POST',
            path: '/uitpas',
            owner,
            shouldRetry: false,
            body: UitpasPriceCheckRequest.create({
                basePrice: baseProductPrice.price,
                reducedPrice: cartItem.productPrice.price,
                uitpasNumbers: cartItem.uitpasNumbers.map(p => p.uitpasNumber),
                basePrices: regularPrices,
                uitpasEventUrl: cartItem.product.uitpasEvent?.url ?? null, // null for non-official flow, not null for official flow
            }),
            decoder: UitpasPriceCheckResponse as Decoder<UitpasPriceCheckResponse>,
        });
        const reducedPrices = response.data.prices;
        if (reducedPrices.length < cartItem.uitpasNumbers.length) {
            // Should already be thrown by the backend
            throw new SimpleError({
                code: 'invalid_uitpas_numbers',
                message: 'Not all uitpas numbers were valid',
                human: $t('%1B5'),
            });
        }
        for (let i = 0; i < cartItem.uitpasNumbers.length; i++) {
            cartItem.uitpasNumbers[i].price = reducedPrices[i];
            cartItem.uitpasNumbers[i].regularPrice = cartItem.product.uitpasEvent && cartItem.productPrice.reducesExtraCosts ? regularPrices[i] : null;
        }
        return true;
    } catch (e) {
        if (!Request.isAbortError(e)) {
            throw e;
        }
        return false;
    }
}
