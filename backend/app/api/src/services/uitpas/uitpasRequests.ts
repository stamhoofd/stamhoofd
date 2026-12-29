import { isSimpleError, isSimpleErrors, SimpleErrors } from '@stamhoofd/common-errors';

/**
 * How long we wait for UiTPAS, in ms. Orders are checked one after the other for each webshop, so a request without a
 * limit would block all other orders of that webshop.
 */
export const uitpasRequestTimeout = 10_000;

const maximumParallelRequests = 5;

/**
 * Requests something from UiTPAS for every number, a few at the same time. The field of an error holds the index of the
 * number. Stops after an error, so not all numbers are tried when UiTPAS is unreachable.
 */
export async function mapUitpasNumbers<T, R>(
    items: T[],
    request: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
    const results: R[] = [];

    for (let start = 0; start < items.length; start += maximumParallelRequests) {
        const batch = items.slice(start, start + maximumParallelRequests);
        const settled = await Promise.allSettled(
            batch.map(async (item, i) => await request(item, start + i)),
        );
        const errors = new SimpleErrors();

        for (const [i, result] of settled.entries()) {
            if (result.status === 'fulfilled') {
                results.push(result.value);
                continue;
            }
            const error: unknown = result.reason;
            if (!isSimpleError(error) && !isSimpleErrors(error)) {
                throw error;
            }
            error.addNamespace((start + i).toString());
            error.addNamespace('uitpasNumbers');
            errors.addError(error);
        }
        if (errors.errors.length > 0) {
            throw errors;
        }
    }
    return results;
}

/**
 * The explanation of UiTPAS for the end user, when a request was refused
 */
export async function getUitpasEndUserMessage(response: Response): Promise<string | null> {
    const json: unknown = await response.json().catch(() => null);
    if (
        typeof json === 'object' &&
        json !== null &&
        'endUserMessage' in json &&
        typeof json.endUserMessage === 'object' &&
        json.endUserMessage !== null &&
        'nl' in json.endUserMessage &&
        typeof json.endUserMessage.nl === 'string'
    ) {
        return json.endUserMessage.nl || null;
    }
    return null;
}
