import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportException } from '@stamhoofd/common-errors';
import { registerCron } from '@stamhoofd/crons';
import { Organization, Payment, STPackage, Webshop } from '@stamhoofd/models';
import { SQL } from '@stamhoofd/node-sql';
import { PaymentMethod, PaymentProvider, PaymentStatus } from '@stamhoofd/structures';
import { OrganizationDNSService } from './services/OrganizationDNSService.js';
import { PaymentService } from './services/PaymentService.js';
import { RegistrationService } from './services/RegistrationService.js';
import { STPackageService } from './services/STPackageService.js';

const logger = logs.getLogger('@stamhoofd/backend');

let lastDNSCheck: Date | null = null;
let lastDNSId = '';
async function checkDNS() {
    if (STAMHOOFD.environment === 'development') {
        return;
    }

    // Wait 6 hours between every complete check
    if (lastDNSCheck && lastDNSCheck > new Date(new Date().getTime() - 6 * 60 * 60 * 1000)) {
        logger.emit({
            severityNumber: SeverityNumber.DEBUG,
            body: 'Skipping organization DNS check',
        });
        return;
    }

    const organizations = await Organization.where(
        { id: { sign: '>', value: lastDNSId } },
        {
            limit: 50,
            sort: ['id'],
        },
    );

    if (organizations.length == 0) {
        // Wait an half hour before starting again
        lastDNSId = '';
        lastDNSCheck = new Date();
        return;
    }

    logger.emit({ severityNumber: SeverityNumber.DEBUG, body: 'Checking DNS' });

    for (const organization of organizations) {
        try {
            await OrganizationDNSService.updateDNSRecords(organization);
        } catch (e) {
            void reportException('backend.dns.check_organization', e);
            logger.emit({
                body: 'Failed to check organization DNS records',
                severityNumber: SeverityNumber.ERROR,
            });
        }
    }

    lastDNSId = organizations[organizations.length - 1].id;
}

let lastExpirationCheck: Date | null = null;
async function checkExpirationEmails() {
    if (STAMHOOFD.environment === 'development') {
        return;
    }

    // Wait 1 hour between every complete check
    if (
        lastExpirationCheck &&
        lastExpirationCheck > new Date(new Date().getTime() - 1 * 60 * 60 * 1000)
    ) {
        logger.emit({
            severityNumber: SeverityNumber.DEBUG,
            body: 'Skipping package expiration email check',
        });
        return;
    }

    // Get all packages that expire between now and 31 days
    const packages = await STPackage.where({
        validUntil: [
            { sign: '!=', value: null },
            { sign: '>', value: new Date() },
            { sign: '<', value: new Date(Date.now() + 1000 * 60 * 60 * 24 * 31) },
        ],
        validAt: [{ sign: '!=', value: null }],
        emailCount: 0,
    });

    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Sending expiration emails' });

    for (const pack of packages) {
        await STPackageService.sendExpiryEmail(pack);
    }
    lastExpirationCheck = new Date();
}

let lastWebshopDNSCheck: Date | null = null;
let lastWebshopDNSId = '';
async function checkWebshopDNS() {
    if (STAMHOOFD.environment === 'development') {
        return;
    }

    // Wait 6 hours between every complete check
    if (
        lastWebshopDNSCheck &&
        lastWebshopDNSCheck > new Date(new Date().getTime() - 6 * 60 * 60 * 1000)
    ) {
        logger.emit({ severityNumber: SeverityNumber.DEBUG, body: 'Skipping webshop DNS check' });
        return;
    }

    const webshops = await Webshop.where(
        {
            id: { sign: '>', value: lastWebshopDNSId },
            domain: { sign: '!=', value: null },
        },
        {
            limit: 10,
            sort: ['id'],
        },
    );

    if (webshops.length == 0) {
        // Wait an half hour before starting again
        lastWebshopDNSId = '';
        lastWebshopDNSCheck = new Date();
        return;
    }

    logger.emit({ severityNumber: SeverityNumber.DEBUG, body: 'Checking webshop DNS' });

    for (const webshop of webshops) {
        await webshop.updateDNSRecords();
    }

    lastWebshopDNSId = webshops[webshops.length - 1].id;
}

