import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportStalledPagination } from '../../../../helpers/getNextPageRequest.js';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { CountFilteredRequest, PrivateOrder, StamhoofdFilter } from '@stamhoofd/structures';
import {
    assertSort,
    getOrderSearchFilter,
    getSortFilter,
    LimitedFilteredRequest,
    PaginatedResponse,
    PermissionsResourceKey,
} from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { Order, Webshop } from '@stamhoofd/models';
import type { SQLFilterDefinitions, SQLSortDefinitions } from '@stamhoofd/node-sql';
import { applySQLSorter, compileToSQLFilter, SQL } from '@stamhoofd/node-sql';

import type { Decoder } from '@stamhoofd/common-encoding';
import { parsePhoneNumber } from 'libphonenumber-js/max';
import { AuthenticatedStructures } from '../../../../helpers/AuthenticatedStructures.js';
import { Context } from '../../../../helpers/Context.js';
import { LimitedFilteredRequestHelper } from '../../../../helpers/LimitedFilteredRequestHelper.js';
import { orderFilterCompilers } from '../../../../sql-filters/orders.js';
import { orderSorters } from '../../../../sql-sorters/orders.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = Record<string, never>;
type Query = LimitedFilteredRequest;
type Body = undefined;
type ResponseBody = PaginatedResponse<PrivateOrder[], LimitedFilteredRequest>;

const filterCompilers: SQLFilterDefinitions = orderFilterCompilers;
const sorters: SQLSortDefinitions<Order> = orderSorters;

export class GetWebshopOrdersEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    queryDecoder = LimitedFilteredRequest as Decoder<LimitedFilteredRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/webshop/orders', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    /**
     * Returns null when the user can access the orders of all webshops
     */
    static async getAccessibleWebshopIds(organizationId: string): Promise<string[] | null> {
        if (
            await Context.auth.canAccessOrder(
                { id: PermissionsResourceKey.All, organizationId },
                PermissionLevel.Read,
            )
        ) {
            return null;
        }

        const rows = await SQL.select(SQL.column('id'))
            .from(SQL.table(Webshop.table))
            .where('organizationId', organizationId)
            .fetch();

        const webshopIds: string[] = [];
        for (const row of rows) {
            const id = row[Webshop.table]['id'] as string;
            if (await Context.auth.canAccessOrder({ id, organizationId }, PermissionLevel.Read)) {
                webshopIds.push(id);
            }
        }
        return webshopIds;
    }

    static async buildQuery(q: CountFilteredRequest | LimitedFilteredRequest) {
        // todo: filter userId???
        const organization = Context.organization!;

        const ordersTable: string = Order.table;

        const query = SQL.select(SQL.wildcard(ordersTable))
            .from(SQL.table(ordersTable))
            .where(
                await compileToSQLFilter(
                    {
                        organizationId: organization.id,
                        number: {
                            $neq: null,
                        },
                    },
                    filterCompilers,
                ),
            );

        // Restricted in the query itself so orders of other webshops cannot influence counts or errors
        const accessibleWebshopIds = await GetWebshopOrdersEndpoint.getAccessibleWebshopIds(
            organization.id,
        );
        if (accessibleWebshopIds !== null) {
            query.where('webshopId', accessibleWebshopIds);
        }

        if (q.filter) {
            query.where(await compileToSQLFilter(q.filter, filterCompilers));
        }

        if (q.search) {
            const searchFilter: StamhoofdFilter | null = getOrderSearchFilter(
                q.search,
                parsePhoneNumber,
            );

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
        const query = await this.buildQuery(requestQuery);
        const data = await query.fetch();

        const orders: Order[] = Order.fromRows(data, Order.table);

        let next: LimitedFilteredRequest | undefined;

        if (orders.length >= requestQuery.limit) {
            const lastObject = orders[orders.length - 1];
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
                    body: 'Pagination did not advance while listing webshop orders',
                });
                next = undefined;
            }
        }

        return new PaginatedResponse<PrivateOrder[], LimitedFilteredRequest>({
            results: await AuthenticatedStructures.orders(orders),
            next,
        });
    }

    async handle(request: DecodedRequest<Params, Query, Body>): Promise<Response<ResponseBody>> {
        const organization = await Context.setOrganizationScope();
        await Context.authenticate();

        // Fast throw first (more in depth checking for patches later)
        if (!(await Context.auth.hasSomeAccess(organization.id))) {
            throw Context.auth.error();
        }

        LimitedFilteredRequestHelper.throwIfInvalidLimit({
            request: request.query,
            maxLimit: Context.auth.hasSomePlatformAccess() ? 1000 : 100,
        });

        return new Response(await GetWebshopOrdersEndpoint.buildData(request.query));

        /*

        let orders: Order[] | undefined = undefined
        const limit = 50

        if (request.query.updatedSince !== undefined) {
            if (request.query.afterNumber !== undefined) {
                orders = await Order.select("WHERE webshopId = ? AND number is not null AND (updatedAt > ? OR (updatedAt = ? AND number > ?)) ORDER BY updatedAt, number LIMIT ?", [webshop.id, request.query.updatedSince, request.query.updatedSince, request.query.afterNumber, limit])
            } else {
                orders = await Order.select("WHERE webshopId = ? AND number is not null AND updatedAt >= ? ORDER BY updatedAt, number LIMIT ?", [webshop.id, request.query.updatedSince, limit])
            }
        } else if (request.query.afterNumber !== undefined) {
            orders = await Order.select("WHERE webshopId = ? AND number > ? ORDER BY updatedAt, number LIMIT ?", [webshop.id, request.query.afterNumber, limit])
        } else {
            orders = await Order.select("WHERE webshopId = ? AND number is not null ORDER BY updatedAt, number LIMIT ?", [webshop.id, limit])
        }

        //const paymentIds = orders.map(o => o.paymentId).filter(p => !!p) as string[]
        //if (paymentIds.length > 0) {
        //    const payments = await Payment.getByIDs(...paymentIds)
        //    for (const order of orders) {
        //        const payment = payments.find(p => p.id === order.paymentId)
        //        order.setOptionalRelation(Order.payment, payment ?? null)
        //    }
        //} else {
        //     for (const order of orders) {
        //        order.setOptionalRelation(Order.payment, null)
        //    }
        //}

        const structures = await Order.getPrivateStructures(orders)

        return new Response(
            new PaginatedResponse({
                results: structures,
                next: orders.length >= limit ? WebshopOrdersQuery.create({
                    updatedSince: orders[orders.length - 1].updatedAt ?? undefined,
                    afterNumber: orders[orders.length - 1].number ?? undefined
                }) : undefined
            })
        ); */
    }
}
