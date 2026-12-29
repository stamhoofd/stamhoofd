import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportStalledPagination } from '../../../helpers/getNextPageRequest.js';
import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { errorDiagnostics, reportException, SimpleError } from '@stamhoofd/common-errors';
import { Member } from '@stamhoofd/models';
import { SQL, applySQLSorter, compileToSQLFilter } from '@stamhoofd/node-sql';
import type { CountFilteredRequest, MembersBlob, StamhoofdFilter } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    LimitedFilteredRequest,
    PaginatedResponse,
    assertSort,
    getSortFilter,
    GroupType,
    isEqualFilter,
} from '@stamhoofd/structures';
import type { CountryCode } from '@stamhoofd/types/Country';
import { Country } from '@stamhoofd/types/Country';
import { DataValidator } from '@stamhoofd/utility';
import parsePhoneNumber from 'libphonenumber-js/max';
import { AuthenticatedStructures } from '../../../helpers/AuthenticatedStructures.js';
import { hasAttendanceFeature } from '@stamhoofd/structures/helpers/attendanceFeature.js';
import { Context } from '../../../helpers/Context.js';
import { getJudicialRecordMinimumAges } from '../../../helpers/judicialRecordStatus.js';
import { memberFilterCompilers } from '../../../sql-filters/members.js';
import { memberSorters } from '../../../sql-sorters/members.js';
import { getMemberScopeFilter } from './helpers/getMemberScopeFilter.js';
import { validateGroupFilter } from './helpers/validateGroupFilter.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = Record<string, never>;
type Query = LimitedFilteredRequest;
type Body = undefined;
type ResponseBody = PaginatedResponse<MembersBlob, LimitedFilteredRequest>;

const sorters = memberSorters;
const filterCompilers = memberFilterCompilers;

