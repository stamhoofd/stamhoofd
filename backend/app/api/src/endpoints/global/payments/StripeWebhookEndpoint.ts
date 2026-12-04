import { logs, SeverityNumber } from '@opentelemetry/api';
import type { Decoder } from '@stamhoofd/common-encoding';
import { AnyDecoder, AutoEncoder, field, StringDecoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError } from '@stamhoofd/common-errors';
import {
    Organization,
    StripeAccount,
    StripeCheckoutSession,
    StripePaymentIntent,
} from '@stamhoofd/models';
import { isDebouncedError, QueueHandler } from '@stamhoofd/queues';

import { StripeHelper } from '../../../helpers/StripeHelper.js';
import { PaymentService } from '../../../services/PaymentService.js';
import { AuditLog, AuditLogSource } from '@stamhoofd/structures';
import { AuditLogService } from '../../../services/AuditLogService.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = Record<string, never>;
class Body extends AutoEncoder {
    /**
     * The account id (internal id, not the stripe id)
     */
    @field({ decoder: StringDecoder })
    type: string;

    @field({ decoder: StringDecoder })
    id: string;

    /**
     * Set for connect events
     */
    @field({ decoder: StringDecoder, nullable: true, optional: true })
    account: string | null = null;

    @field({ decoder: AnyDecoder })
    data: any;
}

type Query = undefined;
type ResponseBody = undefined;

export class StripeWebookEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = Body as Decoder<Body>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/stripe/webhooks', {});

        if (params) {
            return [true, params as Params];
        }

        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const secret = request.body.account
            ? STAMHOOFD.STRIPE_CONNECT_ENDPOINT_SECRET
            : STAMHOOFD.STRIPE_ENDPOINT_SECRET;

        if (!secret) {
            throw StripeHelper.notConfiguredError;
        }

        // Verify webhook signature and extract the event.
        // See https://stripe.com/docs/webhooks/signatures for more information.
        try {
            const stripe = StripeHelper.getInstance();
            const sig = request.headers['stripe-signature'];
            if (!sig) {
                throw new SimpleError({
                    code: 'invalid_signature',
                    message: 'Invalid signature',
                    statusCode: 400,
                });
            }
            await stripe.webhooks.constructEventAsync(
                await request.request.bodyPromise!,
                sig,
                secret,
            );
        } catch (err) {
            throw new SimpleError({
                code: 'invalid_signature',
                message: 'Invalid signature',
                statusCode: 400,
            });
        }

        // Check type
        switch (request.body.type) {
            case 'account.updated': {
                logger.emit({
                    severityNumber: SeverityNumber.DEBUG,
                    body: 'Received Stripe webhook',
                    attributes: { type: request.body.type },
                });
                const account = request.body.data.object;
                if (account && account.id) {
                    const id = account.id as string;
                    const [model] = await StripeAccount.where({ accountId: id }, { limit: 1 });
                    if (model) {
                        await AuditLogService.setContext(
                            { userId: null, source: AuditLogSource.System },
                            async () => {
                                model.setMetaFromStripeAccount(account);
                                await model.save();
                            },
                        );
                    } else {
                        logger.emit({
                            severityNumber: SeverityNumber.WARN,
                            body: 'Stripe webhook account not found',
                        });
                    }
                }
                break;
            }
            case 'payment_intent.amount_capturable_updated':
            case 'payment_intent.canceled':
            case 'payment_intent.created':
            case 'payment_intent.partially_funded':
            case 'payment_intent.payment_failed':
            case 'payment_intent.processing':
            case 'payment_intent.requires_action':
            case 'payment_intent.succeeded': {
                logger.emit({
                    severityNumber: SeverityNumber.DEBUG,
                    body: 'Received Stripe webhook',
                    attributes: { type: request.body.type },
                });
                const intentId = request.body.data.object.id;

                if (intentId && typeof intentId === 'string') {
                    await this.updateIntent(intentId);
                }
                break;
            }
            case 'checkout.session.async_payment_failed':
            case 'checkout.session.async_payment_succeeded':
            case 'checkout.session.completed':
            case 'checkout.session.expired': {
                logger.emit({
                    severityNumber: SeverityNumber.DEBUG,
                    body: 'Received Stripe webhook',
                    attributes: { type: request.body.type },
                });
                const checkoutId = request.body.data.object.id;
                const [model] = await StripeCheckoutSession.where(
                    { stripeSessionId: checkoutId },
                    { limit: 1 },
                );
                if (model && model.organizationId) {
                    await this.checkDebounced(model.paymentId, model.organizationId);
                } else {
                    logger.emit({
                        severityNumber: SeverityNumber.WARN,
                        body: 'Stripe checkout session not found',
                    });
                }
                break;
            }
            // Listen for charge changes (transaction fees will be added here, after the payment intent succeeded)
            case 'charge.captured':
            case 'charge.expired':
            case 'charge.failed':
            case 'charge.pending':
            case 'charge.refunded':
            case 'charge.succeeded':
            case 'charge.dispute.created':
            case 'charge.dispute.updated':
            case 'charge.dispute.closed':
            case 'charge.refund.updated':
            case 'charge.refund.succeeded':
            case 'charge.updated': {
                logger.emit({
                    severityNumber: SeverityNumber.DEBUG,
                    body: 'Received Stripe webhook',
                    attributes: { type: request.body.type },
                });
                const intentId = request.body.data.object.payment_intent;
                if (intentId && typeof intentId === 'string') {
                    await this.updateIntent(intentId);
                } else {
                    logger.emit({
                        severityNumber: SeverityNumber.WARN,
                        body: 'Received charge event without payment intent',
                    });
                }
                break;
            }
            default: {
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Unhandled Stripe webhook type',
                });
                break;
            }
        }
        return new Response(undefined);
    }

    async checkDebounced(paymentId: string, organizationId: string) {
        // Stripe often sends a couple of webhooks for the same payment in short succession.
        // Make sure we only do one check in a certain amount of time to prevent hammering the stripe API + system
        try {
            await QueueHandler.debounce(
                'stripe-webhook/payment-' + paymentId,
                async () => {
                    const organization = await Organization.getByID(organizationId);
                    if (organization) {
                        await PaymentService.pollStatus(paymentId, organization);
                    } else {
                        logger.emit({
                            severityNumber: SeverityNumber.WARN,
                            body: 'Stripe payment organization not found',
                        });
                    }
                },
                1000,
            );
        } catch (e) {
            if (isDebouncedError(e)) {
                // Okay, we are debounced (new request came in)
                return;
            }
            throw e;
        }
    }

    async updateIntent(intentId: string) {
        const [model] = await StripePaymentIntent.where({ stripeIntentId: intentId }, { limit: 1 });
        if (model && model.organizationId) {
            await this.checkDebounced(model.paymentId, model.organizationId);
        } else {
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'Stripe payment intent not found',
            });
        }
    }
}
