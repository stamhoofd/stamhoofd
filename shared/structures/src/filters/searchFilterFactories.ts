import type { ParsePhoneNumber } from './SearchFilterFactory.js';
import { SearchFilterFactory } from './SearchFilterFactory.js';
import type { StamhoofdFilter } from '@stamhoofd/common-filters/StamhoofdFilter';

export function getOrderSearchFilter(
    search: string | null,
    parsePhoneNumber: ParsePhoneNumber,
): StamhoofdFilter | null {
    if (search === null || search === undefined || search === '') {
        return null;
    }

    // Only digits: '100%', '12 34' or '+32 478 12 34 56' are no order number
    const numberFilter = /^\d+$/.test(search) ? SearchFilterFactory.getIntegerFilter(search) : null;

    if (numberFilter) {
        return {
            number: numberFilter,
        };
    }

    const emailFilter = SearchFilterFactory.getEmailFilter(search);

    if (emailFilter) {
        return {
            email: emailFilter,
        };
    }

    const phoneFilter = SearchFilterFactory.getPhoneFilter(search, parsePhoneNumber);

    if (phoneFilter) {
        return {
            phone: phoneFilter,
        };
    }

    return {
        name: {
            $contains: search,
        },
    };
}

/**
 * The organizations a search in the organizations table finds.
 */
export function getOrganizationSearchFilter(search: string | null): StamhoofdFilter | null {
    if (!search) {
        return null;
    }

    const filters: StamhoofdFilter[] = [
        {
            name: {
                $contains: search,
            },
        },
        {
            uri: search,
        },
    ];

    if (search.includes('@')) {
        // Also search in the email addresses of admins
        filters.push({
            admins: {
                $elemMatch: {
                    email: {
                        $contains: search,
                    },
                },
            },
        });
    }

    return { $or: filters };
}
