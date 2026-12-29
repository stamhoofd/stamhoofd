import { logs, SeverityNumber } from '@opentelemetry/api';
import {
    errorDiagnostics,
    isSimpleError,
    reportException,
    SimpleError,
} from '@stamhoofd/common-errors';
import type { I18n } from '@stamhoofd/backend-i18n';
import type { Organization, StripeAccount } from '@stamhoofd/models';
import { Payment, StripeCheckoutSession, StripePaymentIntent } from '@stamhoofd/models';
import { PaymentMethod, PaymentMethodHelper, PaymentStatus } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import Stripe from 'stripe';
import { stripeHttpClient } from './stripeHttpClient.js';

const logger = logs.getLogger('@stamhoofd/backend');

export class StripeHelper {
    static get notConfiguredError() {
        return new SimpleError({
            code: 'not_configured',
            message: 'Stripe is not yet configured for this platform',
            human: $t('%Fv'),
        });
    }

    // Creating a client is expensive, so clients are reused: one per connected account. When the
    // cache is full, the client that was created first is removed.
    static #instances = new Map<string, Stripe>();

    static getInstance(accountId: string | null = null) {
        if (!STAMHOOFD.STRIPE_SECRET_KEY) {
            throw this.notConfiguredError;
        }
        const key = STAMHOOFD.STRIPE_SECRET_KEY + '/' + (accountId ?? '');
        const existing = this.#instances.get(key);
        if (existing) {
            return existing;
        }
        if (this.#instances.size >= 100) {
            const [oldest] = this.#instances.keys();
            this.#instances.delete(oldest);
        }
        const instance = this.createInstance(STAMHOOFD.STRIPE_SECRET_KEY, accountId);
        this.#instances.set(key, instance);
        return instance;
    }

    private static createInstance(secretKey: string, accountId: string | null) {
        return new Stripe(secretKey, {
            apiVersion: '2024-06-20',
            typescript: true,
            maxNetworkRetries: 0,
            timeout: 10000,
            stripeAccount: accountId ?? undefined,
            httpClient: stripeHttpClient(),
        });
    }

