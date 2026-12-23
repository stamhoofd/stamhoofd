import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics, reportException, SimpleError } from '@stamhoofd/common-errors';
import type { Payment, User } from '@stamhoofd/models';
import type { Organization } from '@stamhoofd/models';
import { MolliePayment, MollieToken, Platform } from '@stamhoofd/models';
import type { PaymentCustomer } from '@stamhoofd/structures';
import {
    MollieOnboarding,
    MollieProfile,
    MollieProfileMode,
    MollieProfileStatus,
    MollieStatus,
    PaymentMethod,
    PaymentMethodHelper,
    PaymentProvider,
    PaymentStatus,
} from '@stamhoofd/structures';
import { MollieAccount } from '@stamhoofd/structures/MollieAccount.js';
import {
    PaymentMandate,
    PaymentMandateDetails,
    PaymentMandateStatus,
    PaymentMandateType,
} from '@stamhoofd/structures/PaymentMandate.js';
import { Formatter } from '@stamhoofd/utility';
import { DateTime } from 'luxon';
import { Client } from 'mollie-api-typescript';
import type { RequestOptions } from 'mollie-api-typescript/lib/sdks.js';
import { ClientError, ErrorResponse } from 'mollie-api-typescript/models/errors';
import type {
    ListMandateResponse,
    ListRefundResponseStatus,
    MandateResponse,
    PaymentResponse,
    RefundResponseStatus,
} from 'mollie-api-typescript/models';
import { Context } from '../helpers/Context.js';
import { mollieHttpClient } from '../helpers/mollieHttpClient.js';

const logger = logs.getLogger('@stamhoofd/backend');

/** Retry for a shorter time than the default of the SDK, because an administrator is waiting for the answer. */
const interactiveOptions: RequestOptions = {
    timeoutMs: 10_000,
    retries: {
        strategy: 'backoff',
        backoff: { initialInterval: 300, maxInterval: 1000, exponent: 2, maxElapsedTime: 1500 },
        retryConnectionErrors: true,
    },
};

export class MollieService {
    client: Client;
    sellingOrganization: Organization;
    createdAt: Date;
    missingScopes: string[];

    private constructor({
        sellingOrganization,
        accessToken,
        missingScopes,
    }: {
        sellingOrganization: Organization;
        accessToken: string;
        missingScopes: string[];
    }) {
        this.sellingOrganization = sellingOrganization;
        this.missingScopes = missingScopes;
        this.client = new Client({
            security: { advancedAccessToken: accessToken },
            testmode: this.testMode,
            httpClient: mollieHttpClient,
        });
        this.createdAt = new Date();
    }

    static #cachedServices: Map<string, MollieService> = new Map();

    /**
     * Cached instances can be used for maximum 30 seconds
     */
    isOutdated() {
        return this.createdAt.getTime() < Date.now() - 30_000;
    }

    static async create({ sellingOrganization }: { sellingOrganization: Organization }) {
        const cached = this.#cachedServices.get(sellingOrganization.id);
        if (cached && !cached.isOutdated()) {
            return cached;
        }
        const token = await MollieToken.getTokenFor(sellingOrganization.id);
        if (!token) {
            if (cached) {
                this.#cachedServices.delete(sellingOrganization.id);
            }
            return null;
        }
        const service = new MollieService({
            sellingOrganization,
            accessToken: await token.getAccessToken(),
            missingScopes: token.missingScopes,
        });
        this.#cachedServices.set(sellingOrganization.id, service);
        return service;
    }

    /**
     * Forget the cached service of an organization: its token was replaced.
     */
    static clearCache(organizationId: string) {
        this.#cachedServices.delete(organizationId);
    }

