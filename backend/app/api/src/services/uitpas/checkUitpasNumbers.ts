import { SimpleError } from '@stamhoofd/common-errors';
import { DataValidator } from '@stamhoofd/utility';
import { PassholderEndpoints } from './PassholderEndpoints.js';
import { mapUitpasNumbers } from './uitpasRequests.js';

/**
 * Every number needs a request to UiTPAS
 */
export const maximumUitpasNumbers = 50;

export function throwIfTooManyUitpasNumbers(amount: number) {
    if (amount > maximumUitpasNumbers) {
        throw new SimpleError({
            statusCode: 400,
            code: 'too_many_uitpas_numbers',
            message: `More than ${maximumUitpasNumbers} UiTPAS numbers`,
            human: $t('Je kan maximaal {maximum} UiTPAS-nummers per bestelling gebruiken.', {
                maximum: maximumUitpasNumbers.toString(),
            }),
            field: 'cart.items.uitpasNumbers',
        });
    }
}

export function throwIfInvalidUitpasNumber(uitpasNumber: string) {
    if (!DataValidator.isUitpasNumberValid(uitpasNumber)) {
        throw new SimpleError({
            statusCode: 400,
            code: 'invalid_uitpas_number',
            message: 'Invalid UiTPAS number',
            human: $t('%1DX'),
        });
    }
}

/**
 * Checks multiple uitpas numbers
 * If any of the uitpas numbers is invalid, it will throw a SimpleErrors instance.
 * The field of the error will be the index of the uitpas number in the array.
 * @param uitpasNumbers The uitpas numbers to check
 */
export async function checkUitpasNumbers(access_token: string, uitpasNumbers: string[]) {
    const passholderEndpoints = new PassholderEndpoints(access_token);

    await mapUitpasNumbers(uitpasNumbers, async (uitpasNumber) => {
        throwIfInvalidUitpasNumber(uitpasNumber);
        const result = await passholderEndpoints.getPassByUitpasNumber(uitpasNumber);
        if (result.socialTariff.status !== 'ACTIVE') {
            throw new SimpleError({
                code: 'non_active_social_tariff',
                message: `UiTPAS social tariff is not ACTIVE but ${result.socialTariff.status}`,
                human: $t('%a5j'),
            });
        }
    });
}
