import type { Decoder } from '@stamhoofd/common-encoding';
import { Order, Webshop, WebshopUitpasNumber } from '@stamhoofd/models';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { applySQLSorter, compileToSQLFilter, SQL } from '@stamhoofd/node-sql';
import type { CountFilteredRequest } from '@stamhoofd/structures';
import { assertSort, LimitedFilteredRequest, PaginatedResponse } from '@stamhoofd/structures';
import {
    UitpasRegistration,
    UitpasRegistrationStatus,
} from '@stamhoofd/structures/webshops/UitpasRegistration.js';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { Context } from '../../../../helpers/Context.js';
import { getNextPageRequest } from '../../../../helpers/getNextPageRequest.js';
import { LimitedFilteredRequestHelper } from '../../../../helpers/LimitedFilteredRequestHelper.js';
import { getUitpasRegistrationFilterCompilers } from '../../../../sql-filters/uitpas-registrations.js';
import { uitpasRegistrationSorters } from '../../../../sql-sorters/uitpas-registrations.js';

type Params = { id: string };
type Query = LimitedFilteredRequest;
type Body = undefined;
type ResponseBody = PaginatedResponse<UitpasRegistration[], LimitedFilteredRequest>;

const table = WebshopUitpasNumber.table;

function getLinkedProductIds(webshop: Webshop) {
    return webshop.products.filter((p) => p.uitpasEvent !== null).map((p) => p.id);
}

/**
 * The UiTPAS numbers that were used in the orders of a webshop, and whether UiTPAS knows about them
 */
export class GetUitpasRegistrationsEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    queryDecoder = LimitedFilteredRequest as Decoder<LimitedFilteredRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/webshop/@id/uitpas-registrations', {
            id: String,
        });

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    /**
     * The webshop of the request, when the user has this access to its orders
     */
    static async authenticate(webshopId: string, level = PermissionLevel.Read): Promise<Webshop> {
        const organization = await Context.setOrganizationScope();
        await Context.authenticate();

        // Fast throw first
        if (!(await Context.auth.hasSomeAccess(organization.id))) {
            throw Context.auth.error();
        }

        const webshop = await Webshop.getByID(webshopId);
        if (!webshop || !(await Context.auth.canAccessWebshop(webshop, level))) {
            throw Context.auth.notFoundOrNoAccess();
        }
        return webshop;
    }

    static async buildQuery(webshop: Webshop, q: CountFilteredRequest | LimitedFilteredRequest) {
        const filterCompilers = getUitpasRegistrationFilterCompilers(getLinkedProductIds(webshop));
        const query = SQL.select(SQL.wildcard(table))
            .from(SQL.table(table))
            .join(
                SQL.join(Order.table).where(
                    SQL.column(Order.table, 'id'),
                    SQL.column(table, 'orderId'),
                ),
            )
            .where(SQL.column(table, 'webshopId'), webshop.id)
            // The customer is still paying these online, so they are not in the list of orders either
            .where(
                SQL.whereNot(SQL.column(Order.table, 'number'), null).or(
                    SQL.whereNot(SQL.column(table, 'cancellationFailedAt'), null),
                ),
            );

        if (q.filter) {
            query.where(await compileToSQLFilter(q.filter, filterCompilers));
        }

        if (q.search) {
            query.where(
                await compileToSQLFilter(
                    {
                        $or: [
                            // Numbers are shown with spaces
                            { uitpasNumber: { $contains: q.search.replace(/\s+/g, '') } },
                            { customerName: { $contains: q.search } },
                        ],
                    },
                    filterCompilers,
                ),
            );
        }

        if (q instanceof LimitedFilteredRequest) {
            if (q.pageFilter) {
                query.where(await compileToSQLFilter(q.pageFilter, filterCompilers));
            }

            q.sort = assertSort(q.sort, [{ key: 'id' }]);
            await applySQLSorter(query, q.sort, uitpasRegistrationSorters);
            query.limit(q.limit);
        }
        return query;
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const webshop = await GetUitpasRegistrationsEndpoint.authenticate(request.params.id);
        LimitedFilteredRequestHelper.throwIfInvalidLimit({ request: request.query, maxLimit: 100 });

        const query = await GetUitpasRegistrationsEndpoint.buildQuery(webshop, request.query);
        const results = await this.getStructures(
            webshop,
            WebshopUitpasNumber.fromRows(await query.fetch(), table),
        );

        return new Response(
            new PaginatedResponse<UitpasRegistration[], LimitedFilteredRequest>({
                results,
                next: getNextPageRequest(results, request.query, uitpasRegistrationSorters),
            }),
        );
    }

    private async getStructures(
        webshop: Webshop,
        rows: WebshopUitpasNumber[],
    ): Promise<UitpasRegistration[]> {
        const linkedProductIds = getLinkedProductIds(webshop);
        const orderIds = [...new Set(rows.map((row) => row.orderId))];
        const orders = new Map(
            (orderIds.length > 0 ? await Order.getByIDs(...orderIds) : []).map((o) => [o.id, o]),
        );

        return rows.flatMap((row) => {
            const order = orders.get(row.orderId);
            if (!order) {
                // Deleted in the meantime
                return [];
            }
            return UitpasRegistration.create({
                id: row.id,
                status: this.getStatus(row, linkedProductIds),
                uitpasNumber: row.uitpasNumber,
                productId: row.productId,
                label: row.basePriceLabel,
                basePrice: row.basePrice,
                reducedPrice: row.reducedPrice,
                orderId: order.id,
                orderNumber: order.number,
                customerName: order.data.customer.name,
                orderedAt: order.createdAt,
            });
        });
    }

    private getStatus(
        row: WebshopUitpasNumber,
        linkedProductIds: string[],
    ): UitpasRegistrationStatus {
        if (row.cancellationFailedAt) {
            return UitpasRegistrationStatus.CancellationFailed;
        }
        if (row.ticketSaleId) {
            return UitpasRegistrationStatus.Registered;
        }
        if (row.uitpasEventUrl) {
            return UitpasRegistrationStatus.RegistrationFailed;
        }
        return linkedProductIds.includes(row.productId)
            ? UitpasRegistrationStatus.NotRegistered
            : UitpasRegistrationStatus.NotLinked;
    }
}
