import type { Decoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import type { Server } from '@stamhoofd/common-networking';
import { Request } from '@stamhoofd/common-networking';
import type { CartItem } from '@stamhoofd/structures';
import { UitpasPriceCheckRequest, UitpasPriceCheckResponse } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

function getTotalTariff(cartItem: CartItem) {
    return cartItem.uitpasNumbers.reduce((total, _, index) => total + cartItem.getExpectedUitpasTariff(index), 0);
}

function isEqual<T>(a: T[], b: T[]) {
    return a.length === b.length && a.every((value, index) => value === b[index]);
}

/**
 * Verify the UiTPAS numbers of a cart item are valid for the social tariff and store the reduced prices on the item.
 * Throws when a number is invalid (same check as CartItemView).
 *
 * @param options.confirmPriceChange Also throw when UiTPAS calculated a different tariff than the one that was shown.
 * The new tariff is stored on the item, so nothing is thrown the next time.
 * @returns false when the request was aborted, e.g. because the view was closed: then nothing should be saved
 */
export async function validateUitpasNumbers(cartItem: CartItem, server: Server, owner: object, options: { confirmPriceChange?: boolean } = {}): Promise<boolean> {
    if (cartItem.productPrice.uitpasBaseProductPriceId === null) {
        cartItem.uitpasNumbers = [];
        return true;
    }

    const baseProductPrice = cartItem.product.prices.find(p => p.id === cartItem.productPrice.uitpasBaseProductPriceId);
    if (!baseProductPrice) {
        return true;
    }

    const priceId = cartItem.productPrice.id;
    const uitpasNumbers = cartItem.uitpasNumbers.map(p => p.uitpasNumber);
    const getRegularPrices = () => cartItem.uitpasNumbers.map((_, index) => cartItem.getUitpasRegularPrice(index) ?? baseProductPrice.price);
    const regularPrices = getRegularPrices();
    const expectedTariff = getTotalTariff(cartItem);

    try {
        const response = await server.request({
            method: 'POST',
            path: '/uitpas',
            owner,
            shouldRetry: false,
            body: UitpasPriceCheckRequest.create({
                basePrice: baseProductPrice.price,
                reducedPrice: cartItem.productPrice.price,
                uitpasNumbers,
                basePrices: regularPrices,
                uitpasEventUrl: cartItem.product.uitpasEvent?.url ?? null, // null for non-official flow, not null for official flow
            }),
            decoder: UitpasPriceCheckResponse as Decoder<UitpasPriceCheckResponse>,
        });
        const reducedPrices = response.data.prices;
        if (cartItem.productPrice.id !== priceId || !isEqual(uitpasNumbers, cartItem.uitpasNumbers.map(p => p.uitpasNumber)) || !isEqual(regularPrices, getRegularPrices())) {
            // The item was edited in the meantime
            return await validateUitpasNumbers(cartItem, server, owner, options);
        }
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
        const tariff = getTotalTariff(cartItem);
        if (options.confirmPriceChange && cartItem.product.uitpasEvent && tariff !== expectedTariff) {
            const prices = { price: Formatter.price(tariff), expectedPrice: Formatter.price(expectedTariff) };
            throw new SimpleError({
                code: 'uitpas_social_tariff_changed',
                message: 'UiTPAS calculated a different social tariff than expected',
                human: cartItem.uitpasNumbers.length === 1
                    ? $t('UiTPAS rekent een kansentarief van {price} aan in plaats van {expectedPrice}. Kijk de prijs na en ga verder.', prices)
                    : $t('UiTPAS rekent voor al je tickets samen een kansentarief van {price} aan in plaats van {expectedPrice}. Kijk de prijs na en ga verder.', prices),
            });
        }
        return true;
    } catch (e) {
        if (!Request.isAbortError(e)) {
            throw e;
        }
        return false;
    }
}
