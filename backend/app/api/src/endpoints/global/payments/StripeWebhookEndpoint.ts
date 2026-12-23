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
import Stripe from 'stripe';

import { recordStripeWebhookOutcome } from '../../../helpers/PaymentMetrics.js';
import type { StripeWebhookOutcome } from '../../../helpers/PaymentMetrics.js';
import { StripeHelper } from '../../../helpers/StripeHelper.js';
import { PaymentService } from '../../../services/PaymentService.js';
import { AuditLog, AuditLogSource } from '@stamhoofd/structures';
import { AuditLogService } from '../../../services/AuditLogService.js';
import { StripeAccountService } from '../../../services/StripeAccountService.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = Record<string, never>;
class Body extends AutoEncoder {
    /** Stripe event type, for example `payment_intent.succeeded`. */
    @field({ decoder: StringDecoder })
    type: string;

    @field({ decoder: StringDecoder })
    id: string;

    /** Connected Stripe account ID, used to select the signing secret for Connect events. */
    @field({ decoder: StringDecoder, nullable: true, optional: true })
    account: string | null = null;

    /** Keep the full event object for account updates; payment events only need identifiers. */
    @field({ decoder: AnyDecoder })
    data: { object: { id: string; payment_intent?: unknown } };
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

    /** Acknowledges receipt even when the event was ignored or its check was coalesced. */
    async handle(request: DecodedRequest<Params, Query, Body>): Promise<Response<ResponseBody>> {
        await this.handleEvent(request);
        return new Response(undefined);
    }

    /**
     * Verify the original request bytes with the signing secret for this endpoint.
     * Only a missing signature or Stripe's signature verification error counts as
     * `invalid_signature`. Configuration and other processing failures propagate
     * so the webhook counter records them as `technical_failure`.
     */
    private async verifySignature(request: DecodedRequest<Params, Query, Body>): Promise<void> {
        const secret = request.body.account
            ? STAMHOOFD.STRIPE_CONNECT_ENDPOINT_SECRET
            : STAMHOOFD.STRIPE_ENDPOINT_SECRET;

        if (!secret) {
            throw StripeHelper.notConfiguredError;
        }

        const signature = request.headers['stripe-signature'];
        if (signature) {
            const stripe = StripeHelper.getInstance();
            const payload = await request.request.bodyPromise!;
            try {
                await stripe.webhooks.constructEventAsync(payload, signature, secret);
                return;
            } catch (error) {
                if (!(error instanceof Stripe.errors.StripeSignatureVerificationError)) throw error;
            }
        }
        throw new SimpleError({
            code: 'invalid_signature',
            message: 'Invalid signature',
            statusCode: 400,
        });
    }

    @recordStripeWebhookOutcome
    private async handleEvent(
        request: DecodedRequest<Params, Query, Body>,
    ): Promise<StripeWebhookOutcome> {
        await this.verifySignature(request);
        const { body } = request;
        switch (body.type) {
            case 'account.updated': {
                logger.emit({
                    severityNumber: SeverityNumber.DEBUG,
                    body: 'Received Stripe webhook',
                    attributes: { type: body.type },
                });
                const account = body.data.object;
                if (account && account.id) {
                    const [model] = await StripeAccount.where(
                        { accountId: account.id },
                        { limit: 1 },
                    );
                    if (model) {
                        await AuditLogService.setContext(
                            { userId: null, source: AuditLogSource.System },
                            () =>
                                StripeAccountService.change(model.id, (changed) =>
                                    changed.setMetaFromStripeAccount(account),
                                ),
                        );
                        return 'handled';
                    } else {
                        logger.emit({
                            severityNumber: SeverityNumber.WARN,
                            body: 'Stripe webhook account not found',
                        });
                        return 'missing_local_state';
                    }
                }
                return 'ignored';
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
                    attributes: { type: body.type },
                });
                const intentId = body.data.object.id;

                if (intentId && typeof intentId === 'string') {
                    return await this.updateIntent(intentId);
                }
                return 'ignored';
            }
            case 'checkout.session.async_payment_failed':
            case 'checkout.session.async_payment_succeeded':
            case 'checkout.session.completed':
            case 'checkout.session.expired': {
                logger.emit({
                    severityNumber: SeverityNumber.DEBUG,
                    body: 'Received Stripe webhook',
                    attributes: { type: body.type },
                });
                const checkoutId = body.data.object.id;
                const [model] = await StripeCheckoutSession.where(
                    { stripeSessionId: checkoutId },
                    { limit: 1 },
                );
                if (model && model.organizationId) {
                    return await this.checkDebounced(model.paymentId, model.organizationId);
                } else {
                    logger.emit({
                        severityNumber: SeverityNumber.WARN,
                        body: 'Stripe checkout session not found',
                    });
                }
                return 'missing_local_state';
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
                    attributes: { type: body.type },
                });
                const intentId = body.data.object.payment_intent;
                if (intentId && typeof intentId === 'string') {
                    return await this.updateIntent(intentId);
                } else {
                    logger.emit({
                        severityNumber: SeverityNumber.WARN,
                        body: 'Received charge event without payment intent',
                    });
                }
                return 'ignored';
            }
            default: {
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Unhandled Stripe webhook type',
                });
                return 'ignored';
            }
        }
    }

    /**
     * Stripe may send several event types for one payment in quick succession.
     * Only the last queued delivery checks the provider. Earlier deliveries count
     * as coalesced regardless of whether that check eventually succeeds.
     */
    private async checkDebounced(
        paymentId: string,
        organizationId: string,
    ): Promise<StripeWebhookOutcome> {
        try {
            return await QueueHandler.debounce({
                queue: 'stripe-webhook/payment',
                id: paymentId,
                handler: async (): Promise<StripeWebhookOutcome> => {
                    const organization = await Organization.getByID(organizationId);
                    if (!organization) {
                        logger.emit({
                            severityNumber: SeverityNumber.WARN,
                            body: 'Stripe payment organization not found',
                        });
                        return 'missing_local_state';
                    }
                    let failed = false;
                    const payment = await PaymentService.pollStatus(
                        paymentId,
                        organization,
                        false,
                        {
                            onStripeError: () => {
                                failed = true;
                            },
                        },
                    );
                    if (failed) return 'technical_failure';
                    return payment ? 'handled' : 'missing_local_state';
                },
                timeout: 1000,
            });
        } catch (e) {
            if (isDebouncedError(e)) {
                return 'coalesced';
            }
            throw e;
        }
    }

    private async updateIntent(intentId: string): Promise<StripeWebhookOutcome> {
        const [model] = await StripePaymentIntent.where({ stripeIntentId: intentId }, { limit: 1 });
        if (model && model.organizationId) {
            return await this.checkDebounced(model.paymentId, model.organizationId);
        } else {
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'Stripe payment intent not found',
            });
        }
        return 'missing_local_state';
    }
}
