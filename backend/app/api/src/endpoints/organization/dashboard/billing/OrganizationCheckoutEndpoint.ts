import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError } from '@stamhoofd/common-errors';
import type { Organization, Payment, User } from '@stamhoofd/models';
import { BalanceItem, Platform, STPackage } from '@stamhoofd/models';
import {
    BalanceItemStatus,
    BalanceItemType,
    CheckoutResponse,
    OrganizationCheckout,
    OrganizationPackagesStatus,
    PaymentMethod,
    STPackageStruct,
} from '@stamhoofd/structures';
import { CreditPurposeHelper } from '@stamhoofd/structures/billing/CreditBalance.js';
import { CreateMandateSettings } from '@stamhoofd/structures/checkout/CreateMandateSettings.js';
import { AuthenticatedStructures } from '../../../../helpers/AuthenticatedStructures.js';
import { Context } from '../../../../helpers/Context.js';
import { BalanceItemService } from '../../../../services/BalanceItemService.js';
import { CreditPaymentService } from '../../../../services/CreditPaymentService.js';
import { CreditService } from '../../../../services/CreditService.js';
import { OrganizationCheckoutService } from '../../../../services/OrganizationCheckoutService.js';
import { PaymentService } from '../../../../services/PaymentService.js';
import { ProFormaInvoiceService } from '../../../../services/ProFormaInvoiceService.js';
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

        const sellingOrganization = await OrganizationCheckoutService.getSellingOrganization(id);

        if (sellingOrganization.id === organization.id) {
            throw new SimpleError({
                code: 'unavailable',
                message: 'Cannot purchase from yourself',
            });
        }

        const options = { checkout, user, organization, sellingOrganization };
        if (checkout.proForma) {
            return await this.checkout(options);
        }
        // Two checkouts at the same time can't use the same discount
        return await CreditPaymentService.runLocked(
            sellingOrganization,
            organization,
            async () => await this.checkout(options),
        );
    }

    private async checkout({
        checkout,
        user,
        organization,
        sellingOrganization,
    }: {
        checkout: OrganizationCheckout;
        user: User;
        organization: Organization;
        sellingOrganization: Organization;
    }): Promise<Response<ResponseBody>> {
        const payWithCredits = checkout.paymentMethod === PaymentMethod.Credits;
        if (payWithCredits) {
            if (checkout.proForma) {
                // Without enough credits, the response tells to choose another payment method
                await CreditService.assertEnabled(sellingOrganization, organization);
            } else {
                await CreditPaymentService.assertHasCredits(sellingOrganization, organization);
            }

            // Future fees are paid with credits as well, so no saved payment method is needed
            checkout.mandate = null;
            checkout.createMandate = null;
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

        if (payWithCredits && !checkout.proForma) {
            await CreditPaymentService.assertHasCreditsForPackages({
                packages,
                sellingOrganization,
                payingOrganization: organization,
            });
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

            if (checkout.proForma) {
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

            if (!checkout.proForma) {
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

            if (model.meta.requiresMandate && !payWithCredits) {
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

        if (checkout.purchases.credits) {
            await CreditService.assertEnabled(sellingOrganization, organization);

            const purchase = CreditService.createPurchase({
                credits: checkout.purchases.credits,
                description: CreditPurposeHelper.getDescription(checkout.purchases.creditPurposes),
                sellingOrganization,
                payingOrganization: organization,
                company: checkout.customer?.company,
            });
            if (checkout.proForma) {
                purchase.disableSave();
            } else {
                await CreditService.savePurchase(purchase);
            }
            balanceItems.set(purchase, purchase.priceWithVAT);
        }

        await CreditPaymentService.refundOverpaid(sellingOrganization, organization);

        // Other discounts have to be on the same invoice as their payment, but credits have their own invoice
        const onlyInvoiced = checkout.purchases.credits > 0;

        // Add pending items (balance items in request)
        const selectedBalances = await OrganizationCheckoutService.getSelectedBalances({
            checkout,
            sellingOrganization,
            payingOrganization: organization,
            onlyInvoiced,
        });
        for (const [item, amount] of selectedBalances) {
            balanceItems.set(item, amount);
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
            // Credits can be used right away
            onlyReceived: await OrganizationCheckoutService.needsReceivedMoney({
                checkout,
                sellingOrganization,
                payingOrganization: organization,
            }),
            onlyInvoiced,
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

            if (!checkout.proForma) {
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
                    ...(await CreditPaymentService.getUsable({
                        price: result.payment.price,
                        balanceItems,
                        packages,
                        sellingOrganization,
                        payingOrganization: organization,
                    })),
                }),
            );
        }

        if (payWithCredits && totalPrice > 0) {
            PaymentService.validateTotalPrice({ price: totalPrice, roundingAmount, checkout });
            const { customer } = await PaymentService.validateCustomer({
                user,
                checkout,
                payingOrganization: organization,
            });
            const payment = await CreditPaymentService.pay({
                balanceItems,
                sellingOrganization,
                payingOrganization: organization,
                customer,
            });

            for (const pack of models) {
                await pack.save();
            }
            await BalanceItemService.flushCaches(sellingOrganization.id);

            return new Response(
                CheckoutResponse.create({
                    payment: await AuthenticatedStructures.paymentGeneral(payment),
                }),
            );
        }

        if (payWithCredits) {
            // Nothing to pay
            checkout.paymentMethod = PaymentMethod.Unknown;
        }

        let remaining = balanceItems;
        let reserved: Payment | null = null;
        if (checkout.creditsPrice !== 0) {
            PaymentService.validateTotalPrice({ price: totalPrice, roundingAmount, checkout });
            // Validated here, the payment below is lower
            checkout.totalPrice = null;
            const { customer } = await PaymentService.validateCustomer({
                user,
                checkout,
                payingOrganization: organization,
            });
            ({ payment: reserved, remaining } = await CreditPaymentService.payPart({
                creditsPrice: checkout.creditsPrice,
                balanceItems,
                price: totalPrice,
                reserve: true,
                sellingOrganization,
                payingOrganization: organization,
                customer,
            }));
        }

        let result: Awaited<ReturnType<typeof this.createPayment>>;
        try {
            result = await this.createPayment({
                balanceItems: remaining,
                checkout,
                user,
                sellingOrganization,
                payingOrganization: organization,
            });
        } catch (e) {
            if (reserved) {
                await CreditPaymentService.cancelReservation(reserved, sellingOrganization);
            }
            throw e;
        }
        if (reserved) {
            await CreditPaymentService.linkOtherPayment(
                reserved,
                result.payment,
                sellingOrganization,
            );
        }

        for (const pack of models) {
            await pack.save();
        }

        // Make sure the user sees the updated open amount right after paying
        await BalanceItemService.flushCaches(sellingOrganization.id);

        const { payment, paymentUrl, paymentQRCode } = result;
        const proFormaInvoice = await ProFormaInvoiceService.createForPayment({
            payment,
            user,
            sellingOrganization,
            payingOrganization: organization,
        });

        return new Response(
            CheckoutResponse.create({
                payment: payment ? await AuthenticatedStructures.paymentGeneral(payment) : null,
                paymentUrl,
                paymentQRCode,
                proFormaInvoice: proFormaInvoice
                    ? (await ProFormaInvoiceService.getStructures([proFormaInvoice]))[0]
                    : null,
            }),
        );
    }

    private async createPayment({
        balanceItems,
        checkout,
        user,
        sellingOrganization,
        payingOrganization,
    }: {
        balanceItems: Map<BalanceItem, number>;
        checkout: OrganizationCheckout;
        user: User;
        sellingOrganization: Organization;
        payingOrganization: Organization;
    }) {
        const result = await PaymentService.createPayment({
            balanceItems,
            checkout,
            user,
            organization: sellingOrganization,
            payingOrganization,
            serviceFeeType: 'system',
            createMandate: checkout.createMandate,
            useMandate: checkout.mandate,
            paymentConfiguration: await OrganizationCheckoutService.getPaymentConfiguration(
                sellingOrganization,
                checkout.customer?.company,
            ),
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
        return result;
    }

    setPayment;
}
