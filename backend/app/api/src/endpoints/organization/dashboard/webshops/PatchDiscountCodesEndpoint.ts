import type {
    AutoEncoderPatchType,
    Decoder,
    PatchableArrayAutoEncoder,
} from '@stamhoofd/common-encoding';
import { PatchableArrayDecoder, patchObject, StringDecoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError } from '@stamhoofd/common-errors';
import { Webshop, WebshopDiscountCode } from '@stamhoofd/models';
import { QueueHandler } from '@stamhoofd/queues';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { DiscountCode, PrivateDiscountCode } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import { Context } from '../../../../helpers/Context.js';

type Params = { id: string };
type Query = undefined;
type Body = PatchableArrayAutoEncoder<PrivateDiscountCode>;
type ResponseBody = PrivateDiscountCode[];

export class PatchWebshopDiscountCodesEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = new PatchableArrayDecoder(
        PrivateDiscountCode as Decoder<PrivateDiscountCode>,
        PrivateDiscountCode.patchType() as Decoder<AutoEncoderPatchType<PrivateDiscountCode>>,
        StringDecoder,
    );

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'PATCH') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/webshop/@id/discount-codes', {
            id: String,
        });

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOrganizationScope();
        await Context.authenticate();

        // Fast throw first (more in depth checking for patches later)
        if (!(await Context.auth.hasSomeAccess(organization.id))) {
            throw Context.auth.error();
        }

        const webshop = await Webshop.getByID(request.params.id);
        if (!webshop || !(await Context.auth.canAccessWebshop(webshop, PermissionLevel.Full))) {
            throw Context.auth.notFoundOrNoAccess();
        }

        const discountCodes: WebshopDiscountCode[] = [];
        const puts = request.body.getPuts();

        const patchDiscountCodes = async () => {
            if (puts.length > 0) {
                const existingDiscountCodes = await WebshopDiscountCode.select()
                    .where('webshopId', webshop.id)
                    .count();

                if (existingDiscountCodes + puts.length > DiscountCode.maxPerWebshop) {
                    throw new SimpleError({
                        code: 'too_many_discount_codes',
                        message: 'Too many discount codes',
                        human: $t('%1e4', { max: Formatter.integer(DiscountCode.maxPerWebshop) }),
                    });
                }

                // Saves are not transactional, so refuse the batch before anything is written.
                // The unique index is case-insensitive.
                const codes = puts.map((put) => put.put.code);
                if (codes.some((code) => code.length === 0)) {
                    throw emptyCodeError();
                }
                const seen = new Set<string>();
                const duplicate =
                    codes.find((code) => {
                        const lowercased = code.toLowerCase();
                        if (seen.has(lowercased)) {
                            return true;
                        }
                        seen.add(lowercased);
                        return false;
                    }) ??
                    (
                        await WebshopDiscountCode.where({
                            webshopId: webshop.id,
                            code: { sign: 'IN', value: codes },
                        })
                    )[0]?.code;

                if (duplicate !== undefined) {
                    throw new SimpleError({
                        code: 'used_code',
                        message: 'Discount code already in use',
                        human: $t('%FK') + ' ' + duplicate + $t('%FL'),
                    });
                }
            }

            // TODO: handle order creation here
            for (const put of puts) {
                const struct = put.put;
                const model = new WebshopDiscountCode();
                model.code = struct.code;
                model.description = struct.description;
                model.email = struct.email;
                model.webshopId = webshop.id;
                model.organizationId = webshop.organizationId;
                model.discounts = struct.discounts;
                model.unlockedProductIds = struct.unlockedProductIds;
                model.unlockedSeatCategories = struct.unlockedSeatCategories;
                model.maximumUsage = struct.maximumUsage;

                try {
                    await model.save();
                } catch (e) {
                    // Duplicate key probably
                    if (e.code && e.code == 'ER_DUP_ENTRY') {
                        throw new SimpleError({
                            code: 'used_code',
                            message: 'Discount code already in use',
                            human: $t('%FK') + ' ' + struct.code + $t('%FL'),
                        });
                    }
                    throw e;
                }

                discountCodes.push(model);
            }

            for (const patch of request.body.getPatches()) {
                const model = await WebshopDiscountCode.getByID(patch.id);
                if (!model || model.webshopId !== webshop.id) {
                    throw new SimpleError({
                        code: 'not_found',
                        message: 'Discount code with id ' + patch.id + ' does not exist',
                    });
                }

                model.code = patchObject(model.code, patch.code);
                if (model.code.length === 0) {
                    throw emptyCodeError();
                }
                model.description = patchObject(model.description, patch.description);
                model.email = patchObject(model.email, patch.email);
                model.discounts = patchObject(model.discounts, patch.discounts);
                model.unlockedProductIds = patchObject(
                    model.unlockedProductIds ?? [],
                    patch.unlockedProductIds,
                );
                model.unlockedSeatCategories = patchObject(
                    model.unlockedSeatCategories ?? [],
                    patch.unlockedSeatCategories,
                );
                model.maximumUsage = patchObject(model.maximumUsage, patch.maximumUsage);

                try {
                    await model.save();
                } catch (e) {
                    // Duplicate key probably
                    if (e.code && e.code == 'ER_DUP_ENTRY') {
                        throw new SimpleError({
                            code: 'used_code',
                            message: 'Discount code already in use',
                            human: $t('%FK') + ' ' + model.code + $t('%FL'),
                        });
                    }
                    throw e;
                }

                discountCodes.push(model);
            }

            for (const id of request.body.getDeletes()) {
                const model = await WebshopDiscountCode.getByID(id);
                if (!model || model.webshopId !== webshop.id) {
                    throw new SimpleError({
                        code: 'not_found',
                        message: 'Discount code with id ' + id + ' does not exist',
                    });
                }

                await model.delete();
            }
        };
        // Not in the stock queue: orders would wait for an import. Placing an order only changes the usageCount, in one query,
        // and here only the changed columns are saved.
        await QueueHandler.schedule({
            queue: 'webshop-discount-codes',
            id: request.params.id,
            handler: patchDiscountCodes,
        });

        return new Response(discountCodes.map((d) => d.getPrivateStructure()));
    }
}

function emptyCodeError() {
    return new SimpleError({
        code: 'invalid_field',
        field: 'code',
        message: 'Discount code is empty',
        human: $t('%Zvq'),
    });
}
