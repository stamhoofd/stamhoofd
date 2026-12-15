import { logs, SeverityNumber } from '@opentelemetry/api';
import { column } from '@stamhoofd/node-database';
import { errorDiagnostics, reportException, SimpleError } from '@stamhoofd/common-errors';
import { QueryableModel } from '@stamhoofd/node-sql';
import type { PayconiqAccount } from '@stamhoofd/structures';
import { PaymentStatus, Version } from '@stamhoofd/structures';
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
                void reportException('backend.payconiq.save_iban', error);
                logger.emit({
                    severityNumber: SeverityNumber.ERROR,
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
            void reportException('backend.payconiq.cancel', error);
            logger.emit({
                severityNumber: SeverityNumber.ERROR,
                body: 'Failed to cancel Payconiq payment',
                attributes: { errorType: errorDiagnostics(error).errorType },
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
        } catch (e) {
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

        const response = await this.request<PayconiqCheckout>(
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

        if (!response) throw new Error('Missing Payconiq checkout response');
        const payconiqPayment = new PayconiqPayment();
        payconiqPayment.paymentId = payment.id;
        payconiqPayment.payconiqId = response.paymentId;

        // Read link
        const paymentUrl = response._links.checkout.href;
        let paymentQRCode = response._links.qrcode.href;

        if (typeof paymentUrl !== 'string' || typeof paymentQRCode !== 'string') {
            void reportException(
                'backend.payconiq.checkout',
                new Error('Unsupported Payconiq checkout response'),
            );
            logger.emit({
                severityNumber: SeverityNumber.ERROR,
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
            void reportException('backend.payconiq.checkout', error);
            logger.emit({
                severityNumber: SeverityNumber.ERROR,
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

                            let json: T;
                            try {
                                json = JSON.parse(body);
                            } catch (error) {
                                logger.emit({
                                    severityNumber: SeverityNumber.ERROR,
                                    body: 'Invalid JSON from Payconiq',
                                    attributes: {
                                        errorType: errorDiagnostics(error).errorType,
                                        statusCode: response.statusCode,
                                    },
                                });

                                // invalid json
                                if (response.statusCode < 200 || response.statusCode >= 300) {
                                    if (body.length == 0) {
                                        reject(new Error('Status ' + response.statusCode));
                                        return;
                                    }
                                    reject(new Error(body));
                                    return;
                                } else {
                                    // something wrong: throw parse error
                                    reject(error);
                                    return;
                                }
                            }

                            if (response.statusCode < 200 || response.statusCode >= 300) {
                                logger.emit({
                                    severityNumber: SeverityNumber.ERROR,
                                    body: 'Payconiq request failed',
                                    attributes: { statusCode: response.statusCode },
                                });
                                reject(
                                    new Error(response.statusCode + ' ' + response.statusMessage),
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
                logger.emit({
                    severityNumber: SeverityNumber.ERROR,
                    body: 'Payconiq connection failed',
                    attributes: { errorType: errorDiagnostics(error).errorType },
                });
                reject(error);
            });

            req.write(jsonData);
            req.end();
        });
    }
}
