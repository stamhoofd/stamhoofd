import { SimpleError } from '@stamhoofd/common-errors';
import { Settlement } from '@stamhoofd/models/models/Settlement.js';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { Settlement as SettlementStruct } from '@stamhoofd/structures/settlements/Settlement.js';
import type { SettlementDetails } from '@stamhoofd/structures/settlements/SettlementDetails.js';

import { loadSettlementDetails } from '../../../../helpers/loadSettlementDetails.js';
import { SettlementsExportEndpoint } from './SettlementsExportEndpoint.js';

type Params = { id: string };
type Query = undefined;
type Body = undefined;
type ResponseBody = SettlementDetails;

/**
 * One stored payout with everything that is in it. A payout can hold thousands of payments and
 * charges, so those of the same type are added together in the database.
 */
export class GetSettlementEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/settlements/@id/details', {
            id: String,
        });

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    /**
     * The payout with this id, when the user may see it.
     */
    static async getSettlement(id: string): Promise<Settlement> {
        const { organization } = await SettlementsExportEndpoint.authenticate();

        const settlement = await Settlement.select()
            .where('id', id)
            .where('organizationId', organization.id)
            .first(false);

        if (!settlement) {
            throw new SimpleError({
                code: 'not_found',
                message: 'Settlement not found',
                human: $t('Deze uitbetaling bestaat niet (meer)'),
                statusCode: 404,
            });
        }

        return settlement;
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const settlement = await GetSettlementEndpoint.getSettlement(request.params.id);
        const [details] = await loadSettlementDetails([SettlementStruct.create(settlement)]);

        return new Response(details);
    }
}