export class GetMembersEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    queryDecoder = LimitedFilteredRequest as Decoder<LimitedFilteredRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/members', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    static async buildQuery(
        q: CountFilteredRequest | LimitedFilteredRequest,
        permissionLevel: PermissionLevel = PermissionLevel.Read,
    ) {
        const organization = Context.organization;
        const scopedFilterCompilers = filterCompilers(organization?.id ?? null, {
            judicialRecordMinimumAges: await getJudicialRecordMinimumAges(),
        });
        let scopeFilter: StamhoofdFilter | undefined = undefined;

        if (
            organization &&
            STAMHOOFD.userMode === 'organization' &&
            (await Context.auth.hasFullAccess(organization.id))
        ) {
            // Don't add any scoping. Organization id filter is added automatically.
        } else if (
            !Context.auth.canAccessAllPlatformMembers(permissionLevel) &&
            !(await validateGroupFilter({
                filter: q.filter,
                permissionLevel,
                key: 'registrations',
            }))
        ) {
            // First do a quick validation of the groups, so that prevents the backend from having to add a scope filter
            scopeFilter = await getMemberScopeFilter(permissionLevel);
        }

        const query = Member.select()
            .setMaxExecutionTime(15 * 1000)
            .from(SQL.table('members'));

        if (organization && STAMHOOFD.userMode === 'organization') {
            query.where('organizationId', organization.id);
        }

        if (scopeFilter) {
            query.where(await compileToSQLFilter(scopeFilter, scopedFilterCompilers));
        }

        if (q.filter) {
            query.where(await compileToSQLFilter(q.filter, scopedFilterCompilers));
        }

        const searchFilter = GetMembersEndpoint.buildSearchFilter(q.search);

        if (searchFilter) {
            query.where(await compileToSQLFilter(searchFilter, scopedFilterCompilers));
        }

        if (q instanceof LimitedFilteredRequest) {
            if (q.pageFilter) {
                query.where(await compileToSQLFilter(q.pageFilter, scopedFilterCompilers));
            }

            q.sort = assertSort(q.sort, [{ key: 'id' }]);
            // MySQL 8.4 substitutes the first matching functional index even when
            // the row order needs the other one. Keep all other plans available.
            const [group, row] = q.sort;
            if (group.key === 'birthYear' && row?.key === 'firstName') {
                query.ignoreIndex(
                    group.order === row.order ? 'members_year_name_reverse' : 'members_year_name',
                );
                // The current period normally contains most members. Starting with
                // registrations would sort all matches before returning the first page.
                // Keep the optimizer's choice for narrower scopes and older periods.
                if (
                    organization &&
                    STAMHOOFD.userMode === 'organization' &&
                    !scopeFilter &&
                    !searchFilter &&
                    isEqualFilter(q.filter, {
                        registrations: {
                            $elemMatch: {
                                organizationId: organization.id,
                                periodId: organization.periodId,
                                group: { type: GroupType.Membership },
                            },
                        },
                    })
                ) {
                    query.joinFromFirst();
                }
            }
            await applySQLSorter(query, q.sort, sorters(organization?.id ?? null));
            query.limit(q.limit);
        }

        return query;
    }

    static buildSearchFilter(search: string | null): StamhoofdFilter | null {
        if (!search) {
            return null;
        }

        let searchFilter: StamhoofdFilter | null = null;

        // is phone?
        if (!searchFilter && search.match(/^\+?[0-9\s-]+$/)) {
            // Try to format as phone so we have 1:1 space matches
            try {
                const country = (Context.i18n.country as CountryCode) || Country.Belgium;

                const phoneNumber = parsePhoneNumber(search, country);
                if (phoneNumber && phoneNumber.isValid()) {
                    const formatted = phoneNumber.formatInternational();
                    searchFilter = {
                        $or: [
                            {
                                phone: {
                                    $eq: formatted,
                                },
                            },
                            {
                                parentPhone: {
                                    $eq: formatted,
                                },
                            },
                            {
                                unverifiedPhone: {
                                    $eq: formatted,
                                },
                            },
                        ],
                    };
                }
            } catch (error) {
                logger.emit({
                    severityNumber: SeverityNumber.DEBUG,
                    body: 'Failed to parse search as a phone number',
                    attributes: { errorType: errorDiagnostics(error).errorType },
                });
            }
        }

        // Is lidnummer?
        if (
            !searchFilter &&
            (search.match(/^\d{4}-\d{6}-\d{1,2}$/) || search.match(/^\d{9,10}$/))
        ) {
            searchFilter = {
                memberNumber: {
                    $eq: search,
                },
            };
        }

        // Two search modes:
        // e-mail or name based searching
        if (searchFilter) {
            // already done
        } else if (search.includes('@')) {
            const isCompleteAddress = DataValidator.isEmailValid(search);

            // Member email address contains, or member parent contains
            searchFilter = {
                $or: [
                    {
                        email: {
                            [isCompleteAddress ? '$eq' : '$contains']: search,
                        },
                    },
                    {
                        parentEmail: {
                            [isCompleteAddress ? '$eq' : '$contains']: search,
                        },
                    },
                    {
                        unverifiedEmail: {
                            [isCompleteAddress ? '$eq' : '$contains']: search,
                        },
                    },
                ],
            } as any as StamhoofdFilter;
        } else {
            searchFilter = {
                $or: [
                    { name: { $contains: search } },
                    ...(hasAttendanceFeature({
                        platform: Context.auth.platform,
                        organization: Context.organization,
                    })
                        ? [{ nickname: { $contains: search } }]
                        : []),
                ],
            };
        }

        // todo: Address search detection

        return searchFilter;
    }

    static async buildData(
        requestQuery: LimitedFilteredRequest,
        permissionLevel = PermissionLevel.Read,
    ) {
        const organization = Context.organization;
        const query = await GetMembersEndpoint.buildQuery(requestQuery, permissionLevel);
        let data: Member[];

        try {
            data = await query.fetch();
        } catch (error) {
            if (error.message.includes('ER_QUERY_TIMEOUT')) {
                throw new SimpleError({
                    code: 'timeout',
                    message: 'Query took too long',
                    human: $t('%Cv'),
                });
            }
            throw error;
        }

        const members = await Member.loadRegistrationsAndUsers(data, true);

        for (const member of members) {
            if (!(await Context.auth.canAccessMember(member, permissionLevel))) {
                void reportException({
                    error: new Error('Member query returned a member outside its permission scope'),
                    boundary: 'backend.member.outside_query_scope',
                    logger,
                    body: 'Unexpected member returned',
                });
                throw Context.auth.error();
            }
        }

        let next: LimitedFilteredRequest | undefined;

        if (members.length >= requestQuery.limit) {
            const lastObject = members[members.length - 1];
            const nextFilter = getSortFilter(
                lastObject,
                sorters(organization?.id ?? null),
                requestQuery.sort,
            );

            next = new LimitedFilteredRequest({
                filter: requestQuery.filter,
                pageFilter: nextFilter,
                sort: requestQuery.sort,
                limit: requestQuery.limit,
                search: requestQuery.search,
            });

            if (JSON.stringify(nextFilter) === JSON.stringify(requestQuery.pageFilter)) {
                reportStalledPagination('Found infinite member pagination loop');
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

        return new Response(await GetMembersEndpoint.buildData(request.query));
    }
}
