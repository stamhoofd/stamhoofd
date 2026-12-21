import type { RisonValue } from './Rison.js';
import { decodeRison, encodeRison, RisonError } from './Rison.js';
import type { StamhoofdFilter } from './StamhoofdFilterTypes.js';

/**
 * Writes a filter as Rison text for a URL, e.g. `($and:!((city:($contains:Gent)),(age:($gte:18))))`.
 *
 * The JSON structure of the filter stays the same. A Date is written the same way as in the JSON of the
 * API (StamhoofdFilterDecoder): `($:$date,value:<milliseconds>)`.
 */
export function encodeFilterForUrl(filter: StamhoofdFilter): string {
    return encodeRison(filterToRisonValue(filter));
}

/**
 * Reverse of encodeFilterForUrl. Throws a RisonError when the text is not valid Rison.
 */
export function decodeFilterFromUrl(text: string): StamhoofdFilter {
    return risonValueToFilter(decodeRison(text));
}

function filterToRisonValue(filter: unknown): RisonValue {
    if (filter instanceof Date) {
        return { $: '$date', value: filter.getTime() };
    }
    if (
        filter === null ||
        typeof filter === 'string' ||
        typeof filter === 'number' ||
        typeof filter === 'boolean'
    ) {
        return filter;
    }
    if (Array.isArray(filter)) {
        return filter.map((f) => filterToRisonValue(f));
    }
    if (typeof filter === 'object') {
        const result: { [key: string]: RisonValue } = {};
        for (const [key, value] of Object.entries(filter)) {
            if (value === undefined) {
                continue;
            }
            Object.defineProperty(result, key, {
                value: filterToRisonValue(value),
                enumerable: true,
                configurable: true,
                writable: true,
            });
        }
        return result;
    }
    throw new RisonError(`Cannot write a value of type ${typeof filter} in a filter`);
}

/**
 * Stricter than StamhoofdFilterDecoder (@stamhoofd/structures), which reads any object with `$: '$date'` and a
 * `value` as a Date: here only the exact shape that encodeFilterForUrl writes is a Date, so no other object turns into one.
 */
function isDateObject(value: {
    [key: string]: RisonValue;
}): value is { $: '$date'; value: number } {
    const keys = Object.keys(value);
    return keys.length === 2 && value.$ === '$date' && typeof value.value === 'number';
}

function risonValueToFilter(value: RisonValue): StamhoofdFilter {
    if (Array.isArray(value)) {
        return value.map((v) => risonValueToFilter(v));
    }
    if (value !== null && typeof value === 'object') {
        if (isDateObject(value)) {
            return new Date(value.value);
        }
        const result: Record<string, StamhoofdFilter> = {};
        for (const [key, v] of Object.entries(value)) {
            Object.defineProperty(result, key, {
                value: risonValueToFilter(v),
                enumerable: true,
                configurable: true,
                writable: true,
            });
        }
        return result;
    }
    return value;
}
