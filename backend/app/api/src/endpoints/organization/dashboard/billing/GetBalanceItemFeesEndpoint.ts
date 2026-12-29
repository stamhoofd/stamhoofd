import { SimpleError } from '@stamhoofd/common-errors';
import { BalanceItem } from '@stamhoofd/models';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import {
    BalanceItemFees,
    isFeeBalanceItemType,
} from '@stamhoofd/structures/billing/BalanceItemFees.js';

import { Context } from '../../../../helpers/Context.js';
import { BalanceItemFeeService } from '../../../../services/BalanceItemFeeService.js';

type Params = { balanceItemId: string };
type Query = undefined;
type Body = undefined;
type ResponseBody = BalanceItemFees;

/**
 * What the fees behind a balance item with service or transaction fees add up to, for the organization
 * that has to pay them.
 */
export class GetBalanceItemFeesEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/billing/fees/@balanceItemId', {
            balanceItemId: String,
        });

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    /**
     * The balance item with fees, when the user manages the finances of the organization that pays it.
     */
    static async getBalanceItem(id: string): Promise<BalanceItem> {
        const organization = await Context.setOrganizationScope();
        await Context.authenticate();

        if (!(await Context.auth.canManageFinances(organization.id))) {
            throw Context.auth.error();
        }

        const balanceItem = await BalanceItem.getByID(id);

        if (
            !balanceItem ||
            balanceItem.payingOrganizationId !== organization.id ||
            !isFeeBalanceItemType(balanceItem.type)
        ) {
            throw new SimpleError({
                code: 'not_found',
                statusCode: 404,
                message: 'Balance item not found',
                human: $t('%1L6'),
            });
        }

        return balanceItem;
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const balanceItem = await GetBalanceItemFeesEndpoint.getBalanceItem(
            request.params.balanceItemId,
        );
        const source = await BalanceItemFeeService.getSource(balanceItem);
        const totals = source ? await BalanceItemFeeService.getTotals(source) : {};

        return new Response(
            BalanceItemFees.create({ balanceItem: balanceItem.getStructure(), ...totals }),
        );
    }
}
