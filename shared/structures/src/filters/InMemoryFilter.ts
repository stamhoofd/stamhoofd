import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportException, shouldReportError, SimpleError } from '@stamhoofd/common-errors';
import { StringCompare } from '@stamhoofd/utility';

import type {
    FilterCompiler,
    FilterCompilerSelector,
    FilterDefinitions,
    RequiredFilterCompiler,
} from '@stamhoofd/common-filters/FilterCompilers';
import {
    assertFilterCompareValue,
    compileFilter,
    filterDefinitionsToSelector,
} from '@stamhoofd/common-filters/FilterCompilers';
import type {
    StamhoofdCompareValue,
    StamhoofdFilter,
} from '@stamhoofd/common-filters/StamhoofdFilter';

const logger = logs.getLogger('@stamhoofd/structures');

export type InMemoryFilterRunner = (object: any) => boolean;

export function reportFilterError(boundary: string, error: unknown) {
    const body = 'Error while compiling filter';
    if (shouldReportError(error)) {
        void reportException({ boundary, error, logger, body });
    } else {
        logger.emit({ severityNumber: SeverityNumber.WARN, body, attributes: { boundary } });
    }
}

export type InMemoryRequiredFilterCompiler = RequiredFilterCompiler<InMemoryFilterRunner>;
export type InMemoryFilterCompiler = FilterCompiler<InMemoryFilterRunner>;
export type InMemoryFilterDefinitions = FilterDefinitions<InMemoryFilterRunner>;
export type InMemoryFilterCompilerSelector = FilterCompilerSelector<InMemoryFilterRunner>;

function $andInMemoryFilterCompiler(
    filter: StamhoofdFilter,
    filters: InMemoryFilterCompilerSelector,
): InMemoryFilterRunner {
    const runners = compileInMemoryFilter(filter, filters);
    return (object) => {
        for (const runner of runners) {
            if (!runner(object)) {
                return false;
            }
        }
        return true;
    };
}

function $orInMemoryFilterCompiler(
    filter: StamhoofdFilter,
    filters: InMemoryFilterCompilerSelector,
): InMemoryFilterRunner {
    const runners = compileInMemoryFilter(filter, filters);
    return (object) => {
        for (const runner of runners) {
            if (runner(object)) {
                return true;
            }
        }
        return false;
    };
}

function $notInMemoryFilterCompiler(
    filter: StamhoofdFilter,
    filters: InMemoryFilterCompilerSelector,
): InMemoryFilterRunner {
    const andRunner = $andInMemoryFilterCompiler(filter, filters);
    return (object) => {
        return !andRunner(object);
    };
}

function $lessThanInMemoryFilterCompiler(filter: StamhoofdFilter): InMemoryFilterRunner {
    return (val) => {
        const a = normalizeValue(assertFilterCompareValue(val));
        if (a === null) {
            return true;
        }

        const b = normalizeValue(assertFilterCompareValue(filter));
        if (b === null) {
            return false;
        }

        return a < b;
    };
}

function $greaterThanInMemoryFilterCompiler(filter: StamhoofdFilter): InMemoryFilterRunner {
    return (val) => {
        const a = normalizeValue(assertFilterCompareValue(val));
        if (a === null) {
            return false;
        }

        const b = normalizeValue(assertFilterCompareValue(filter));
        if (b === null) {
            return true;
        }
        return a > b;
    };
}

function $equalsInMemoryFilterCompiler(filter: StamhoofdFilter): InMemoryFilterRunner {
    return (val) => {
        const b = normalizeValue(assertFilterCompareValue(filter));

        // in the backend, if a property does not exist and comparing against null, the result is true (if column type JSONArray)
        // if not comparing against a json column the value can never be undefined in the backend (would be null)
        if (b === null && (val === null || val === undefined)) {
            return true;
        }

        if (Array.isArray(val)) {
            // To match backend logic where these things are required for optimizations
            // + also match MongoDB behavior

            // in the backend comparing null against an empty array returns true
            if (b === null && val.length === 0) {
                return true;
            }

            for (const v of val) {
                const a = normalizeValue(assertFilterCompareValue(v));

                if (a === b) {
                    return true;
                }
            }
            return false;
        }

        const a = normalizeValue(assertFilterCompareValue(val));
        return normalizeTextForEquality(a) === normalizeTextForEquality(b);
    };
}