// 11 min - 2 hours
async function checkPayments(): Promise<void> {
    let timeout = 60 * 1000 * 11;
    const methods = [
        PaymentMethod.Bancontact,
        PaymentMethod.iDEAL,
        PaymentMethod.Payconiq,
        PaymentMethod.CreditCard,
    ];

    if (STAMHOOFD.environment === 'development') {
        // For Mollie, webhooks won't work, so we poll in the backend
        timeout = 0;
    }

    const timeout2 = 60 * 1000 * 60 * 2;

    // TODO: only select the ID + organizationId
    const payments = await Payment.select()
        .where(
            SQL.where('method', methods)
                .and('status', [PaymentStatus.Created, PaymentStatus.Pending])
                .and('createdAt', '<', new Date(new Date().getTime() - timeout))
                .and('createdAt', '>', new Date(new Date().getTime() - timeout2)),
        )
        // For payconiq payments, we have a shorter timeout of 1 minute if they are still in the 'created' state (not scanned)
        .orWhere(
            SQL.where('method', [PaymentMethod.Payconiq])
                .and('status', [PaymentStatus.Created])
                .and('createdAt', '<', new Date(new Date().getTime() - 60 * 1000))
                .and('createdAt', '>', new Date(new Date().getTime() - timeout2)),
        )
        .orderBy('createdAt', 'ASC')
        .limit(500)
        .fetch();
    if (payments.length) {
        logger.emit({
            severityNumber: SeverityNumber.DEBUG,
            body: 'Checking pending payments',
            attributes: { paymentsCount: payments.length },
        });
        await doCheckPayments(payments);
    }
}

// 2 hours - 3 days
async function checkOldPayments(): Promise<void> {
    if (STAMHOOFD.environment === 'development') {
        // return;
    }

    const timeout = 60 * 1000 * 60 * 2;
    const timeout2 = 60 * 1000 * 60 * 24 * 3;

    // TODO: only select the ID + organizationId
    const payments = await Payment.select()
        .where(
            SQL.where('method', [
                PaymentMethod.Bancontact,
                PaymentMethod.iDEAL,
                PaymentMethod.Payconiq,
                PaymentMethod.CreditCard,
            ])
                .and('status', [PaymentStatus.Created, PaymentStatus.Pending])
                .and('createdAt', '<', new Date(new Date().getTime() - timeout))
                .and('createdAt', '>', new Date(new Date().getTime() - timeout2)),
        )
        .orderBy('createdAt', 'ASC')
        .limit(500)
        .fetch();

    if (payments.length) {
        logger.emit({
            severityNumber: SeverityNumber.DEBUG,
            body: 'Checking old pending payments',
            attributes: { paymentsCount: payments.length },
        });
        await doCheckPayments(payments);
    }
}

// 5 days - 10 days
async function checkOldDirectDebitPayments(): Promise<void> {
    let timeout = 60 * 1000 * 60 * 24 * 5;

    if (STAMHOOFD.environment === 'development') {
        // For Mollie, webhooks won't work, so we poll in the backend
        timeout = 0;
    }

    // TODO: only select the ID + organizationId
    const payments = await Payment.select()
        .where(
            SQL.where('method', [PaymentMethod.DirectDebit])
                .and('status', [PaymentStatus.Created, PaymentStatus.Pending])
                .and('createdAt', '<', new Date(new Date().getTime() - timeout)),
        )
        .orderBy('createdAt', 'ASC')
        .limit(500)
        .fetch();

    if (payments.length) {
        logger.emit({
            severityNumber: SeverityNumber.DEBUG,
            body: 'Checking old direct debit pending payments',
            attributes: { paymentsCount: payments.length },
        });
        await doCheckPayments(payments);
    }
}

