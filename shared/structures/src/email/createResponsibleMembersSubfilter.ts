import { mergeFilters } from '@stamhoofd/common-filters/StamhoofdFilter';
import type { StamhoofdFilter } from '@stamhoofd/common-filters/StamhoofdFilter';
import { getOrganizationSearchFilter } from '../filters/searchFilterFactories.js';
import { EmailRecipientSubfilter } from './Email.js';
import { EmailRecipientFilterType } from './EmailRecipientFilterType.js';

/**
 * The members with one of the responsibilities in the organizations of the organizations table.
 * @param filter The filter of the organizations table.
 * @param search The search of the organizations table. It finds organizations, so it can't be the
 * search of the subfilter: that one finds members.
 */
export function createResponsibleMembersSubfilter({
    responsibilityIds,
    filter,
    search,
}: {
    responsibilityIds: string[];
    filter: StamhoofdFilter | null;
    search: string | null;
}): EmailRecipientSubfilter {
    const organizationFilter = mergeFilters([filter, getOrganizationSearchFilter(search)]);

    return EmailRecipientSubfilter.create({
        type: EmailRecipientFilterType.Members,
        filter: {
            responsibilities: {
                $elemMatch: {
                    responsibilityId: {
                        $in: responsibilityIds,
                    },
                    endDate: null,
                    ...(organizationFilter ? { organization: organizationFilter } : {}),
                },
            },
        },
    });
}
