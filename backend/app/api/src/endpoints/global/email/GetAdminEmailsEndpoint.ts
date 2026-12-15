import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportStalledPagination } from '../../../helpers/getNextPageRequest.js';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { CountFilteredRequest, EmailPreview, StamhoofdFilter } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    assertSort,
    EmailStatus,
    getSortFilter,
    LimitedFilteredRequest,
    mergeFilters,
    PaginatedResponse,
} from '@stamhoofd/structures';

import type { Decoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { Email, Platform } from '@stamhoofd/models';
import type { SQLFilterDefinitions, SQLSortDefinitions } from '@stamhoofd/node-sql';
import { applySQLSorter, compileToSQLFilter } from '@stamhoofd/node-sql';
import { Context } from '../../../helpers/Context.js';
import { EmailPreviewService } from '../../../services/EmailPreviewService.js';
import { emailFilterCompilers } from '../../../sql-filters/emails.js';
import { emailSorters } from '../../../sql-sorters/emails.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = Record<string, never>;
type Query = LimitedFilteredRequest;
type Body = undefined;
type ResponseBody = PaginatedResponse<EmailPreview[], LimitedFilteredRequest>;

const filterCompilers: SQLFilterDefinitions = emailFilterCompilers;
const sorters: SQLSortDefinitions<Email> = emailSorters;

export class GetAdminEmailsEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    queryDecoder = LimitedFilteredRequest as Decoder<LimitedFilteredRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/email', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    static async buildQuery(q: CountFilteredRequest | LimitedFilteredRequest) {
        const organization = Context.organization;
        const user = Context.user;
        if (!user) {
            throw new Error('Not authenticated');
        }

        let scopeFilter: StamhoofdFilter = null;

        const canReadAllEmails = await Context.auth.canReadAllEmails(organization ?? null);

        if (
            organization ||
            Context.auth.getPlatformAccessibleOrganizationTags(PermissionLevel.Full) !== 'all'
        ) {
            scopeFilter = {
                organizationId: organization?.id ?? null,
            };
        }

        if (!canReadAllEmails) {
            const senders = organization
                ? organization.privateMeta.emails
                : (await Platform.getShared()).privateConfig.emails;
            const ids: string[] = [];
            for (const sender of senders) {
                if (await Context.auth.canReadAllEmails(organization ?? null, sender.id)) {
                    ids.push(sender.id);
                }
            }

            const filters: StamhoofdFilter[] = [
                {
                    userId: user.id,
                },
            ];

            if (ids.length !== 0) {
                filters.push({
                    senderId: {
                        $in: ids,
                    },
                    status: {
                        // Drafts of other users are hidden here for convenience, although access is permitted (see canAccessEmail)
                        $neq: EmailStatus.Draft,
                    },
                });
            }

            scopeFilter = mergeFilters([
                scopeFilter,
                {
                    $or: filters,
                },
            ]);
        } else {
            scopeFilter = mergeFilters([
                scopeFilter,
                {
                    $or: [
                        {
                            status: {
                                // Drafts of other users are hidden here for convenience, although access is permitted (see canAccessEmail)
                                $neq: EmailStatus.Draft,
                            },
                        },
                        {
                            userId: user.id,
                        },
                    ],
                },
            ]);
        }

        const query = Email.select().where('deletedAt', null);

        if (scopeFilter) {
            query.where(await compileToSQLFilter(scopeFilter, filterCompilers));
        }

        if (q.filter) {
            query.where(await compileToSQLFilter(q.filter, filterCompilers));
        }

        if (q.search) {
            let searchFilter: StamhoofdFilter | null = null;

            searchFilter = {
                subject: {
                    $contains: q.search,
                },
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
        const query = await GetAdminEmailsEndpoint.buildQuery(requestQuery);
        const emails = await query.fetch();

        let next: LimitedFilteredRequest | undefined;

        if (emails.length >= requestQuery.limit) {
            const lastObject = emails[emails.length - 1];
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
                    body: 'Found infinite admin email pagination loop',
                });
                next = undefined;
            }
        }

        return new PaginatedResponse<EmailPreview[], LimitedFilteredRequest>({
            results: await Promise.all(
                emails.map((email) =>
                    EmailPreviewService.getPreviewStructure(email, { allLanguages: true }),
                ),
            ),
            next,
        });
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOptionalOrganizationScope();
        await Context.authenticate();

        if (!(await Context.auth.canReadEmails(organization))) {
            // This is a first fast check, we'll limit it later in the scope query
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

        return new Response(await GetAdminEmailsEndpoint.buildData(request.query));
    }
}