function invertFilterCompiler(
    compiler: InMemoryRequiredFilterCompiler,
): InMemoryRequiredFilterCompiler {
    return (filter: StamhoofdFilter, compilers: InMemoryFilterCompilerSelector) => {
        const runner = compiler(filter, compilers);
        return (val) => {
            return !runner(val);
        };
    };
}

function $containsInMemoryFilterCompiler(filter: StamhoofdFilter): InMemoryFilterRunner {
    return (val) => {
        const needle = normalizeValue(assertFilterCompareValue(filter));
        if (typeof needle !== 'string') {
            return false;
        }

        if (Array.isArray(val)) {
            // To match backend logic where these things are required for optimizations
            // + also match MongoDB behavior
            // MySQL searches a lowercased JSON array, so only casing is ignored

            for (const v of val) {
                const a = normalizeValue(assertFilterCompareValue(v));
                if (typeof a === 'string' && a.includes(needle)) {
                    return true;
                }
            }
            return false;
        }

        const a = normalizeValue(assertFilterCompareValue(val));

        if (typeof a !== 'string') {
            return false;
        }

        // Like LIKE in MySQL: accents are ignored, spaces count as they are
        return StringCompare.normalize(a).includes(StringCompare.normalize(needle));
    };
}

function $inInMemoryFilterCompiler(filter: StamhoofdFilter): InMemoryFilterRunner {
    return (val) => {
        if (val === undefined) {
            // Using $in on a property that does not exist should always return false
            return false;
        }

        if (!Array.isArray(filter)) {
            throw new SimpleError({
                code: 'invalid_filter',
                message: 'Invalid filter: expected array as value for $in filter',
            });
        }

        if (Array.isArray(val)) {
            // To match backend logic (JSON_OVERLAPS in MySQL) where these things are required for optimizations
            // + also match MongoDB behavior

            for (const v of val) {
                const a = normalizeValue(assertFilterCompareValue(v));

                for (const element of filter) {
                    const b = normalizeValue(assertFilterCompareValue(element));
                    if (a === b) {
                        return true;
                    }
                }
            }
            return false;
        }

        const a = normalizeTextForEquality(normalizeValue(assertFilterCompareValue(val)));

        for (const element of filter) {
            const b = normalizeTextForEquality(normalizeValue(assertFilterCompareValue(element)));
            if (a === b) {
                return true;
            }
        }

        return false;
    };
}

function $elemMatchInMemoryFilterCompiler(
    filter: StamhoofdFilter,
    compilers: InMemoryFilterCompilerSelector,
): InMemoryFilterRunner {
    const runner = $andInMemoryFilterCompiler(filter, compilers);
    return (val) => {
        if (val === undefined) {
            // Using $elemMatch on a property that does not exist should always return false
            return false;
        }

        if (!Array.isArray(val)) {
            throw new SimpleError({
                code: 'invalid_filter',
                message: 'Invalid filter: expected array as value for $elemMatch filter',
            });
        }

        for (const o of val) {
            // Check if individual item matches the filter
            if (runner(o)) {
                return true;
            }
        }

        return false;
    };
}

function $lengthInMemoryFilterCompiler(
    filter: StamhoofdFilter,
    compilers: InMemoryFilterCompilerSelector,
): InMemoryFilterRunner {
    const runner = $andInMemoryFilterCompiler(filter, compilers);

    return (val) => {
        if (typeof val === 'string' || Array.isArray(val)) {
            return runner(val.length);
        }

        throw new SimpleError({
            code: 'invalid_filter',
            message: 'Invalid filter: expected string or array as value for $length filter',
        });
    };
}

function objectPathValue(object: any, path: string[]) {
    if (path.length === 0) {
        return object;
    }

    const nextSearched = path[0];
    if (object instanceof Map) {
        if (object.has(nextSearched)) {
            return objectPathValue(object.get(nextSearched), path.slice(1));
        }

        // This mimics SQL behaviour where you can add wildcards in paths, which expands to a JSONArray
        if (nextSearched === '*') {
            // Create an array with all the values of the map, following the path for each individual value
            const array: any[] = [];
            for (const value of object.values()) {
                array.push(objectPathValue(value, path.slice(1)));
            }
            return array;
        }
        return undefined;
    }

    if (typeof object !== 'object' || object === null) {
        return undefined;
    }

    if (nextSearched in object) {
        return objectPathValue(object[nextSearched], path.slice(1));
    }

    // This mimics SQL behaviour where you can add wildcards in paths, which expands to a JSONArray
    if (nextSearched === '*' && Array.isArray(object)) {
        // Create an array with all the values of the map, following the path for each individual value
        const array: any[] = [];
        for (const value of object) {
            array.push(objectPathValue(value, path.slice(1)));
        }
        return array;
    }
}