/** Finish the selected batch even if an individual provider check fails. */
async function doCheckPayments(payments: Payment[]): Promise<void> {
    for (const payment of payments) {
        try {
            if (payment.organizationId) {
                const organization = await Organization.getByID(payment.organizationId);
                if (organization) {
                    await PaymentService.pollStatus(payment.id, organization);
                    continue;
                }
            } else {
                // deprecated
            }

            // Check expired
            if (PaymentService.isManualExpired(payment.status, payment)) {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Could not resolve handler for expired payment, marking as failed',
                });
                payment.status = PaymentStatus.Failed;
                await payment.save();
            }
        } catch (e) {
            void reportException('backend.payment.check_pending', e);
            logger.emit({
                body: 'Failed to check pending payment',
                severityNumber: SeverityNumber.ERROR,
            });
        }
    }
}

let didCheckBuckaroo = false;
let lastBuckarooId = '';

// Time to start checking (needs to be consistent to avoid weird jumps)
const startBuckarooDate = new Date(new Date().getTime() - 60 * 1000 * 60 * 24 * 7 * 4);

// Keep checking pending paymetns for 3 days
async function checkFailedBuckarooPayments() {
    if (STAMHOOFD.environment !== 'production') {
        return;
    }

    if (didCheckBuckaroo) {
        return;
    }

    logger.emit({
        severityNumber: SeverityNumber.DEBUG,
        body: 'Checking failed Buckaroo payments',
    });

    // TODO: only select the ID + organizationId
    const payments = await Payment.where(
        {
            status: {
                sign: 'IN',
                value: [PaymentStatus.Failed],
            },
            provider: PaymentProvider.Buckaroo,

            // Only check payments of last 4 weeks
            createdAt: {
                sign: '>',
                value: startBuckarooDate,
            },
            id: {
                sign: '>',
                value: lastBuckarooId,
            },
        },
        {
            limit: 100,

            // Sort by ID
            sort: [
                {
                    column: 'id',
                    direction: 'ASC',
                },
            ],
        },
    );

    logger.emit({
        severityNumber: SeverityNumber.DEBUG,
        body: 'Checking failed payments',
        attributes: { paymentsCount: payments.length },
    });

    for (const payment of payments) {
        try {
            if (payment.organizationId) {
                const organization = await Organization.getByID(payment.organizationId);
                if (organization) {
                    await PaymentService.pollStatus(payment.id, organization);
                    continue;
                }
            }
        } catch (e) {
            void reportException('backend.payment.refresh_buckaroo', e);
            logger.emit({
                body: 'Failed to refresh Buckaroo payment status',
                severityNumber: SeverityNumber.ERROR,
            });
        }
    }

    if (payments.length === 0) {
        didCheckBuckaroo = true;
        lastBuckarooId = '';
    } else {
        lastBuckarooId = payments[payments.length - 1].id;
    }
}

// Unreserve reserved registrations
async function checkReservedUntil(): Promise<void> {
    if (STAMHOOFD.environment !== 'development') {
        logger.emit({
            severityNumber: SeverityNumber.DEBUG,
            body: 'Checking for expired registration reservations',
        });
    }

    await RegistrationService.freeExpiredReservations();
}

registerCron('checkExpirationEmails', checkExpirationEmails);
registerCron('checkReservedUntil', checkReservedUntil, { trackObligation: true });
registerCron('checkDNS', checkDNS);
registerCron('checkWebshopDNS', checkWebshopDNS);
registerCron('checkPayments', checkPayments, { trackObligation: true });
registerCron('checkOldPayments', checkOldPayments, { trackObligation: true });
registerCron('checkOldDirectDebitPayments', checkOldDirectDebitPayments, { trackObligation: true });

// Register other crons
import './crons/index.js';
