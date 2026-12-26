import { logs, SeverityNumber } from '@opentelemetry/api';
import type {
    AutoEncoderPatchType,
    Decoder,
    PatchableArrayAutoEncoder,
} from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError } from '@stamhoofd/common-errors';
import { Webshop } from '@stamhoofd/models';
import { QueueHandler } from '@stamhoofd/queues';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PrivateWebshop, RecordCategory, WebshopPrivateMetaData } from '@stamhoofd/structures';
import { Formatter, isReservedWebshopPathSegment } from '@stamhoofd/utility';

import { Context } from '../../../../helpers/Context.js';
import { RecordAnswerHelper } from '../../../../helpers/RecordAnswerHelper.js';
import { sanitizeRichText } from '../../../../helpers/RichTextSanitizer.js';
import { WebshopCrowdfundingService } from '../../../../services/WebshopCrowdfundingService.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = { id: string };
type Query = undefined;
type Body = AutoEncoderPatchType<PrivateWebshop>;
type ResponseBody = PrivateWebshop;

/**
 * One endpoint to create, patch and delete groups. Usefull because on organization setup, we need to create multiple groups at once. Also, sometimes we need to link values and update multiple groups at once
 */

export class PatchWebshopEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = PrivateWebshop.patchType() as Decoder<AutoEncoderPatchType<PrivateWebshop>>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'PATCH') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/webshop/@id', { id: String });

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

        // Halt all order placement and validation + pause stock updates
        const patchWebshop = async () => {
            const webshop = await Webshop.getByID(request.params.id);
            if (!webshop || !(await Context.auth.canAccessWebshop(webshop, PermissionLevel.Full))) {
                throw Context.auth.notFoundOrNoAccess();
            }

            // Do all updates
            if (request.body.meta) {
                request.body.meta.domainActive = undefined;
                if (
                    request.body.meta.customCode !== undefined &&
                    !(await Context.auth.hasFullAccess(organization.id))
                ) {
                    throw Context.auth.error($t('%15n'));
                }

                if (
                    request.body.meta.noServiceFees &&
                    !(
                        Context.user?.email.endsWith('@stamhoofd.be') ||
                        Context.user?.email.endsWith('@stamhoofd.nl')
                    )
                ) {
                    throw Context.auth.error($t('%ZrG'));
                }

                if (request.body.meta.recordCategories) {
                    RecordAnswerHelper.throwIfPatchOrPutIsInvalid(
                        webshop.meta.recordCategories,
                        request.body.meta.recordCategories,
                    );
                }

                throwIfCustomerCategoryChangeIsInvalid(
                    webshop.meta.customerSettings.recordCategory,
                    request.body.meta.customerSettings?.recordCategory,
                );

                webshop.meta.patchOrPut(request.body.meta);
                if (request.body.meta.description !== undefined) {
                    sanitizeRichText(webshop.meta.description);
                }
            }

            if (request.body.privateMeta) {
                // Prevent editing internal fields
                (request.body.privateMeta as any).dnsRecords = undefined;
                webshop.privateMeta.patchOrPut(request.body.privateMeta);
            }

            if (request.body.products) {
                // Saved questions per participant can't change to an incompatible type
                const changedProducts = [
                    ...request.body.products.getPatches(),
                    ...request.body.products.getPuts().map((p) => p.put),
                ];
                for (const changed of changedProducts) {
                    const original = webshop.products.find((p) => p.id === changed.id);
                    throwIfCustomerCategoryChangeIsInvalid(
                        original?.customerSettings?.recordCategory ?? null,
                        changed.customerSettings?.recordCategory,
                    );
                }

                webshop.products = request.body.products.applyTo(webshop.products);

                for (const changed of changedProducts) {
                    if (changed.description === undefined) {
                        continue;
                    }
                    const product = webshop.products.find((p) => p.id === changed.id);
                    if (product) {
                        sanitizeRichText(product.description);
                    }
                }
            }

            if (request.body.categories) {
                webshop.categories = request.body.categories.applyTo(webshop.categories);
            }

            if (request.body.domain !== undefined) {
                if (request.body.domain !== null) {
                    const cleaned = request.body.domain.toLowerCase().replace(/[^a-z0-9-.]/gi, '');

                    if (cleaned !== webshop.domain) {
                        webshop.domain = cleaned;
                        webshop.meta.domainActive = false;
                        webshop.privateMeta.dnsRecords =
                            WebshopPrivateMetaData.buildDNSRecords(cleaned);

                        // Same rule as CreateWebshopEndpoint: see the comment there for why an own active webshop allows sharing
                        const hasOwnActiveWebshop = await Webshop.isDomainUsed(cleaned, {
                            organizationId: organization.id,
                            active: true,
                        });
                        if (
                            !hasOwnActiveWebshop &&
                            (await Webshop.isDomainUsed(cleaned, {
                                otherThanOrganizationId: organization.id,
                            }))
                        ) {
                            throw new SimpleError({
                                code: 'domain_already_used',
                                message: 'This domain is already used by another organization',
                                human: $t(`%FM`),
                                statusCode: 400,
                            });
                        }

                        // Without an own active webshop, any other webshop on this domain was refused above,
                        // so an active webshop on this domain can only be an own one
                        if (hasOwnActiveWebshop) {
                            // Automatically update the dns records already.
                            // This domain was already used, so no risk of making DNS-caches dirty
                            logger.emit({
                                severityNumber: SeverityNumber.INFO,
                                body: 'Automatically updating webshop DNS records',
                            });
                            await webshop.updateDNSRecords();
                        }

                        if (cleaned.length < 4 || !cleaned.includes('.')) {
                            throw new SimpleError({
                                code: 'invalid_field',
                                message: 'Invalid domain',
                                human: $t('%FN'),
                                field: 'customUrl',
                            });
                        }
                    }
                } else {
                    webshop.domain = null;
                    webshop.privateMeta.dnsRecords = [];
                    webshop.meta.domainActive = false;
                }
            }

            if (request.body.domainUri !== undefined) {
                if (webshop.domain !== null) {
                    webshop.domainUri = request.body.domainUri ?? '';

                    if (webshop.domainUri !== Formatter.slug(webshop.domainUri)) {
                        throw new SimpleError({
                            code: 'invalid_field',
                            message: 'domainUri contains invalid characters',
                            human: $t('%FO'),
                            field: 'customUrl',
                        });
                    }

                    if (webshop.domainUri && isReservedWebshopPathSegment(webshop.domainUri)) {
                        throw new SimpleError({
                            code: 'invalid_field',
                            message: 'domainUri is reserved for internal webshop routes',
                            human: $t('%1a4'),
                            field: 'customUrl',
                        });
                    }

                    // Check exists
                    const existing = await Webshop.getByDomain(webshop.domain, webshop.domainUri);
                    if (existing !== undefined) {
                        throw new SimpleError({
                            code: 'invalid_domain',
                            message: 'This domain is already in use',
                            human: $t('%FP') + ' ' + existing.meta.name + $t('%FQ'),
                        });
                    }
                } else {
                    webshop.domainUri = null;
                }
            }

            if (request.body.legacyUri !== undefined) {
                // Support editing the legacy uri (e.g. delete it, or for older clients)
                webshop.legacyUri = request.body.legacyUri;
            }

            if (request.body.uri !== undefined) {
                // Validate
                if (request.body.uri.length == 0) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        message: 'Uri cannot be empty',
                        human: $t('%FR'),
                        field: 'uri',
                    });
                }

                if (request.body.uri !== Formatter.slug(request.body.uri)) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        message: 'Uri contains invalid characters',
                        human: $t('%FO'),
                        field: 'uri',
                    });
                }

                if (isReservedWebshopPathSegment(request.body.uri)) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        message: 'Uri is reserved for internal webshop routes',
                        human: $t('%1a4'),
                        field: 'uri',
                    });
                }

                webshop.uri = request.body.uri;
            }

            // Verify if we still have full access
            if (!(await Context.auth.canAccessWebshop(webshop, PermissionLevel.Full))) {
                throw new SimpleError({
                    code: 'missing_permissions',
                    message: 'You cannot restrict your own permissions',
                    human: $t('%FS'),
                });
            }

            try {
                await webshop.save();
            } catch (e) {
                // Duplicate key probably
                if (e.code && e.code == 'ER_DUP_ENTRY') {
                    throw new SimpleError({
                        code: 'invalid_field',
                        message: 'Uri already in use',
                        human: $t('%FT'),
                        field: 'uri',
                    });
                }
                throw e;
            }

            if (request.body.meta?.crowdfunding !== undefined) {
                // A changed crowdfunding configuration (e.g. just enabled) requires a recalculation of the cached amounts
                await WebshopCrowdfundingService.updateWebshop(webshop);
            }

            return new Response(PrivateWebshop.create(webshop));
        };
        return await QueueHandler.schedule({
            queue: 'webshop-stock',
            id: request.params.id,
            handler: patchWebshop,
        });
    }
}

/**
 * The questions per person are stored in a single category: compare it like a list of one category.
 */
function throwIfCustomerCategoryChangeIsInvalid(
    original: RecordCategory | null,
    change: RecordCategory | AutoEncoderPatchType<RecordCategory> | null | undefined,
) {
    if (!original || !change) {
        return;
    }
    const categoryPatch: PatchableArrayAutoEncoder<RecordCategory> = new PatchableArray();
    if (change instanceof RecordCategory) {
        categoryPatch.addPut(change);
    } else {
        categoryPatch.addPatch(change);
    }
    RecordAnswerHelper.throwIfPatchOrPutIsInvalid([original], categoryPatch);
}
