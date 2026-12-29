import { logs, SeverityNumber } from '@opentelemetry/api';
import { column } from '@stamhoofd/node-database';
import { errorDiagnostics, reportException, SimpleError } from '@stamhoofd/common-errors';
import { QueryableModel } from '@stamhoofd/node-sql';
import type { PayconiqAccount } from '@stamhoofd/structures';
import { PaymentMethod, PaymentMethodHelper, PaymentStatus, Version } from '@stamhoofd/structures';
import type { IncomingMessage } from 'http';
import https from 'https';
import { v4 as uuidv4 } from 'uuid';

import type { Organization } from './Organization.js';
import type { Payment } from './Payment.js';
import {
    paymentProviderHttpOutcome,
    paymentProviderTransportOutcome,
    startPaymentProviderRequest,
} from '../helpers/paymentProviderRequest.js';

import { Formatter, StringCompare } from '@stamhoofd/utility';

const logger = logs.getLogger('@stamhoofd/models');

/** Fields used when reconciling a payment with the provider's status response. */
type PayconiqStatus = {
    status?: string;
    amount?: number;
    debtor?: { name?: string; iban?: string } | null;
};

/** Checkout links returned when creating a payment. */
type PayconiqCheckout = {
    paymentId: string;
    _links: { checkout: { href: string }; qrcode: { href: string } };
};

class PayconiqResponseError extends Error {
    constructor(
        message: string,
        readonly statusCode: number,
    ) {
        super(message);
    }
}

export class PayconiqPayment extends QueryableModel {
    static table = 'payconiq_payments';

    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    @column({ type: 'string' })
    paymentId: string;

    @column({ type: 'string' })
    payconiqId: string;

    getResponseStatus(response: PayconiqStatus): PaymentStatus {
        if (response.status) {
            switch (response.status) {
                case 'AUTHORIZED':
                    return PaymentStatus.Pending;
                case 'PENDING':
                    return PaymentStatus.Created;

                case 'IDENTIFIED':
                    return PaymentStatus.Pending; // Code has been scanned!

                case 'AUTHORIZATION_FAILED':
                    return PaymentStatus.Failed;
                case 'EXPIRED':
                    return PaymentStatus.Failed;
                case 'FAILED':
                    return PaymentStatus.Failed;
                case 'CANCELLED':
                    return PaymentStatus.Failed;

                case 'SUCCEEDED':
                    return PaymentStatus.Succeeded;
            }
            return PaymentStatus.Pending; // default to pending
        }

        throw new SimpleError({
            code: '',
            message: 'Status missing in response',
        });
    }

