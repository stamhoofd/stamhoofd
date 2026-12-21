import { isSimpleError, isSimpleErrors, SimpleErrors } from '@stamhoofd/common-errors';

const refusedFilterCodes = ['unknown_filter', 'invalid_filter', 'too_many_filter_values', 'permission_denied'];

/**
 * Whether the server refused the filter of a list, such as a filter on a group the admin cannot read. While a filter
 * is active, the error then offers to clear the filters instead of trying again.
 *
 * A permission error can also refuse the list itself. Clearing the filters then shows the same error again, now with
 * the option to try again.
 */
export function isRefusedFilterError(error: unknown): boolean {
    const errors = isSimpleError(error) ? new SimpleErrors(error) : (isSimpleErrors(error) ? error : null);
    if (!errors) {
        return false;
    }
    return refusedFilterCodes.some(code => errors.hasCode(code)) || errors.hasFieldThatStartsWith('filter');
}
