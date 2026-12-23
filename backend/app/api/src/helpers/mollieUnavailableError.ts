import { SimpleError } from '@stamhoofd/common-errors';

/** Mollie didn't answer, which doesn't mean that the organization is disconnected. */
export function mollieUnavailableError() {
    return new SimpleError({
        code: 'mollie_unavailable',
        message: 'Request to Mollie failed',
        human: $t('Mollie is even niet bereikbaar. Probeer het later opnieuw.'),
    });
}