    /**
     * Submit the data we already know to Mollie when it still needs data.
     * @returns The status before submitting, or null when Mollie doesn't return it
     */
    async setupOnboarding(): Promise<MollieOnboarding | null> {
        const onboarding = await this.getOnboardingStatus();

        if (onboarding?.status === MollieStatus.NeedsData) {
            try {
                await this.client.onboarding.submit({
                    requestBody: {
                        organization: {
                            name: this.sellingOrganization.name,
                            address: {
                                streetAndNumber:
                                    this.sellingOrganization.address.street +
                                    ' ' +
                                    this.sellingOrganization.address.number,
                                postalCode: this.sellingOrganization.address.postalCode,
                                city: this.sellingOrganization.address.city,
                                country: this.sellingOrganization.address.country,
                            },
                            vatRegulation: 'shifted',
                        },
                        profile: {
                            name: this.sellingOrganization.name + ' via Stamhoofd',
                            description: $t('%x1'),
                            businessCategory: 'SOCIAL_ASSOCIATIONS',
                        },
                    },
                });
            } catch (error) {
                void reportException({
                    error,
                    boundary: 'backend.mollie.submit_onboarding',
                    logger,
                    body: 'Failed to submit Mollie onboarding data',
                    attributes: { errorType: errorDiagnostics(error).errorType },
                });
            }
        }
        return onboarding;
    }

    #verifiedCustomerIds: Set<string> = new Set();

    /**
     * Gets the customer id for a given payingOrganization or user.
     * If no customer exists, it will create a new mollie customer if customer (payment customer) is set as parameter
     */
    async getCustomerId({
        payingOrganization,
        user,
        customer,
    }: {
        payingOrganization: Organization | null;
        user: User | null;

        /**
         * Required to be able to create a new customer
         */
        customer?: PaymentCustomer;
    }): Promise<string | null> {
        if (!payingOrganization) {
            // Not yet supported for users
            return null;
        }

        if (this.sellingOrganization.id !== (await Platform.getShared()).membershipOrganizationId) {
            // Not yet supported
            return null;
        }

        if (payingOrganization.serverMeta.mollieCustomerId) {
            const customerId = payingOrganization.serverMeta.mollieCustomerId;
            if (this.#verifiedCustomerIds.has(customerId)) {
                return customerId;
            }

            // check still valid
            try {
                const c = await this.client.customers.get({ customerId });

                if ((c.mode === 'test') === this.testMode) {
                    this.#verifiedCustomerIds.add(customerId);
                    return customerId;
                }
            } catch (error) {
                const missingCustomer = error instanceof ClientError && error.statusCode === 404;
                if (missingCustomer) {
                    logger.emit({
                        severityNumber: SeverityNumber.WARN,
                        body: 'Failed to get Mollie customer',
                        attributes: { errorType: errorDiagnostics(error).errorType },
                    });
                } else {
                    void reportException({
                        error,
                        boundary: 'backend.mollie.get_customer',
                        logger,
                        body: 'Failed to get Mollie customer',
                        attributes: { errorType: errorDiagnostics(error).errorType },
                    });
                }
                // Customer is not valid anymore, we need to create a new one
            }
        }

        if (!customer) {
            // No existing customer exists
            // won't create a new one if customer is not set
            return null;
        }

        const mollieCustomer = await this.client.customers.create({
            entityCustomer: {
                name: payingOrganization.name,
                email: customer.email ?? undefined,
                metadata: {
                    organizationId: payingOrganization.id,
                    userId: user?.id,
                },
            },
        });

        const customerId = mollieCustomer.id;
        this.#verifiedCustomerIds.add(customerId);

        payingOrganization.serverMeta.mollieCustomerId = mollieCustomer.id;
        await payingOrganization.save();

        return customerId;
    }

    #cachedMandates: Map<string, PaymentMandate[]> = new Map();