    /**
     * Changes the name of the account in Stripe. Keep the name pending when it has to be sent again later.
     */
    static async sendDisplayName(
        { accountId, meta, createdAt }: StripeAccount,
        displayName: string,
    ): Promise<'sent' | 'refused' | 'later'> {
        // The organization manages the name of a standard account in Stripe itself
        if (meta.type !== 'express' || accountId === STAMHOOFD.STRIPE_ACCOUNT_ID) {
            return 'later';
        }

        try {
            await this.updateDisplayName(accountId, displayName);
            return 'sent';
        } catch (error) {
            // Stripe can refuse every name during the first 10 minutes of an account
            if (createdAt.getTime() > Date.now() - 15 * 60 * 1000) {
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Could not change the display name of a new Stripe account yet',
                });
                return 'later';
            }
            if (isSimpleError(error) && error.hasCode('stripe_invalid_display_name')) {
                return 'refused';
            }
            // We already show the pending name, so the account can still be used
            void reportException({
                error,
                boundary: 'backend.stripe.display_name',
                logger,
                body: 'Failed to change the display name of a Stripe account',
            });
            return 'later';
        }
    }

    /**
     * Only version 2 of the accounts API can change the display name, and our version of the SDK doesn't support it.
     */
    private static async updateDisplayName(accountId: string, displayName: string) {
        if (!STAMHOOFD.STRIPE_SECRET_KEY) {
            throw this.notConfiguredError;
        }
        const response = await stripeHttpClient().makeRequest(
            'api.stripe.com',
            '443',
            '/v2/core/accounts/' + encodeURIComponent(accountId),
            'POST',
            {
                Authorization: 'Bearer ' + STAMHOOFD.STRIPE_SECRET_KEY,
                'Content-Type': 'application/json',
                'Stripe-Version': '2026-12-16.endive',
            },
            JSON.stringify({ display_name: displayName }),
            'https',
            10000,
        );
        const status = response.getStatusCode();
        const body = (await response.toJSON()) as { error?: { code?: string } };
        if (status < 200 || status >= 300) {
            const message = `Stripe returned ${status}: ${body.error?.code ?? 'unknown error'}`;
            if (status === 400) {
                throw new SimpleError({ code: 'stripe_invalid_display_name', message });
            }
            // Errors for users are never reported
            throw new Error(message);
        }
    }

    static async saveChargeInfo(
        model: StripePaymentIntent | StripeCheckoutSession,
        charge: Stripe.Charge,
        payment: Payment,
    ) {
        try {
            if (model.accountId) {
                // This is a direct charge

                if (
                    charge.balance_transaction !== null &&
                    typeof charge.balance_transaction !== 'string'
                ) {
                    // Stripe counts in cents, we count in 1/10000
                    const fees = charge.balance_transaction.fee * 100;
                    payment.transferFee = fees - payment.serviceFeePayout;
                }
            }

            if (charge.billing_details.name) {
                payment.ibanName = charge.billing_details.name;
            }

            if (charge.payment_method_details?.bancontact) {
                if (charge.payment_method_details.bancontact.iban_last4) {
                    payment.iban = '•••• ' + charge.payment_method_details.bancontact.iban_last4;
                }
                payment.ibanName = charge.payment_method_details.bancontact.verified_name;
            }
            if (charge.payment_method_details?.ideal) {
                if (charge.payment_method_details.ideal.iban_last4) {
                    payment.iban = '•••• ' + charge.payment_method_details.ideal.iban_last4;
                }
                payment.ibanName = charge.payment_method_details.ideal.verified_name;
            }
            if (charge.payment_method_details?.card) {
                if (charge.payment_method_details.card.last4) {
                    payment.iban = '•••• ' + charge.payment_method_details.card.last4;
                }
            }
            if (charge.payment_method_details?.sepa_debit) {
                if (charge.payment_method_details.sepa_debit.last4) {
                    if (charge.payment_method_details.sepa_debit.country === 'BE') {
                        payment.iban =
                            charge.payment_method_details.sepa_debit.country +
                            '•• ' +
                            charge.payment_method_details.sepa_debit.bank_code +
                            '• •••• ' +
                            charge.payment_method_details.sepa_debit.last4;
                    } else {
                        payment.iban = '•••• ' + charge.payment_method_details.sepa_debit.last4;
                    }
                }
            }
            await payment.save();
        } catch (error) {
            void reportException({
                error,
                boundary: 'backend.payment.process_stripe_charge',
                logger,
                body: 'Failed processing charge',
                attributes: { errorType: errorDiagnostics(error).errorType },
            });
        }
    }

    /**
     * Call when the charge is updated in Stripe, so we can save fee information in the payment
     */
    static async updateChargeInfo(model: StripePaymentIntent) {
        const stripe = this.getInstance(model.accountId);

        const intent = await stripe.paymentIntents.retrieve(model.stripeIntentId, {
            expand: ['latest_charge.balance_transaction'],
        });

        if (intent.status === 'succeeded') {
            if (intent.latest_charge !== null && typeof intent.latest_charge !== 'string') {
                const payment = await Payment.getByID(model.paymentId);
                if (payment) {
                    await this.saveChargeInfo(model, intent.latest_charge, payment);
                }
            }
        }
    }

    static async getStatus(
        payment: Payment,
        cancel = false,
        testMode = false,
    ): Promise<PaymentStatus> {
        if (testMode && !STAMHOOFD.STRIPE_SECRET_KEY?.startsWith('sk_test_')) {
            // Do not query anything
            return payment.status;
        }

        const [model] = await StripePaymentIntent.where({ paymentId: payment.id }, { limit: 1 });

        if (!model) {
            return await this.getStatusFromCheckoutSession(payment, cancel);
        }

        const stripe = this.getInstance(model.accountId);

        let intent = await stripe.paymentIntents.retrieve(model.stripeIntentId, {
            expand: ['latest_charge.balance_transaction'],
        });
        if (intent.status === 'succeeded') {
            if (intent.latest_charge !== null && typeof intent.latest_charge !== 'string') {
                await this.saveChargeInfo(model, intent.latest_charge, payment);
            }
            return PaymentStatus.Succeeded;
        }
        if (intent.status === 'canceled' || intent.status === 'requires_payment_method') {
            // For Bnaconctact/iDEAL the payment status is reverted to requires_payment_method when the user cancels the payment
            // Don't ask me why...
            return PaymentStatus.Failed;
        }

        if (cancel) {
            try {
                // Cancel the intent
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Cancelling payment intent',
                });
                intent = await stripe.paymentIntents.cancel(model.stripeIntentId);
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Cancelled payment intent',
                });

                if (intent.status === 'succeeded') {
                    return PaymentStatus.Succeeded;
                }
                if (intent.status === 'canceled' || intent.status === 'requires_payment_method') {
                    return PaymentStatus.Failed;
                }
            } catch (error) {
                const changedStatus =
                    error instanceof Stripe.errors.StripeInvalidRequestError &&
                    error.code === 'payment_intent_unexpected_state';
                const body = 'Error cancelling payment intent';
                const attributes = { errorType: errorDiagnostics(error).errorType };
                if (changedStatus) {
                    logger.emit({ severityNumber: SeverityNumber.WARN, body, attributes });
                } else {
                    void reportException({
                        error,
                        boundary: 'backend.payment.cancel_stripe_intent',
                        logger,
                        body,
                        attributes,
                    });
                }
            }
        }

        if (intent.status === 'processing') {
            return PaymentStatus.Pending;
        }
        return PaymentStatus.Created;
    }

    static async getStatusFromCheckoutSession(
        payment: Payment,
        cancel = false,
    ): Promise<PaymentStatus> {
        const [model] = await StripeCheckoutSession.where({ paymentId: payment.id }, { limit: 1 });

        if (!model) {
            if (payment.createdAt.getTime() > Date.now() - 1000 * 10) {
                // Possibly missing model data because the payment has only been created just yet
                return payment.status;
            }
            return PaymentStatus.Failed;
        }

        const stripe = this.getInstance(model.accountId);
        const session = await stripe.checkout.sessions.retrieve(model.stripeSessionId, {
            expand: ['payment_intent.latest_charge.balance_transaction'],
        });

        if (session.payment_status === 'paid') {
            // This is a direct charge
            const payment_intent = session.payment_intent;
            if (payment_intent !== null && typeof payment_intent !== 'string') {
                const charge = payment_intent.latest_charge;
                if (charge !== null && typeof charge !== 'string') {
                    await this.saveChargeInfo(model, charge, payment);
                }
            }
            return PaymentStatus.Succeeded;
        }
        if (session.status === 'expired') {
            return PaymentStatus.Failed;
        }

        if (cancel) {
            // Cancel the session
            const session = await stripe.checkout.sessions.expire(model.stripeSessionId);

            if (session.payment_status === 'paid') {
                return PaymentStatus.Succeeded;
            }
            if (session.status === 'expired') {
                return PaymentStatus.Failed;
            }
        }

        if (session.status === 'complete') {
            // Small difference to detect if the payment is almost done
            return PaymentStatus.Pending;
        }

        return PaymentStatus.Created;
    }

    static async createPayment({
        payment,
        stripeAccount,
        redirectUrl,
        cancelUrl,
        customer,
        statementDescriptor,
        i18n,
        metadata,
        organization,
    }: {
        payment: Payment;
        stripeAccount: StripeAccount | null;
        redirectUrl: string;
        cancelUrl: string;
        customer: {
            name: string;
            email: string;
        };
        statementDescriptor: string;
        i18n: I18n;
        metadata: { [key: string]: string | undefined };
        organization: Organization;
    }): Promise<{ paymentUrl: string }> {
        if (!stripeAccount) {
            throw new SimpleError({
                code: '',
                message: $t('%w3', { method: PaymentMethodHelper.getName(payment.method) }),
            });
        }

        const totalPrice = Math.round(payment.price / 100); // Convert from 4 decimal places to 2 decimal places

        if (totalPrice < 50) {
            throw new SimpleError({
                code: 'minimum_amount',
                message: 'The minimum amount for an online payment is € 0,50',
                human: $t('%wl'),
            });
        }

        const directCharge = stripeAccount.meta.type === 'standard';
        const fee = directCharge ? 0 : Math.round(payment.transferFee / 100);
        const serviceFee = Math.round(payment.serviceFeePayout / 100);
        // Nothing is withheld when credits pay the fees
        const applicationFee = fee + serviceFee || undefined;

        const fullMetadata = {
            ...(metadata ?? {}),
            organizationVATNumber: organization.meta.VATNumber,
            transferFee: fee,
            serviceFee: serviceFee, // For historic reasons, this is stored in cents
        };

        const stripe = StripeHelper.getInstance(directCharge ? stripeAccount.accountId : null);
        let paymentUrl: string;

        // Bancontact or iDEAL: use payment intends
        if (payment.method === PaymentMethod.Bancontact || payment.method === PaymentMethod.iDEAL) {
            const paymentMethod = await stripe.paymentMethods.create({
                type: payment.method.toLowerCase() as 'bancontact' | 'ideal',
                billing_details: {
                    name:
                        payment.customer?.dynamicName ||
                        (customer.name.length > 2 ? customer.name : $t('%Gr')),
                    email: payment.customer?.dynamicEmail || customer.email,
                    address: payment.customer?.company?.address
                        ? {
                              city: payment.customer.company.address.city,
                              country: payment.customer.company.address.country,
                              line1:
                                  payment.customer.company.address.street +
                                  ' ' +
                                  payment.customer.company.address.number,
                              postal_code: payment.customer.company.address.postalCode,
                          }
                        : undefined,
                },
            });

            const paymentIntent = await stripe.paymentIntents.create({
                amount: totalPrice,
                currency: 'eur',
                payment_method: paymentMethod.id,
                payment_method_types: [payment.method.toLowerCase()],
                statement_descriptor: Formatter.slug(statementDescriptor)
                    .substring(0, 22)
                    .toUpperCase(),
                application_fee_amount: applicationFee,
                on_behalf_of: !directCharge ? stripeAccount.accountId : undefined,
                confirm: true,
                return_url: redirectUrl,
                transfer_data: !directCharge
                    ? {
                          destination: stripeAccount.accountId,
                      }
                    : undefined,
                metadata: fullMetadata,
                payment_method_options: {
                    bancontact: {
                        preferred_language: ['nl', 'fr', 'de', 'en'].includes(i18n.language)
                            ? (i18n.language as 'en')
                            : 'nl',
                    },
                },
            });

            const url = paymentIntent.next_action?.redirect_to_url?.url;

            if (paymentIntent.status !== 'requires_action' || !url) {
                const missingRedirect = paymentIntent.status === 'requires_action';
                const body = 'Stripe payment intent status is not requires_action';
                if (missingRedirect) {
                    void reportException({
                        error: new Error(
                            'Stripe payment requiring action did not provide a usable redirect',
                        ),
                        boundary: 'backend.payment.stripe_missing_redirect',
                        logger,
                        body,
                    });
                } else {
                    logger.emit({ severityNumber: SeverityNumber.WARN, body });
                }
                throw new SimpleError({
                    code: 'invalid_status',
                    message:
                        $t('%wm') +
                        ' ' +
                        PaymentMethodHelper.getName(payment.method) +
                        ' ' +
                        $t('%wn'),
                });
            }

            paymentUrl = url;

            // Store in database
            const paymentIntentModel = new StripePaymentIntent();
            paymentIntentModel.paymentId = payment.id;
            paymentIntentModel.stripeIntentId = paymentIntent.id;
            paymentIntentModel.organizationId = organization.id;

            if (directCharge) {
                paymentIntentModel.accountId = stripeAccount.accountId;
            }
            await paymentIntentModel.save();
        } else {
            // Use checkout flow
            const data: Stripe.Checkout.SessionCreateParams = {
                mode: 'payment',
                success_url: redirectUrl,
                cancel_url: cancelUrl,
                payment_method_types:
                    payment.method === PaymentMethod.DirectDebit ? ['sepa_debit'] : ['card'],
                line_items: [
                    {
                        price_data: {
                            currency: 'eur',
                            unit_amount: totalPrice,
                            product_data: {
                                name: statementDescriptor,
                            },
                        },
                        quantity: 1,
                    },
                ],
                currency: 'eur',
                locale: i18n.language as 'nl',
                payment_intent_data: {
                    on_behalf_of: !directCharge ? stripeAccount.accountId : undefined,
                    application_fee_amount: applicationFee,
                    transfer_data: !directCharge
                        ? {
                              destination: stripeAccount.accountId,
                          }
                        : undefined,
                    metadata: fullMetadata,
                    statement_descriptor: Formatter.slug(statementDescriptor)
                        .substring(0, 22)
                        .toUpperCase(),
                },
                customer_email: payment.customer?.dynamicEmail || customer.email,
                customer_creation: 'if_required',
                metadata: fullMetadata,
                expires_at: Math.floor(Date.now() / 1000) + 30 * 60, // Expire in 30 minutes
                payment_method_options: {
                    card: {
                        request_three_d_secure: 'challenge', // Force usage of string customer authentication for card payments
                    },
                },
            };
            const session = await stripe.checkout.sessions.create(data);

            if (!session.url) {
                void reportException({
                    error: new Error('Stripe checkout session did not provide a URL'),
                    boundary: 'backend.payment.stripe_missing_checkout_url',
                    logger,
                    body: 'Stripe session has no url',
                });
                throw new SimpleError({
                    code: 'invalid_status',
                    message:
                        $t('%wm') +
                        ' ' +
                        PaymentMethodHelper.getName(payment.method) +
                        ' ' +
                        $t('%wn'),
                });
            }
            paymentUrl = session.url;

            // Store in database
            const paymentIntentModel = new StripeCheckoutSession();
            paymentIntentModel.paymentId = payment.id;
            paymentIntentModel.stripeSessionId = session.id;
            paymentIntentModel.organizationId = organization.id;

            if (directCharge) {
                paymentIntentModel.accountId = stripeAccount.accountId;
            }
            await paymentIntentModel.save();
        }

        await payment.save();

        return {
            paymentUrl,
        };
    }
}
