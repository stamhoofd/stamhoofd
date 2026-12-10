import { SimpleError } from '@stamhoofd/common-errors';

/**
 * Both conditions prevent saving a registration and return the same retryable
 * `too_busy` response. Keep the reason internal: a closed connection alone
 * doesn't tell us whether the registration queue exceeded its wait limit.
 */
export class StaleCheckoutError extends SimpleError {
    constructor(readonly reason: 'disconnected' | 'queue_timeout') {
        super({
            code: 'too_busy',
            message:
                reason === 'disconnected'
                    ? 'Connection closed before the checkout was saved'
                    : 'Checkout waited too long in the queue',
            human: $t('%a9j'),
            statusCode: 503,
        });
    }
}
