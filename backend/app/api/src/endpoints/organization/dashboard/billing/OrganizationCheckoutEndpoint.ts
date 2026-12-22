import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError } from '@stamhoofd/common-errors';
import { BalanceItem, Organization, Platform, STPackage } from '@stamhoofd/models';
import {
    BalanceItemStatus,
    BalanceItemType,
    CheckoutResponse,
    OrganizationCheckout,
    OrganizationPackagesStatus,
    STPackageStruct,
} from '@stamhoofd/structures';
import { CreateMandateSettings } from '@stamhoofd/structures/checkout/CreateMandateSettings.js';
import { AuthenticatedStructures } from '../../../../helpers/AuthenticatedStructures.js';
import { Context } from '../../../../helpers/Context.js';
import { BalanceItemService } from '../../../../services/BalanceItemService.js';
import { PaymentService } from '../../../../services/PaymentService.js';
import { STPackageService } from '../../../../services/STPackageService.js';
import { VATService } from '../../../../services/VATService.js';

type Params = { sellingOrganizationId: string };
type Query = undefined;
type Body = OrganizationCheckout;
type ResponseBody = CheckoutResponse;

/**
 * B2B billing (outstanding amount) and activating packages
 */
export class OrganizationCheckoutEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = OrganizationCheckout as Decoder<Body>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(
            request.url,
            '/billing/@sellingOrganizationId/checkout',
            { sellingOrganizationId: String },
        );

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOrganizationScope();
        const { user } = await Context.authenticate();

        // If the user has permission, we'll also search if he has access to the organization's key
        if (!(await Context.auth.canActivatePackages(organization.id))) {
            throw Context.auth.error();
        }
        const checkout = request.body;

        const id = request.params.sellingOrganizationId;
        if (!id) {
            throw new SimpleError({
                code: 'unavailable',
                message: 'This is temporarily unavailable',
                human: $t('%1Rz'),
            });
        }

        const sellingOrganization = await Organization.getByID(id);
        if (!sellingOrganization || !sellingOrganization.active) {
            throw new SimpleError({
                statusCode: 404,
                code: 'not_found',
                message: 'Selling organization not found',
                human: $t('%1R5'),
                field: 'sellingOrganization',
            });
        }

        if (sellingOrganization.id === organization.id) {
            throw new SimpleError({
                code: 'unavailable',
                message: 'Cannot purchase from yourself',
            });
        }

        const packages: STPackageStruct[] = [];
        const models: STPackage[] = [];
        const balanceItems: Map<BalanceItem, number> = new Map();

        const membershipOrganizationId = (await Platform.getShared()).membershipOrganizationId;

        if (
            STAMHOOFD.userMode === 'organization' &&
            sellingOrganization.id === membershipOrganizationId
        ) {
            const currentPackages = await STPackageService.getActivePackages(organization.id);
            const packageStatus = OrganizationPackagesStatus.create({
                packages: currentPackages.map((p) => STPackageStruct.create(p)),
            });

            packages.push(...checkout.purchases.getPackages(packageStatus));
        }

        // Create the real models for each package
        // calculate the price for these packages and create a hidden balance item
        for (const pack of packages) {
            const model = new STPackage();
            model.id = pack.id;
            model.meta = pack.meta;
            model.validUntil = pack.validUntil;
            model.removeAt = pack.removeAt;

            // Not yet valid / active (ignored until valid)
            model.validAt = null;
            model.organizationId = organization.id;

            if (request.body.proForma) {
                // Security addition
                model.disableSave();
            }

            const balanceItem = await STPackageService.chargePackage(
                model,
                sellingOrganization,
                checkout.customer?.company,
            );
            if (balanceItem) {
                balanceItem.VATExcempt = VATService.getVATExcempt({
                    company: checkout.customer?.company,
                    sellingOrganization,
                    type: 'services',
                });
                balanceItems.set(balanceItem, balanceItem.priceWithVAT);
            }

            if (!request.body.proForma) {
                await model.save();
                await balanceItem?.save();
            } else {
                // Security addition
                if (balanceItem && balanceItem.id) {
                    throw new Error('Unexpected balance item save');
                }
                balanceItem?.disableSave();
            }

            models.push(model);

            if (model.meta.requiresMandate) {
                if (checkout.proForma) {
                    if (!checkout.createMandate) {
                        checkout.createMandate = CreateMandateSettings.create({
                            saveAsDefault: true,
                        });
                    }
                } else {
                    // setting checkout.mandate is not enough - we also need to set it as default.

                    if (!checkout.createMandate) {
                        throw new SimpleError({
                            code: '',
                            message: $t('%1Rh'),
                        });
                    }

                    if (!checkout.createMandate.saveAsDefault) {
                        throw new SimpleError({
                            code: '',
                            message: $t('%1Qp'),
                        });
                    }
                }
            }
        }

        // Add pending items (balance items in request)
        // Update balances before we start
        await BalanceItemService.flushCaches(organization.id);

        // Validate balance items (can only happen serverside)
        const balanceItemIds = [...request.body.balances.keys()];

        if (balanceItemIds.length > 0) {
            const balanceItemsModels = await BalanceItem.select()
                .where('id', balanceItemIds)
                .andWhere('organizationId', sellingOrganization.id)
                .andWhere('payingOrganizationId', organization.id)
                .limit(balanceItemIds.length)
                .fetch();

            if (balanceItemsModels.length !== balanceItemIds.length) {
                throw new SimpleError({
                    code: 'balance_changed',
                    message: $t('%vg'),
                });
            }

            for (const [id, amount] of request.body.balances) {
                if (amount === 0) {
                    continue;
                }

                const item = balanceItemsModels.find((b) => b.id === id);
                if (!item) {
                    throw new SimpleError({
                        code: 'balance_changed',
                        message: $t('%vg'),
                    });
                }

                if (item.priceOpen === 0) {
                    throw new SimpleError({
                        code: 'balance_changed',
                        message: $t('%vg'),
                    });
                }

                if ((item.priceOpen > 0 && amount < 0) || amount > item.priceOpen) {
                    throw new SimpleError({
                        code: 'balance_changed',
                        message: $t('%vg'),
                    });
                }

                if ((item.priceOpen < 0 && amount > 0) || amount < item.priceOpen) {
                    throw new SimpleError({
                        code: 'balance_changed',
                        message: $t('%vg'),
                    });
                }
                balanceItems.set(item, amount);
            }
        }

        // If still zero payment
        let { price: totalPrice, roundingAmount } = PaymentService.calculateTotalPrice({
            balanceItems,
            organization: sellingOrganization,
        });
        const minimumAmount = checkout.createMandate && !checkout.mandate ? 2_00 : 0;

        // Automatically add discounts
        await BalanceItemService.applyDiscountsToCheckout({
            totalPrice: totalPrice - roundingAmount,
            minimumAmount,
            balanceItems,
            sellingOrganizationId: sellingOrganization.id,
            payingOrganizationId: organization.id,
        });

        // Update price and rounding
        ({ price: totalPrice, roundingAmount } = PaymentService.calculateTotalPrice({
            balanceItems,
            organization: sellingOrganization,
        }));

        if (totalPrice < minimumAmount) {
            const item = new BalanceItem();
            item.type = BalanceItemType.AdministrationFee;
            item.name = $t('%1Q4');
            item.payingOrganizationId = organization.id;
            item.organizationId = sellingOrganization.id;
            item.VATPercentage = 21;
            item.VATExcempt = VATService.getVATExcempt({
                company: checkout.customer?.company,
                sellingOrganization,
                type: 'services',
            });
            item.VATIncluded = !item.VATExcempt; // Makes sure price with VAT always matches unitPrice
            item.quantity = 1;
            item.unitPrice = minimumAmount - (totalPrice - roundingAmount);
            item.createdAt = new Date();
            item.status = BalanceItemStatus.Hidden;

            if (!request.body.proForma) {
                await item.save();
            } else {
                item.disableSave();
            }

            balanceItems.set(item, item.priceWithVAT);
        }

        if (checkout.proForma) {
            const result = await PaymentService.createProForma({
                balanceItems,
                checkout,
                user,
                organization: sellingOrganization,
                payingOrganization: organization,
            });

            return new Response(
                CheckoutResponse.create({
                    payment: result.payment,
                    invoice: result.invoice,
                }),
            );
        }

        const result = await PaymentService.createPayment({
            balanceItems,
            checkout,
            user,
            organization: sellingOrganization,
            payingOrganization: organization,
            serviceFeeType: 'system',
            createMandate: checkout.createMandate,
            useMandate: checkout.mandate,
            paymentConfiguration: sellingOrganization.meta.registrationPaymentConfiguration,
            privatePaymentConfiguration:
                sellingOrganization.privateMeta.registrationPaymentConfiguration,
        });

        if (!result) {
            // No payment needed
            throw new SimpleError({
                code: 'missing_data',
                message: 'Checkout was empty',
                human: $t('%1L2'),
            });
        }

        for (const pack of models) {
            await pack.save();
        }

        // Make sure the user sees the updated open amount right after paying
        await BalanceItemService.flushCaches(sellingOrganization.id);

        const { payment, paymentUrl, paymentQRCode } = result;

        return new Response(
            CheckoutResponse.create({
                payment: payment ? await AuthenticatedStructures.paymentGeneral(payment) : null,
                paymentUrl,
                paymentQRCode,
            }),
        );
    }

    setPayment;
}