    async getMandates({
        payingOrganization,
        user,
    }: {
        payingOrganization: Organization | null;
        user: User | null;
    }): Promise<PaymentMandate[]> {
        const customerId = await this.getCustomerId({ payingOrganization, user });
        if (!customerId) {
            return [];
        }

        const cached = this.#cachedMandates.get(customerId);
        if (cached) {
            // return cached;
        }

        // Poll mollie status
        // Mollie payment is required
        const mandates: PaymentMandate[] = [];

        try {
            const pages = await this.client.mandates.list({
                customerId,
                limit: 250,
            });

            for await (const page of pages) {
                for (const mandate of page.result.embedded.mandates) {
                    const paymentMandate = MollieService.mollieManateToStamhoofd({
                        mandate,
                        payingOrganization,
                        user,
                    });
                    if (paymentMandate) {
                        mandates.push(paymentMandate);
                    }
                }
            }
        } catch (error) {
            void reportException({
                error,
                boundary: 'backend.mollie.load_mandates',
                logger,
                body: 'Failed to load Mollie mandates',
                attributes: { errorType: errorDiagnostics(error).errorType },
            });
        }

        // todo: remove duplicate mandates?
        return mandates;
    }

    async deleteMandate({
        mandateId,
        payingOrganization,
        user,
    }: {
        mandateId: string;
        payingOrganization: Organization | null;
        user: User | null;
    }) {
        const customerId = await this.getCustomerId({ payingOrganization, user });
        if (!customerId) {
            return;
        }

        await this.client.mandates.revoke({
            mandateId,
            customerId,
        });
    }

    private static mollieManateToStamhoofd({
        mandate,
        payingOrganization,
        user,
    }: {
        mandate: MandateResponse | ListMandateResponse;
        payingOrganization: Organization | null;
        user: User | null;
    }): PaymentMandate | null {
        let type: PaymentMandateType;
        switch (mandate.method) {
            case 'creditcard': {
                type = PaymentMandateType.CreditCard;
                break;
            }

            case 'directdebit': {
                type = PaymentMandateType.DirectDebit;
                break;
            }

            default: {
                // Not supported
                return null;
            }
        }
        const details = mandate.details;
        return PaymentMandate.create({
            id: mandate.id,
            status: MollieService.mollieMandateStatusToStamhoofd(mandate),

            // Todo: support for user default mandates
            isDefault: mandate.id === payingOrganization?.serverMeta.mollieMandateId,

            createdAt: new Date(mandate.createdAt),

            provider: PaymentProvider.Mollie,

            type,

            details: PaymentMandateDetails.create({
                name:
                    ('consumerName' in details ? details.consumerName : details.cardHolder) ??
                    undefined,
                cardNumber:
                    'cardNumber' in details && details.cardNumber ? details.cardNumber : null,
                iban:
                    'consumerAccount' in details && details.consumerAccount
                        ? Formatter.iban(details.consumerAccount)
                        : null,
                bic:
                    'consumerBic' in details && details.consumerBic
                        ? details.consumerBic
                        : undefined,
                expiryDate:
                    'cardExpiryDate' in details && details.cardExpiryDate
                        ? DateTime.fromISO(details.cardExpiryDate, {
                              zone: Formatter.timezone,
                          }).toJSDate()
                        : null, // todo: parse date correctly in Brussels timezone!
                brand: 'cardLabel' in details && details.cardLabel ? details.cardLabel : null,
            }),
        });
    }

    private static mollieMandateStatusToStamhoofd(
        mandate: MandateResponse | ListMandateResponse,
    ): PaymentMandateStatus {
        switch (mandate.status) {
            case 'valid': {
                return PaymentMandateStatus.Valid;
            }
            case 'invalid': {
                return PaymentMandateStatus.Invalid;
            }
            case 'pending': {
                return PaymentMandateStatus.Pending;
            }
            default: {
                return PaymentMandateStatus.Pending;
            }
        }
    }

    static paymentMethodToMollie(method: PaymentMethod) {
        switch (method) {
            case PaymentMethod.Bancontact:
                return 'bancontact' as const;
            case PaymentMethod.CreditCard:
                return 'creditcard' as const;
            case PaymentMethod.DirectDebit:
                return 'directdebit' as const;
            case PaymentMethod.iDEAL:
                return 'ideal' as const;
            case PaymentMethod.Transfer:
                return 'banktransfer' as const;
        }

        return null;
    }