function normalizeValue(val: StamhoofdCompareValue): string | number | null {
    if (val instanceof Date) {
        return val.getTime();
    }

    if (typeof val === 'string') {
        return val.toLocaleLowerCase();
    }

    if (typeof val === 'boolean') {
        return val === true ? 1 : 0;
    }

    if (val === null) {
        return null;
    }

    if (typeof val === 'object' && '$' in val) {
        const specialValue = val['$'];

        switch (specialValue) {
            case '$now':
                return normalizeValue(new Date());
            case '$rel': {
                return normalizeValue(val['value']);
            }
            default:
                throw new SimpleError({
                    code: 'invalid_filter',
                    message: 'Unsupported magic value ' + specialValue,
                });
        }
    }

    return val;
}

/**
 * Text compares like MySQL's utf8mb4_0900_ai_ci collation for equality. Not used for the values of arrays: MySQL compares
 * JSON arrays exactly (after lowercasing them).
 */
function normalizeTextForEquality(val: string | number | null): string | number | null {
    return typeof val === 'string' ? StringCompare.normalizeForEquality(val) : val;
}

export function createInMemoryFilterCompiler(
    path: string | string[],
    overrideFilterDefinitions?: InMemoryFilterDefinitions | InMemoryFilterCompilerSelector,
): InMemoryFilterCompiler {
    const splitted = Array.isArray(path) ? path : path.split('.');

    return (filter: StamhoofdFilter, compilers: InMemoryFilterCompilerSelector) => {
        const runner = $andInMemoryFilterCompiler(
            filter,
            overrideFilterDefinitions
                ? typeof overrideFilterDefinitions === 'function'
                    ? overrideFilterDefinitions
                    : filterDefinitionsToSelector(overrideFilterDefinitions)
                : filterDefinitionsToSelector(baseInMemoryFilterCompilers),
        );

        return (object) => {
            const value = objectPathValue(object, splitted);
            if (value === undefined) {
                // undefined values should be handled as null values for parity with the backend
                return runner(null);
            }
            return runner(value);
        };
    };
}

export function createInMemoryWildcardCompilerSelector(
    overrideFilterDefinitions?: InMemoryFilterDefinitions | InMemoryFilterCompilerSelector,
): InMemoryFilterCompilerSelector {
    return (filter, parentCompiler, key: string) => {
        // Every key will match on this compiler
        const compiler = createInMemoryFilterCompiler(key, overrideFilterDefinitions);
        return compiler(filter, compiler, key);
    };
}

export const baseInMemoryFilterCompilers: InMemoryFilterDefinitions = new Map([
    ['$and', $andInMemoryFilterCompiler],
    ['$or', $orInMemoryFilterCompiler],
    ['$not', $notInMemoryFilterCompiler],
    ['$eq', $equalsInMemoryFilterCompiler],
    ['$neq', invertFilterCompiler($equalsInMemoryFilterCompiler)],
    ['$lt', $lessThanInMemoryFilterCompiler],
    ['$gt', $greaterThanInMemoryFilterCompiler],
    ['$lte', invertFilterCompiler($greaterThanInMemoryFilterCompiler)],
    ['$gte', invertFilterCompiler($lessThanInMemoryFilterCompiler)],
    ['$in', $inInMemoryFilterCompiler],
    ['$elemMatch', $elemMatchInMemoryFilterCompiler],
    ['$contains', $containsInMemoryFilterCompiler],
    ['$length', $lengthInMemoryFilterCompiler],
]);

const compileInMemoryFilter = compileFilter<InMemoryFilterRunner>;

export const compileToInMemoryFilter = (
    filter: StamhoofdFilter,
    filters: InMemoryFilterDefinitions,
) => {
    if (filter === null) {
        return () => true;
    }
    return $andInMemoryFilterCompiler(filter, filterDefinitionsToSelector(filters));
};
