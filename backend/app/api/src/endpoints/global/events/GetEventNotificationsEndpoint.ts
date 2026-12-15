import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportStalledPagination } from '../../../helpers/getNextPageRequest.js';
import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError } from '@stamhoofd/common-errors';
import { EventNotification } from '@stamhoofd/models';
import type { SQLSortDefinitions } from '@stamhoofd/node-sql';
import { SQL, applySQLSorter, compileToSQLFilter } from '@stamhoofd/node-sql';
import type {
    CountFilteredRequest,
    EventNotification as EventNotificationStruct,
    StamhoofdFilter,
} from '@stamhoofd/structures';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import {
    LimitedFilteredRequest,
    PaginatedResponse,
    assertSort,
    getSortFilter,
} from '@stamhoofd/structures';

import type { SQLResultNamespacedRow } from '@stamhoofd/node-database';
import { AuthenticatedStructures } from '../../../helpers/AuthenticatedStructures.js';
import { Context } from '../../../helpers/Context.js';
import { eventNotificationsFilterCompilers } from '../../../sql-filters/event-notifications.js';
import { eventNotificationsSorters } from '../../../sql-sorters/event-notifications.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = Record<string, never>;
type Query = LimitedFilteredRequest;
type Body = undefined;
type ResponseBody = PaginatedResponse<EventNotificationStruct[], LimitedFilteredRequest>;

const filterCompilers = eventNotificationsFilterCompilers;
const sorters: SQLSortDefinitions<SQLResultNamespacedRow> = eventNotificationsSorters;

export class GetEventNotificationsEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    queryDecoder = LimitedFilteredRequest as Decoder<LimitedFilteredRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/event-notifications', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    static async buildQuery(q: CountFilteredRequest | LimitedFilteredRequest) {
        const organization = Context.organization;
        let scopeFilter: StamhoofdFilter | undefined = undefined;

        if (organization) {
            // Event notifications are only accessible to admins of the organization. Access to an
            // individual notification is checked per row in buildData.
            if (!(await Context.auth.hasSomeAccess(organization.id))) {
                throw Context.auth.error();
            }

            scopeFilter = {
                organizationId: organization.id,
            };
        }

        if (!organization) {
            // Get all tags
            const tags = Context.auth.getOrganizationTagsWithAccessRight(
                AccessRight.OrganizationEventNotificationReviewer,
            );

            if (tags !== 'all') {
                if (tags.length === 0) {
                    throw Context.auth.error();
                }

                scopeFilter = {
                    organization: {
                        $elemMatch: {
                            tags: {
                                $in: tags,
                            },
                        },
                    },
                };
            }
        }

        const query = SQL.select(SQL.wildcard(EventNotification.table)).from(
            SQL.table(EventNotification.table),
        );

        if (scopeFilter) {
            query.where(await compileToSQLFilter(scopeFilter, filterCompilers));
        }

        if (q.filter) {
            query.where(await compileToSQLFilter(q.filter, filterCompilers));
        }

        if (q.search) {
            let searchFilter: StamhoofdFilter | null = null;

            searchFilter = {
                events: {
                    $elemMatch: {
                        name: {
                            $contains: q.search,
                        },
                    },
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
        const query = await GetEventNotificationsEndpoint.buildQuery(requestQuery);
        const data = await query.fetch();

        const notifications = EventNotification.fromRows(data, EventNotification.table);

        let next: LimitedFilteredRequest | undefined;

        if (notifications.length >= requestQuery.limit) {
            const lastObject = data[data.length - 1];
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
                    body: 'Pagination did not advance while listing event notifications',
                });
                next = undefined;
            }
        }

        for (const notification of notifications) {
            if (!(await Context.auth.canAccessEventNotification(notification))) {
                throw Context.auth.error($t('%DT'));
            }
        }

        return new PaginatedResponse<EventNotificationStruct[], LimitedFilteredRequest>({
            results: await AuthenticatedStructures.eventNotifications(notifications),
            next,
        });
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        await Context.setOptionalOrganizationScope();
        await Context.authenticate();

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

        return new Response(await GetEventNotificationsEndpoint.buildData(request.query));
    }
}