    /**
     * Null when the request failed, which is not the same as an account without profiles.
     */
    async getProfiles(): Promise<MollieProfile[] | null> {
        try {
            const pages = await this.client.profiles.list({ limit: 250 }, interactiveOptions);
            const profiles: MollieProfile[] = [];
            for await (const page of pages) {
                for (const profile of page.result.embedded.profiles) {
                    profiles.push(
                        MollieProfile.create({
                            ...profile,
                            mode:
                                profile.mode === 'live'
                                    ? MollieProfileMode.Live
                                    : MollieProfileMode.Test,
                            status:
                                profile.status === 'unverified'
                                    ? MollieProfileStatus.Unverified
                                    : profile.status === 'blocked'
                                      ? MollieProfileStatus.Blocked
                                      : MollieProfileStatus.Verified,
                        }),
                    );
                }
            }
            return profiles;
        } catch (error) {
            void reportException({
                error,
                boundary: 'backend.mollie.parse_profiles',
                logger,
                body: 'Failed to parse Mollie profiles',
                attributes: { errorType: errorDiagnostics(error).errorType },
            });
            return null;
        }
    }

    /**
     * Null when the request failed.
     */
    async getOnboardingStatus() {
        try {
            const response = await this.client.onboarding.get(undefined, interactiveOptions);
            return MollieOnboarding.create({
                canReceivePayments: !!response.canReceivePayments,
                canReceiveSettlements: !!response.canReceiveSettlements,
                status:
                    response.status === 'needs-data'
                        ? MollieStatus.NeedsData
                        : response.status === 'in-review'
                          ? MollieStatus.InReview
                          : MollieStatus.Completed,
                missingScopes: this.missingScopes,
            });
        } catch (error) {
            void reportException({
                error,
                boundary: 'backend.mollie.get_onboarding_status',
                logger,
                body: 'Failed to request Mollie onboarding status',
                attributes: { errorType: errorDiagnostics(error).errorType },
            });
            return null;
        }
    }

    /**
     * Details of the connected account. An account that was connected before we asked for balances has no IBAN or balance.
     */
    async getAccount(): Promise<MollieAccount | null> {
        try {
            const [organization, balance] = await Promise.all([
                this.client.organizations.getCurrent(undefined, interactiveOptions),
                this.missingScopes.includes('balances.read')
                    ? null
                    : this.client.balances.getPrimary(undefined, interactiveOptions),
            ]);
            const iban = balance?.transferDestination?.bankAccount;
            // Euros to 4 decimals
            const toUnits = (value: string) => Math.round(parseFloat(value) * 100) * 100;

            return MollieAccount.create({
                id: organization.id,
                name: organization.name,
                iban: iban ? Formatter.iban(iban) : null,
                waitingAmount:
                    balance?.currency === 'EUR'
                        ? toUnits(balance.availableAmount.value) +
                          toUnits(balance.pendingAmount.value)
                        : null,
            });
        } catch (error) {
            void reportException({
                error,
                boundary: 'backend.mollie.get_account',
                logger,
                body: 'Failed to request Mollie account',
                attributes: { errorType: errorDiagnostics(error).errorType },
            });
            return null;
        }
    }

    async getProfileId(website?: string): Promise<string | undefined> {
        if (this.sellingOrganization.privateMeta.mollieProfile?.id) {
            return this.sellingOrganization.privateMeta.mollieProfile.id;
        }

        try {
            const pages = await this.client.profiles.list({ limit: 250 });

            let firstProfileId: string | undefined;
            let stamhoofdProfileId: string | undefined;

            for await (const page of pages) {
                for (const profile of page.result.embedded.profiles) {
                    firstProfileId ??= profile.id;
                    if (website && profile.website.toLowerCase().includes(website)) {
                        return profile.id;
                    }
                    if (!stamhoofdProfileId && profile.name.toLowerCase().includes('stamhoofd')) {
                        stamhoofdProfileId = profile.id;
                    }
                }
            }

            return stamhoofdProfileId ?? firstProfileId;
        } catch (error) {
            void reportException({
                error,
                boundary: 'backend.mollie.get_profile_id',
                logger,
                body: 'Failed to request Mollie profile ID',
                attributes: { errorType: errorDiagnostics(error).errorType },
            });
            return undefined;
        }
    }

