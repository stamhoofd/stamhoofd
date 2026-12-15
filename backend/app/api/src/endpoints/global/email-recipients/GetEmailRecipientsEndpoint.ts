import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportStalledPagination } from '../../../helpers/getNextPageRequest.js';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type {
    CountFilteredRequest,
    EmailRecipient as EmailRecipientStruct,
    StamhoofdFilter,
} from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    assertSort,
    getSortFilter,
    LimitedFilteredRequest,
    PaginatedResponse,
} from '@stamhoofd/structures';

import type { Decoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { EmailRecipient } from '@stamhoofd/models';
import type { SQLFilterDefinitions, SQLSortDefinitions } from '@stamhoofd/node-sql';
import { applySQLSorter, compileToSQLFilter } from '@stamhoofd/node-sql';
import { AuthenticatedStructures } from '../../../helpers/AuthenticatedStructures.js';
import { Context } from '../../../helpers/Context.js';
import { emailRecipientsFilterCompilers } from '../../../sql-filters/email-recipients.js';
import { emailRecipientSorters } from '../../../sql-sorters/email-recipients.js';
import { validateEmailRecipientFilter } from './helpers/validateEmailRecipientFilter.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = Record<string, never>;
type Query = LimitedFilteredRequest;
type Body = undefined;
type ResponseBody = PaginatedResponse<EmailRecipientStruct[], LimitedFilteredRequest>;

const filterCompilers: SQLFilterDefinitions = emailRecipientsFilterCompilers;
const sorters: SQLSortDefinitions<EmailRecipient> = emailRecipientSorters;

export class GetEmailRecipientsEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    queryDecoder = LimitedFilteredRequest as Decoder<LimitedFilteredRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/email-recipients', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    static async buildQuery(q: CountFilteredRequest | LimitedFilteredRequest) {
        const organization = Context.organization;
        let scopeFilter: StamhoofdFilter | undefined = undefined;

        if (organization) {
            scopeFilter = {
                organizationId: organization.id,
            };
        } else if (
            Context.auth.getPlatformAccessibleOrganizationTags(PermissionLevel.Full) !== 'all'
        ) {
            // Same rule as GetAdminEmailsEndpoint: without full access to all organizations, only platform emails are visible
            scopeFilter = {
                organizationId: null,
            };
        }
        const canReadAllEmails = await Context.auth.canReadAllEmails(organization ?? null);

        if (!canReadAllEmails) {
            // Check if scope is correctly limited to a single email, otherwise throw an error.
            if (
                !(await validateEmailRecipientFilter({
                    filter: q.filter,
                    permissionLevel: PermissionLevel.Read,
                }))
            ) {
                throw Context.auth.error({
                    message: 'You do not have sufficient permissions to view all email recipients',
                    human: $t('%1E0'),
                });
            }
        }

        const query = EmailRecipient.select();

        if (scopeFilter) {
            query.where(await compileToSQLFilter(scopeFilter, filterCompilers));
        }

        if (q.filter) {
            query.where(await compileToSQLFilter(q.filter, filterCompilers));
        }

        if (q.search) {
            let searchFilter: StamhoofdFilter | null = null;

            searchFilter = {
                $or: [
                    {
                        email: {
                            $contains: q.search,
                        },
                    },
                    {
                        name: {
                            $contains: q.search,
                        },
                    },
                ],
            };

            if (searchFilter) {
                query.where(await compileToSQLFilter(searchFilter, filterCompilers));
            }
        }

        if (q instanceof LimitedFilteredRequest) {
            if (q.pageFilter) {
                query.where(await compileToSQLFilter(q.pageFilter, filterCompilers));
            }

            q.sort = assertSort(q.sort, [{ key: 'id' }]);
            await applySQLSorter(query, q.sort, sorters);
            query.limit(q.limit);
        }

        return query;
    }

    static async buildData(requestQuery: LimitedFilteredRequest) {
        const query = await GetEmailRecipientsEndpoint.buildQuery(requestQuery);
        const recipients = await query.fetch();

        let next: LimitedFilteredRequest | undefined;

        if (recipients.length >= requestQuery.limit) {
            const lastObject = recipients[recipients.length - 1];
            const nextFilter = getSortFilter(lastObject, sorters, requestQuery.sort);

            next = new LimitedFilteredRequest({
                filter: requestQuery.filter,
                pageFilter: nextFilter,
                sort: requestQuery.sort,
                limit: requestQuery.limit,
                search: requestQuery.search,
            });

            if (JSON.stringify(nextFilter) === JSON.stringify(requestQuery.pageFilter)) {
                reportStalledPagination();
                logger.emit({
                    severityNumber: SeverityNumber.ERROR,
                    body: 'Pagination did not advance while listing email recipients',
                });
                next = undefined;
            }
        }

        return new PaginatedResponse<EmailRecipientStruct[], LimitedFilteredRequest>({
            results: await AuthenticatedStructures.emailRecipients(recipients),
            next,
        });
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOptionalOrganizationScope();
        await Context.authenticate();

        if (!(await Context.auth.canReadEmails(organization))) {
            throw Context.auth.error();
        }

        const maxLimit = Context.auth.hasSomePlatformAccess() ? 1000 : 100;

        if (request.query.limit > maxLimit) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'limit',
                message: 'Limit can not be more than ' + maxLimit,
            });
        }

        if (request.query.limit < 1) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'limit',
                message: 'Limit can not be less than 1',
            });
        }

        return new Response(await GetEmailRecipientsEndpoint.buildData(request.query));
    }
}