    async getStatus(organization: Organization, payment: Payment): Promise<PaymentStatus> {
        const apiKey = organization.privateMeta.payconiqApiKey;
        if (!apiKey) {
            throw new SimpleError({
                code: '',
                message: 'Payconiq API key missing to check the status of the payment',
            });
        }

        const testMode =
            organization.privateMeta.useTestPayments ?? STAMHOOFD.environment !== 'production';
        const response = await PayconiqPayment.request<PayconiqStatus>(
            'GET',
            '/v3/payments/' + this.payconiqId,
            {},
            apiKey,
            testMode,
        );

        if (typeof response !== 'object' || response === null) {
            throw new SimpleError({
                code: '',
                message: 'Invalid Payconiq response',
            });
        }
        const status = this.getResponseStatus(response);

        // Check debtor
        if (
            'debtor' in response &&
            typeof response.debtor === 'object' &&
            response.debtor !== null
        ) {
            try {
                const name = response.debtor.name;
                const iban = response.debtor.iban;

                if (typeof iban === 'string') {
                    payment.iban = Formatter.iban(iban);
                }

                if (typeof name === 'string') {
                    payment.ibanName = name.substring(0, 128);

                    if (StringCompare.isFullCaps(payment.ibanName)) {
                        payment.ibanName = Formatter.capitalizeWords(
                            Formatter.removeDuplicateSpaces(payment.ibanName.toLowerCase()),
                        ).substring(0, 128);
                    }
                }
                await payment.save();
            } catch (error) {
                void reportException({
                    error,
                    boundary: 'backend.payconiq.save_iban',
                    logger,
                    body: 'Failed to save IBAN for Payconiq payment',
                    attributes: { errorType: errorDiagnostics(error).errorType },
                });
            }
        }

        // Check and save amount
        if (typeof response.amount === 'number' && status === PaymentStatus.Succeeded) {
            const amount = response.amount * 100; // Convert from integer with 2 decimal places to 4 places
            if (amount < payment.price) {
                // We do NOT allow lower prices
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Manual price change detected by Payconiq user. Failing the payment',
                });
                return PaymentStatus.Failed;
            }
        }

        return status;
    }

    async cancel(organization: Organization): Promise<boolean> {
        const apiKey = organization.privateMeta.payconiqApiKey;
        if (!apiKey) {
            throw new SimpleError({
                code: '',
                message: 'Payconiq API key missing to check the status of the payment',
            });
        }

        // Throws on failure
        try {
            await PayconiqPayment.request(
                'DELETE',
                '/v3/payments/' + this.payconiqId,
                {},
                apiKey,
                organization.privateMeta.useTestPayments ?? STAMHOOFD.environment !== 'production',
            );
            return true;
        } catch (error) {
            const { errorType, status: statusCode } = errorDiagnostics(error);
            void reportException({
                error,
                boundary: 'backend.payconiq.cancel',
                logger,
                body: 'Failed to cancel Payconiq payment',
                attributes: { errorType, statusCode },
            });
            return false;
        }
    }

    static async createTest(
        organization: Organization,
        payconiqAccount: PayconiqAccount,
    ): Promise<undefined | object> {
        const apiKey = payconiqAccount.apiKey;
        if (!apiKey) {
            return;
        }

        try {
            const response = await this.request(
                'POST',
                '/v3/payments',
                {
                    reference: 'test-' + new Date().getTime(), // 36 chars, max length is 35...
                    amount: 1,
                    currency: 'EUR',
                    callbackUrl: 'https://' + organization.getApiHost(),
                    description: 'Key validation test',
                },
                apiKey,
                organization.privateMeta.useTestPayments ?? STAMHOOFD.environment !== 'production',
            );
            return response;
        } catch (error) {
            const { errorType, status: statusCode } = errorDiagnostics(error);
            const body = 'Payconiq test payment failed';
            const attributes = { errorType, statusCode };
            const invalidKey =
                error instanceof TypeError && 'code' in error && error.code === 'ERR_INVALID_CHAR';
            if (invalidKey || statusCode === 401 || statusCode === 403) {
                logger.emit({ severityNumber: SeverityNumber.WARN, body, attributes });
            } else {
                void reportException({
                    // Report only messages we control; other errors can include request details.
                    error:
                        error instanceof PayconiqResponseError
                            ? error
                            : new Error('Payconiq test payment request failed'),
                    boundary: 'backend.payconiq.test_payment',
                    logger,
                    body,
                    attributes,
                });
            }
            return;
        }
    }

    static async createPayment(
        payment: Payment,
        organization: Organization,
        description: string,
        returnUrl?: string,
        callbackUrl?: string,
    ): Promise<{ paymentUrl: string; paymentQRCode: string }> {
        const apiKey = organization.privateMeta.payconiqApiKey;
        if (!apiKey) {
            throw new SimpleError({
                code: '',
                message: $t('%GP'),
            });
        }

        let response: PayconiqCheckout | undefined;
        try {
            response = await this.request<PayconiqCheckout>(
                'POST',
                '/v3/payments',
                {
                    reference: payment.id.replaceAll('-', ''), // 36 chars, max length is 35.... The actual id is also in the description
                    amount: Math.round(payment.price / 100), // 4 decimals to 2 decimals
                    currency: 'EUR',
                    callbackUrl:
                        callbackUrl ??
                        'https://' +
                            organization.getApiHost() +
                            '/v' +
                            Version +
                            '/payments/' +
                            encodeURIComponent(payment.id) +
                            '?exchange=true',
                    returnUrl,
                    description: Formatter.sepaPaymentSlug(description).substring(0, 140), // Lmimit to 140 chars
                },
                apiKey,
                organization.privateMeta.useTestPayments ?? STAMHOOFD.environment !== 'production',
            );
        } catch (error) {
            const { errorType, status: statusCode } = errorDiagnostics(error);
            void reportException({
                error,
                boundary: 'backend.payconiq.create_payment',
                logger,
                body: 'Failed to create Payconiq payment',
                attributes: { errorType, statusCode },
            });
            throw new SimpleError({
                code: 'payment_provider_unavailable',
                message: 'Failed to create Payconiq payment',
                human: $t(
                    'Betalen via {method} lukt momenteel niet. Kies een andere betaalmethode of probeer het later opnieuw.',
                    { method: PaymentMethodHelper.getName(PaymentMethod.Payconiq) },
                ),
            });
        }

        if (!response) throw new Error('Missing Payconiq checkout response');
        const payconiqPayment = new PayconiqPayment();
        payconiqPayment.paymentId = payment.id;
        payconiqPayment.payconiqId = response.paymentId;

        // Read link
        const paymentUrl = response._links.checkout.href;
        let paymentQRCode = response._links.qrcode.href;

        if (typeof paymentUrl !== 'string' || typeof paymentQRCode !== 'string') {
            void reportException({
                error: new Error('Unsupported Payconiq checkout response'),
                boundary: 'backend.payconiq.checkout',
                logger,
                body: 'Unsupported Payconiq response',
            });
            throw new SimpleError({
                code: '',
                message: $t('%GP'),
            });
        }

        try {
            // Grow QR-code in size
            const u = new URL(paymentQRCode);
            u.searchParams.set('s', 'L');
            paymentQRCode = u.toString();
        } catch (error) {
            void reportException({
                error,
                boundary: 'backend.payconiq.checkout',
                logger,
                body: 'Found unreadable payment QR Code',
            });
        }

        await payconiqPayment.save();

        return {
            paymentUrl,
            paymentQRCode,
        };
    }

    /**
     * Measure one Payconiq request through response headers, separately from
     * decoding the payment or updating its local record.
     */
    private static request<T extends object = object>(
        method: 'GET' | 'POST' | 'DELETE',
        path: string,
        data: object = {},
        auth: string | null = null,
        testMode: boolean,
    ): Promise<T | undefined> {
        return new Promise((resolve, reject) => {
            const jsonData = JSON.stringify(data);

            // Payconiq switches to Wero on 2025-10-19
            const isWero = testMode || Date.now() > new Date('2025-10-19T02:00:00+02:00').getTime();
            let hostname = !testMode ? 'api.payconiq.com' : 'api.ext.payconiq.com';
            if (isWero) {
                hostname = !testMode
                    ? 'merchant.api.bancontact.net'
                    : 'merchant.api.preprod.bancontact.net';
            }

            const headers: Record<string, string | number> = {
                'Content-Type': 'application/json; charset=utf-8',
                'Content-Length': Buffer.byteLength(jsonData),
            };

            if (auth) {
                headers['Authorization'] = 'Bearer ' + auth;
            }

            const finish = startPaymentProviderRequest('payconiq');
            const req = https.request(
                {
                    hostname: hostname,
                    path: path,
                    method: method,
                    headers: headers,
                    timeout: 10000,
                },
                (response: IncomingMessage) => {
                    finish?.(paymentProviderHttpOutcome(response.statusCode ?? 0));
                    const chunks: Buffer[] = [];

                    // The connection can still drop while the response is being received
                    response.on('error', reject);

                    response.on('data', (chunk: Buffer) => {
                        chunks.push(chunk);
                    });

                    response.on('end', () => {
                        try {
                            if (!response.statusCode) {
                                reject(new Error('Unexpected order of events'));
                                return;
                            }
                            const body = Buffer.concat(chunks).toString();

                            if (response.statusCode == 204) {
                                resolve(undefined);
                                return;
                            }

                            const failed = response.statusCode < 200 || response.statusCode >= 300;
                            if (failed) {
                                // Only log the text of Payconiq: errors can reach the customer
                                logger.emit({
                                    severityNumber: SeverityNumber.WARN,
                                    body: 'Payconiq request failed',
                                    attributes: {
                                        method,
                                        statusCode: response.statusCode,
                                        response: body.slice(0, 1000),
                                    },
                                });
                            }

                            let json: T;
                            try {
                                json = JSON.parse(body);
                            } catch {
                                // Parser errors can include the response body.
                                const message = failed
                                    ? 'Payconiq request failed'
                                    : 'Invalid JSON from Payconiq';
                                reject(new PayconiqResponseError(message, response.statusCode));
                                return;
                            }

                            if (failed) {
                                reject(
                                    new PayconiqResponseError(
                                        'Payconiq request failed',
                                        response.statusCode,
                                    ),
                                );
                                return;
                            }

                            resolve(json);
                        } catch (error) {
                            reject(error);
                        }
                    });
                },
            );

            // use its "timeout" event to abort the request
            req.on('timeout', () => {
                finish?.('timeout');
                req.abort();
            });

            req.on('error', (error) => {
                finish?.(paymentProviderTransportOutcome(error));
                reject(error);
            });

            req.write(jsonData);
            req.end();
        });
    }
}