    get locale() {
        const preferredLocale = Context.i18n.locale.replace('-', '_');
        return [
            'en_US',
            'en_GB',
            'nl_NL',
            'nl_BE',
            'fr_FR',
            'fr_BE',
            'de_DE',
            'de_AT',
            'de_CH',
            'es_ES',
            'ca_ES',
            'pt_PT',
            'it_IT',
            'nb_NO',
            'sv_SE',
            'fi_FI',
            'da_DK',
            'is_IS',
            'hu_HU',
            'pl_PL',
            'lv_LV',
            'lt_LT',
        ].includes(preferredLocale)
            ? (preferredLocale as any)
            : null;
    }

    get testMode() {
        return (
            this.sellingOrganization.privateMeta.useTestPayments ??
            STAMHOOFD.environment !== 'production'
        );
    }

    static async createPayment({
        sellingOrganization,
        payment,
        mandate,
        redirectUrl,
        webhookUrl,
        cancelUrl,
        description,
        metadata,
        payingOrganization,
        user,
        customer,
    }: {
        payment: Payment;
        mandate: PaymentMandate | null;
        redirectUrl: string;
        cancelUrl: string;
        webhookUrl: string;
        description: string;
        metadata: { [key: string]: string | undefined };
        sellingOrganization: Organization;
        payingOrganization: Organization | null;
        user: User | null;
        customer: PaymentCustomer;
    }): Promise<{ paymentUrl: string | null }> {
        const mollieService = await MollieService.create({ sellingOrganization });
        const profileId = await mollieService?.getProfileId();
        const method = MollieService.paymentMethodToMollie(payment.method);

        if (!mollieService || !profileId || !method) {
            throw new SimpleError({
                code: '',
                message: $t('%w3', { method: PaymentMethodHelper.getName(payment.method) }),
            });
        }

        const customerId =
            (await mollieService.getCustomerId({
                payingOrganization: payingOrganization ?? null,
                user,
                customer,
            })) ?? undefined;

        const data: Parameters<typeof mollieService.client.payments.create>[0] = {
            paymentRequest: {
                amount: {
                    currency: 'EUR',
                    value: (Math.round(payment.price / 100) / 100).toFixed(2),
                },
                method,
                mandateId: mandate?.id,
                sequenceType: mandate ? 'recurring' : payment.createMandate ? 'first' : 'oneoff',
                customerId,
                profileId,
                description,
                redirectUrl,
                cancelUrl,
                webhookUrl,
                metadata: {
                    paymentId: payment.id,
                    ...metadata,
                },
                locale: mollieService.locale,
            },
        };
        const molliePayment = await mollieService.client.payments.create(data);

        const paymentUrl = MollieService.getCheckoutUrl(molliePayment);

        // Save payment
        const dbPayment = new MolliePayment();
        dbPayment.paymentId = payment.id;
        dbPayment.mollieId = molliePayment.id;
        await dbPayment.save();

        const { status } = await mollieService.getStatusFor(molliePayment, payment, false);
        payment.status = status;

        return {
            paymentUrl: paymentUrl,
        };
    }

    static getCheckoutUrl(molliePayment: PaymentResponse): string | null {
        return molliePayment.links.checkout?.href ?? null;
    }

