import { SimpleError } from '@stamhoofd/common-errors';
import type { DecodedRequest } from '@stamhoofd/node-endpoints';

const duration = 60 * 1000;

/** High enough for a school or a phone network where many visitors share one address. */
const limit = 600;

let startedAt = 0;
const requests = new Map<string, number>();

/** Limits how much one IP address can change per minute, for every process on its own. */
export function trackRequest(request: DecodedRequest<unknown, unknown, unknown>) {
    const now = Date.now();
    if (now - startedAt >= duration) {
        startedAt = now;
        requests.clear();
    }

    const ip = request.request.getIP();
    const count = (requests.get(ip) ?? 0) + 1;
    requests.set(ip, count);
    if (count > limit) {
        throw new SimpleError({
            code: 'rate_limit',
            message: 'Too many requests',
            meta: { retryAfter: Math.ceil((startedAt + duration - now) / 1000) },
            statusCode: 429,
        });
    }
}

export function resetRateLimit() {
    startedAt = 0;
    requests.clear();
}
