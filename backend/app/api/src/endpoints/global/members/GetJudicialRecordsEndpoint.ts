import { reportStalledPagination } from '../../../helpers/getNextPageRequest.js';
import type { Decoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { JudicialRecord, Member } from '@stamhoofd/models';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SQL, applySQLSorter, compileToSQLFilter } from '@stamhoofd/node-sql';
import type { CountFilteredRequest, MembersBlob, StamhoofdFilter } from '@stamhoofd/structures';
import {
    LimitedFilteredRequest,
    PaginatedResponse,
    assertSort,
    getSortFilter,
} from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { AuthenticatedStructures } from '../../../helpers/AuthenticatedStructures.js';
import { Context } from '../../../helpers/Context.js';
import {
    judicialRecordFilterCompilers,
    memberJoin,
} from '../../../sql-filters/judicial-records.js';
import { judicialRecordSorters } from '../../../sql-sorters/judicial-records.js';
import { GetMembersEndpoint } from './GetMembersEndpoint.js';
import { getMemberScopeFilter } from './helpers/getMemberScopeFilter.js';

type Params = Record<string, never>;
type Query = LimitedFilteredRequest;
type Body = undefined;
type ResponseBody = PaginatedResponse<MembersBlob, LimitedFilteredRequest>;

const sorters = judicialRecordSorters;

/**
 * The delivered extracts a reviewer works through, one row per record.
 *
 * Filtered and sorted on the record, answered as the members they belong to: a member carries their record,
 * with the reviewer's name for those allowed to read it, so the row needs nothing a member does not already
 * have. Unlike the member list this also holds the records of members who no longer need an extract.
 */
export class GetJudicialRecordsEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    queryDecoder = LimitedFilteredRequest as Decoder<LimitedFilteredRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/judicial-records', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    static async buildQuery(q: CountFilteredRequest | LimitedFilteredRequest) {
        const organization = Context.organization;

        if (!Context.auth.hasJudicialRecordReviewScopeAccess()) {
            throw Context.auth.error();
        }

        const filterCompilers = judicialRecordFilterCompilers(organization?.id ?? null);

        const query = SQL.select(SQL.wildcard(JudicialRecord.table))
            .setMaxExecutionTime(15 * 1000)
            .from(SQL.table(JudicialRecord.table))
            .join(memberJoin);

        if (organization) {
            // A platform reviewer reads every member, but an organization's list is about its own
            if (STAMHOOFD.userMode === 'organization') {
                // Not through the registrations: a member can still hold a function that asks for an
                // extract after the last registration ended, and nobody would see that extract
                query.where(SQL.column(Member.table, 'organizationId'), organization.id);
            } else {
                query.where(
                    await compileToSQLFilter(
                        {
                            member: {
                                registrations: { $elemMatch: { organizationId: organization.id } },
                            },
                        },
                        filterCompilers,
                    ),
                );
            }
        }

        const canReadEveryMember =
            Context.auth.canAccessAllPlatformMembers(PermissionLevel.Read) ||
            (STAMHOOFD.userMode === 'organization' &&
                organization !== undefined &&
                (await Context.auth.hasFullAccess(organization.id, PermissionLevel.Read)));

        if (!canReadEveryMember) {
            const scopeFilter = await getMemberScopeFilter(PermissionLevel.Read);

            if (scopeFilter) {
                query.where(await compileToSQLFilter({ member: scopeFilter }, filterCompilers));
            }
        }

        if (q.filter) {
            query.where(await compileToSQLFilter(q.filter, filterCompilers));
        }

        const searchFilter = GetMembersEndpoint.buildSearchFilter(q.search);

        if (searchFilter) {
            query.where(await compileToSQLFilter({ member: searchFilter }, filterCompilers));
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
        const query = await GetJudicialRecordsEndpoint.buildQuery(requestQuery);
        const data = await query.fetch();

        const memberIds = data.map((row) => row[JudicialRecord.table].memberId as string);
        const loaded = await Member.loadRegistrationsAndUsers(
            await Member.getByIDs(...memberIds),
            true,
        );

        // In the order of the records, which is the order that was asked for
        const members = memberIds.flatMap((id) => loaded.find((member) => member.id === id) ?? []);

        for (const member of members) {
            if (!(await Context.auth.canReviewJudicialRecord(member))) {
                throw Context.auth.error();
            }
        }

        let next: LimitedFilteredRequest | undefined;

        if (data.length >= requestQuery.limit) {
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
                reportStalledPagination('Found infinite judicial record pagination loop');
                next = undefined;
            }
        }

        return new PaginatedResponse<MembersBlob, LimitedFilteredRequest>({
            results: await AuthenticatedStructures.membersBlob(members),
            next,
        });
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        await Context.setOptionalOrganizationScope();
        await Context.authenticate();

        if (request.query.limit > 100) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'limit',
                message: 'Limit can not be more than 100',
            });
        }

        if (request.query.limit < 1) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'limit',
                message: 'Limit can not be less than 1',
            });
        }

        return new Response(await GetJudicialRecordsEndpoint.buildData(request.query));
    }
}