    static async saveChargeInfo(mollieData: PaymentResponse, payment: Payment) {
        try {
            const details = mollieData.details;
            if (details) {
                if ('consumerName' in details && details.consumerName) {
                    payment.ibanName = details.consumerName;
                }
                if ('consumerAccount' in details && details.consumerAccount) {
                    payment.iban = details.consumerAccount;
                }
                if ('cardHolder' in details && details.cardHolder) {
                    payment.ibanName = details.cardHolder;
                }
                if ('cardNumber' in details && details.cardNumber) {
                    payment.iban = '•••• ' + details.cardNumber;
                }

                payment.mandateId = mollieData.mandateId ?? null;
                await payment.save();
            }
        } catch (error) {
            void reportException({
                error,
                boundary: 'backend.payment.process_mollie_charge',
                logger,
                body: 'Failed processing Mollie charge',
                attributes: { errorType: errorDiagnostics(error).errorType },
            });
        }
    }

    async getStatusFor(
        mollieData: PaymentResponse,
        payment: Payment,
        cancel = false,
    ): Promise<{ status: PaymentStatus }> {
        await MollieService.saveChargeInfo(mollieData, payment);

        if (mollieData.status === 'paid') {
            return {
                status: PaymentStatus.Succeeded,
            };
        } else if (mollieData.status === 'failed') {
            return {
                status: PaymentStatus.Failed,
            };
        } else if (mollieData.status === 'expired') {
            return {
                status: PaymentStatus.Failed,
            };
        } else if (mollieData.status === 'canceled') {
            return {
                status: PaymentStatus.Failed,
            };
        }

        // Pending payments should be cancellable
        if (cancel && mollieData.isCancelable) {
            // Try to cancel
            try {
                const newData = await this.client.payments.cancel({
                    paymentId: mollieData.id,
                });
                return await this.getStatusFor(newData, payment, false);
            } catch (error) {
                const rejected = MollieService.getApiErrorDetail(error) !== null;
                if (rejected) {
                    logger.emit({
                        severityNumber: SeverityNumber.WARN,
                        body: 'Failed to cancel Mollie payment',
                        attributes: { errorType: errorDiagnostics(error).errorType },
                    });
                } else {
                    void reportException({
                        error,
                        boundary: 'backend.payment.cancel_mollie',
                        logger,
                        body: 'Failed to cancel Mollie payment',
                        attributes: { errorType: errorDiagnostics(error).errorType },
                    });
                }
            }
        } else if (cancel) {
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Cannot cancel Mollie payment',
            });
        }

        if (mollieData.status === 'open') {
            // Nothink happend yet
            return {
                status: PaymentStatus.Created,
            };
        }

        return {
            status: PaymentStatus.Pending,
        };
    }

    /**
     * Create a refund at Mollie for a payment that was paid via Mollie.
     * The amount is a (positive) price in the internal format (per ten thousand).
     * Provider errors (e.g. amount higher than the refundable remainder, insufficient balance)
     * are converted to SimpleErrors that can be shown to the user.
     */
    /**
     * Map a Mollie refund status to a payment status. A refund only succeeds once Mollie
     * reports it as refunded: before that it can still fail or be canceled.
     */
    static refundStatusToPaymentStatus(
        status: RefundResponseStatus | ListRefundResponseStatus,
    ): PaymentStatus {
        switch (status) {
            case 'refunded':
                return PaymentStatus.Succeeded;
            case 'failed':
            case 'canceled':
                return PaymentStatus.Failed;
            default:
                // queued, pending, processing
                return PaymentStatus.Pending;
        }
    }

    async createRefund({
        payment,
        amount,
        description,
        metadata,
    }: {
        payment: Payment;
        amount: number;
        description: string;
        metadata?: { [key: string]: string | undefined };
    }): Promise<{ mollieRefundId: string; createdAt: Date; status: PaymentStatus }> {
        const molliePayment = await MolliePayment.select()
            .where('paymentId', payment.id)
            .first(false);
        if (!molliePayment) {
            throw new SimpleError({
                code: 'refund_not_supported',
                message: 'Mollie payment not found for payment ' + payment.id,
                human: $t('%Za1'),
            });
        }

        const data: Parameters<typeof this.client.refunds.create>[0] = {
            paymentId: molliePayment.mollieId,
            refundRequest: {
                amount: {
                    currency: 'EUR',
                    value: (Math.round(amount / 100) / 100).toFixed(2),
                },
                description,
                metadata: metadata ?? null,
            },
        };

        let refund: Awaited<ReturnType<typeof this.client.refunds.create>>;
        try {
            refund = await this.client.refunds.create(data);
        } catch (e) {
            const detail = MollieService.getApiErrorDetail(e);

            if (detail !== null) {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Mollie refused to create the refund',
                    attributes: { errorType: errorDiagnostics(e).errorType },
                });

                // E.g. the amount is higher than the remaining refundable amount, the payment
                // was already (fully) refunded, or there is not enough balance available
                throw new SimpleError({
                    code: 'refund_failed',
                    message: 'Mollie refused to create the refund: ' + detail,
                    human: $t('%ZZx', { message: detail }),
                    statusCode: 400,
                });
            }
            // The SDK exception can contain provider response data.
            const { status } = errorDiagnostics(e);
            throw new Error(
                status === undefined
                    ? 'Failed to create Mollie refund'
                    : `Failed to create Mollie refund (HTTP ${status})`,
                { cause: e },
            );
        }

        return {
            mollieRefundId: refund.id,
            createdAt: new Date(refund.createdAt),
            status: MollieService.refundStatusToPaymentStatus(refund.status),
        };
    }

    /**
     * The human-readable detail of a Mollie API error response, or null if the error is not a
     * Mollie 4xx refusal. The SDK only parses an ErrorResponse for the status codes an operation
     * declares; other 4xx responses (e.g. 401 for a revoked token) throw a generic ClientError
     * with the raw body.
     */
    private static getApiErrorDetail(e: unknown): string | null {
        if (e instanceof ErrorResponse) {
            return e.detail;
        }
        if (e instanceof ClientError && e.statusCode >= 400 && e.statusCode < 500) {
            try {
                const body = JSON.parse(e.body) as { detail?: unknown; title?: unknown };
                if (typeof body.detail === 'string') {
                    return body.detail;
                }
                if (typeof body.title === 'string') {
                    return body.title;
                }
            } catch {
                // Not a JSON body
            }
            return e.message;
        }
        return null;
    }

    async getStatus(payment: Payment, cancel = false) {
        const molliePayment = await MolliePayment.select()
            .where('paymentId', payment.id)
            .first(false);
        if (!molliePayment) {
            throw new Error('Mollie Payment not found for payment ' + payment.id);
        }

        const mollieData = await this.client.payments.get({
            paymentId: molliePayment.mollieId,
        });

        return this.getStatusFor(mollieData, payment, cancel);
    }

    /**
     * Get the status of a refund payment (type Refund). The linked MolliePayment row contains the
     * Mollie refund id (re_...), while the source payment's row contains the Mollie payment id
     * (tr_...) that is needed to address the refund in the Mollie API.
     */
    async getRefundStatus(refundPayment: Payment): Promise<{ status: PaymentStatus }> {
        const mollieRefund = await MolliePayment.select()
            .where('paymentId', refundPayment.id)
            .first(false);
        if (!mollieRefund) {
            throw new Error('Mollie refund not found for payment ' + refundPayment.id);
        }

        if (!refundPayment.reversingPaymentId) {
            throw new Error(
                'Refund payment ' + refundPayment.id + ' is missing a reversing payment id',
            );
        }

        const sourceMolliePayment = await MolliePayment.select()
            .where('paymentId', refundPayment.reversingPaymentId)
            .first(false);
        if (!sourceMolliePayment) {
            throw new Error(
                'Mollie payment not found for source payment ' + refundPayment.reversingPaymentId,
            );
        }

        const refund = await this.client.refunds.get({
            refundId: mollieRefund.mollieId,
            paymentId: sourceMolliePayment.mollieId,
        });

        return {
            status: MollieService.refundStatusToPaymentStatus(refund.status),
        };
    }
}
