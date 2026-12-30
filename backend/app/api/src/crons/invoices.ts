import { WorkerMetrics } from '@stamhoofd/node-application/worker-metrics';
import { logs, SeverityNumber } from '@opentelemetry/api';
import { isSimpleError, isSimpleErrors, reportException } from '@stamhoofd/common-errors';
import type { CronJobResult } from '@stamhoofd/crons';
import { registerTenantCron } from './helpers/registerTenantCron.js';
import type { Invoice } from '@stamhoofd/models';
import { BalanceItemPayment, Organization, Payment } from '@stamhoofd/models';
import { CreditMutation } from '@stamhoofd/models/models/CreditMutation.js';
import type { SQLSelect } from '@stamhoofd/node-sql';
import { SQL } from '@stamhoofd/node-sql';
import { sendEmailTemplate } from '../helpers/EmailBuilder.js';
import {
    BalanceItemType,
    EmailTemplateType,
    InvoiceStruct,
    PaymentMethod,
    PaymentStatus,
    Replacement,
} from '@stamhoofd/structures';
import { Formatter, Sorter } from '@stamhoofd/utility';
import { AuthenticatedStructures } from '../helpers/AuthenticatedStructures.js';
import { CreditUsageService } from '../services/CreditUsageService.js';
import { InvoiceService } from '../services/InvoiceService.js';
import { ProFormaInvoiceService } from '../services/ProFormaInvoiceService.js';
import { WebmasterReport } from '../helpers/WebmasterReport.js';
import { useSavedIterator } from './helpers/useSavedIterator.js';
import { OrganizationAdminService } from '../services/OrganizationAdminService.js';

const logger = logs.getLogger('@stamhoofd/backend');

const invoiceWorker = new WorkerMetrics('invoice_create');
registerTenantCron('invoices', invoices, { trackObligation: true });

const iterator = useSavedIterator(
    () => {
        return Organization.select();
    },
    { limit: 10, maxQueries: 5 },
);

const bootAt = new Date();

/** A pass completes when the saved iterator exhausts the organization scan, once a day. */
async function invoices(): Promise<CronJobResult> {
    if (STAMHOOFD.environment !== 'development') {
        // Do not run within 5 hours after boot
        if (bootAt.getTime() > new Date().getTime() - 1000 * 60 * 60 * 5) {
            return 'startup_grace';
        }

        if (Formatter.luxon(iterator.lastFullRun).hasSame(Formatter.luxon(), 'day')) {
            return 'already_completed';
        }
    }

    // A problem in one invoice usually repeats in every invoice of this run: one email for all of
    // them
    const previousFullRun = iterator.lastFullRun;
    await WebmasterReport.group('Aanmaken facturen', async () => {
        for await (const organization of iterator.iterate()) {
            if (!organization.meta.invoicesEnabled) {
                continue;
            }

            await createInvoicesFor(organization, { previousRun: previousFullRun });
        }
    });
    if (iterator.lastFullRun === previousFullRun) {
        return 'incomplete';
    }
}

/** Payments of one paying organization that are fetched for a single run. */
const MAX_PAYMENTS_PER_PAYER = 5_000;

/**
 * Payments of at least this amount (or refunds of it) are invoiced the day after they were paid,
 * unless they were paid with AccountDeductions. Other payments wait for the monthly invoice, except
 * refunds of a payment that is invoiced earlier, and the other payments of those refunds.
 */
const DAILY_INVOICE_MINIMUM = 5_0000;

/**
 * From this day on, all payments of the previous month are invoiced. Belgian VAT rules require
 * the invoice by the 15th of the next month.
 *
 * The AccountDeductions payments of the application fees of a UTC day are created by the daily
 * stripe-invoices cron, after the nightly settlement sync stored the fees. Because a UTC day ends
 * after the Brussels day, the last payments of the previous month are created on the 2nd. The extra
 * days leave room for a failed sync or a deploy. Fees stored later than that (after several failed
 * syncs, or fees without a payer that wait ORPHANED_FEE_DELAY_DAYS) get a separate invoice.
 */
export const MONTHLY_INVOICE_DAY = 5;

/**
 * An invoice of at most this amount (a few cents of application fees) waits until its oldest
 * payment is NEGLIGIBLE_INVOICE_DELAY_MONTHS old on a monthly invoice day, so more payments can
 * join it.
 */
const NEGLIGIBLE_INVOICE_AMOUNT = 200;
const NEGLIGIBLE_INVOICE_DELAY_MONTHS = 3;

function getInvoiceCutoffs(now: Date) {
    const today = Formatter.luxon(now).startOf('day');
    const month = today.startOf('month');
    const monthly = today.day >= MONTHLY_INVOICE_DAY ? month : month.minus({ months: 1 });

    // Only moves on the monthly invoice day, so a negligible invoice is made together with the
    // other monthly invoices instead of on a random day
    const lastMonthlyInvoiceDay = monthly.plus({ days: MONTHLY_INVOICE_DAY - 1 });
    const negligible = lastMonthlyInvoiceDay.minus({ months: NEGLIGIBLE_INVOICE_DELAY_MONTHS });

    return {
        /** Payments paid before this date are invoiced when they qualify for a daily invoice */
        daily: today.toJSDate(),
        /** All payments paid before this date are invoiced */
        monthly: monthly.toJSDate(),
        /** Negligible invoices are made when a payment was paid before this date */
        negligible: negligible.toJSDate(),
        lastMonthlyInvoiceDay: lastMonthlyInvoiceDay.toJSDate(),
    };
}

/** Payments with the same id are combined on one invoice. */
function getInvoiceGroupId(payment: Payment) {
    return JSON.stringify({
        // Grouping by payingOrganizationId avoid privacy issues and data leaks
        payingOrganizationId: payment.payingOrganizationId ?? null,
        vatNumber: Formatter.slugVATNumber(
            payment.customer?.company?.VATNumber ?? payment.customer?.company?.companyNumber ?? '',
        ),
        // Keep deductions apart from real payments
        isAccountDeduction: payment.method === PaymentMethod.AccountDeductions,
        // Name and adress is ignored, because subject to changes
    });
}

/** Payments of which a failed invoice was already emailed. Like the last run, unknown after a restart. */
const emailedPaymentIds = new Set<string>();

/**
 * Add the uninvoiced refunds and discounts of the payments, and the payments they come from. A payment is refused on an
 * invoice without them, so these don't wait until they are due.
 */
async function addRelatedPayments(payments: Payment[], uninvoiced: () => SQLSelect<Payment>) {
    const ids = new Set(payments.map((payment) => payment.id));
    const groupId = getInvoiceGroupId(payments[0]);

    let added = payments;
    while (added.length) {
        const related = [
            ...(await getPaymentsWithSameBalanceItems(added, ids, uninvoiced)),
            ...(await getOtherParts(added, uninvoiced)),
        ];

        added = [];
        for (const payment of related) {
            if (!ids.has(payment.id) && getInvoiceGroupId(payment) === groupId) {
                ids.add(payment.id);
                added.push(payment);
            }
        }
        payments.push(...added);
    }
}

/**
 * Returns the reason for a VAT exemption of the credits that the payments bought or refunded. Credits have their own invoice or
 * receipt: the invoices of what they pay refer to it.
 */
async function getCreditPurchases(payments: Payment[]) {
    const { balanceItemPayments, balanceItems } = await Payment.loadBalanceItems(payments);
    const itemsById = new Map(balanceItems.map((item) => [item.id, item]));
    const pricesById = new Map(payments.map((payment) => [payment.id, payment.price]));
    const result = new Map<string, string>();
    for (const { paymentId, balanceItemId, price } of balanceItemPayments) {
        const item = itemsById.get(balanceItemId);
        // A purchase that was paid twice can be a discount on something else
        if (
            item?.type === BalanceItemType.CreditPurchase &&
            Math.sign(price) === Math.sign(pricesById.get(paymentId)!)
        ) {
            result.set(paymentId, item.VATExcempt ?? 'none');
        }
    }
    return result;
}

/** The credits and the other payment of the same checkout */
async function getOtherParts(payments: Payment[], uninvoiced: () => SQLSelect<Payment>) {
    if (!payments.length) {
        return [];
    }
    const ids = payments.map((payment) => payment.id);
    const mutations = await CreditMutation.select()
        .where(SQL.where('paymentId', ids).or('dependingOnPaymentId', ids))
        .whereNot('dependingOnPaymentId', null)
        .fetch();
    const otherIds = mutations.flatMap((m) => [m.paymentId!, m.dependingOnPaymentId!]);
    return otherIds.length ? await uninvoiced().where('id', otherIds).fetch() : [];
}

/** The payments that lower the same balance items, or that pay the balance items that these payments lower */
async function getPaymentsWithSameBalanceItems(
    payments: Payment[],
    excludeIds: Set<string>,
    uninvoiced: () => SQLSelect<Payment>,
): Promise<Payment[]> {
    if (!payments.length) {
        return [];
    }

    const paymentIds = payments.map((payment) => payment.id);
    const items = await BalanceItemPayment.select().where('paymentId', paymentIds).fetch();
    if (!items.length) {
        return [];
    }

    const balanceItemIds = Formatter.uniqueArray(items.map((item) => item.balanceItemId));
    const loweredIds = new Set(
        items.filter((item) => item.price < 0).map((item) => item.balanceItemId),
    );
    const relatedItems = await BalanceItemPayment.select()
        .where('balanceItemId', balanceItemIds)
        .fetch();
    const relatedIds = Formatter.uniqueArray(
        relatedItems
            .filter((item) => item.price < 0 || loweredIds.has(item.balanceItemId))
            .map((item) => item.paymentId),
    ).filter((id) => !excludeIds.has(id));
    if (!relatedIds.length) {
        return [];
    }

    return await uninvoiced().where('id', relatedIds).fetch();
}

export async function createInvoicesFor(
    organization: Organization,
    {
        maxPaymentsPerPayer = MAX_PAYMENTS_PER_PAYER,
        now = new Date(),
        previousRun = Formatter.luxon(now).minus({ days: 1 }).toJSDate(),
    }: { maxPaymentsPerPayer?: number; now?: Date; previousRun?: Date } = {},
) {
    const seller = organization.meta.companies[0];
    if (!seller) {
        return;
    }

    // Tried again tomorrow: invoicing them below would lose the purchase order number
    const failedProFormas = await ProFormaInvoiceService.createMissingInvoices(organization);

    const cutoffs = getInvoiceCutoffs(now);

    // Failed invoices are retried every day. A failure is emailed the first time, and after that on Monday and on the
    // monthly invoice day. The previous run can be longer ago than yesterday, and is unknown after a restart.
    const previousRunDay = Formatter.luxon(previousRun).startOf('day').toJSDate();
    const remindErrors =
        Formatter.luxon(now).startOf('week').toJSDate() > previousRunDay ||
        cutoffs.lastMonthlyInvoiceDay > previousRunDay;

    const uninvoiced = <T extends object>(query: SQLSelect<T>) =>
        query
            .where('organizationId', organization.id)
            .where('status', PaymentStatus.Succeeded)
            .where('invoiceId', null)
            .whereNot(
                'id',
                failedProFormas.map(({ payment }) => payment.id),
            )
            .where('customer', '!=', null)
            .where('payingOrganizationId', '!=', null)
            .where('price', '!=', 0);

    const due = <T extends object>(query: SQLSelect<T>) =>
        uninvoiced(query).where(
            SQL.where('paidAt', '<', cutoffs.monthly).or(
                SQL.where('paidAt', '<', cutoffs.daily)
                    .and('method', '!=', PaymentMethod.AccountDeductions)
                    .and(
                        SQL.where('price', '>=', DAILY_INVOICE_MINIMUM).or(
                            'price',
                            '<=',
                            -DAILY_INVOICE_MINIMUM,
                        ),
                    ),
            ),
        );

    // One capped query for all payers starves the payers that sort last, every month
    const payerRows = await due(
        SQL.select(SQL.column(Payment.table, 'payingOrganizationId')).from(Payment.table),
    )
        .groupBy(SQL.column(Payment.table, 'payingOrganizationId'))
        .fetch();
    const payingOrganizationIds = payerRows.map(
        (row) => row[Payment.table]['payingOrganizationId'] as string,
    );

    logger.emit({
        severityNumber: SeverityNumber.DEBUG,
        body: 'Invoicing paying organizations',
        attributes: { payersCount: payingOrganizationIds.length },
    });

    const errors: string[] = [];
    const failedPaymentIds: string[] = [];
    let errorsCount = 0;
    const invoices: Invoice[] = [];
    const addError = (payments: Payment[], e: unknown) => {
        const customer = payments[0].customer!.dynamicName;
        errorsCount++;
        void reportException({
            error: e,
            boundary: 'backend.invoice.create',
            logger,
            body: 'Failed to create invoice from payments',
        });

        if (!remindErrors && payments.every((payment) => emailedPaymentIds.has(payment.id))) {
            return;
        }
        failedPaymentIds.push(...payments.map((payment) => payment.id));

        const prefix =
            customer +
            ' (' +
            payments
                .map(
                    (p) =>
                        '<a href="' +
                        Formatter.escapeHtml(
                            'https://' +
                                organization.getDashboardHost() +
                                '/boekhouding/betalingen/' +
                                p.id,
                        ) +
                        '">' +
                        Formatter.escapeHtml($t('%14a') + ' ' + p.id.substring(0, 8)) +
                        '</a>',
                )
                .join(', ') +
            '): ';

        if (isSimpleError(e) || isSimpleErrors(e)) {
            errors.push(prefix + Formatter.escapeHtml(e.getHuman()));
        } else {
            errors.push(prefix + Formatter.escapeHtml($t('%1ED')));
        }
    };
    for (const { payment, error } of failedProFormas) {
        addError([payment], error);
    }

    for (const payingOrganizationId of payingOrganizationIds) {
        const groups = new Map<string, Payment[]>();
        const payments = await due(Payment.select())
            .where('payingOrganizationId', payingOrganizationId)
            .orderBy('paidAt')
            .limit(maxPaymentsPerPayer)
            .fetch();

        const purchases = await getCreditPurchases(payments);
        // Credits first: the invoices of what they pay refer to the invoice of the credits
        payments.sort((a, b) => Number(purchases.has(b.id)) - Number(purchases.has(a.id)));
        for (const payment of payments) {
            const id = getInvoiceGroupId(payment) + (purchases.get(payment.id) ?? '');
            const existing = groups.get(id);
            if (existing) {
                existing.push(payment);
            } else {
                groups.set(id, [payment]);
            }
        }

        const handledIds = new Set<string>();
        for (const group of groups.values()) {
            // A related payment can be on the invoice of an earlier group
            let payments = group.filter((payment) => !handledIds.has(payment.id));
            if (payments.length === 0) {
                continue;
            }
            const uninvoicedByPayer = () =>
                uninvoiced(Payment.select()).where('payingOrganizationId', payingOrganizationId);
            await addRelatedPayments(payments, uninvoicedByPayer);
            for (const payment of payments) {
                handledIds.add(payment.id);
            }

            // The payment of the credits failed after they were used, or their invoice failed. Don't block the other payments.
            const waiting = await CreditUsageService.getPaymentsWithoutPurchaseInvoice(payments);
            if (waiting.length) {
                const ids = payments.map((payment) => payment.id);
                await addRelatedPayments(waiting, () => uninvoicedByPayer().where('id', ids));
                addError(waiting, CreditUsageService.notInvoicedError());
                payments = payments.filter((payment) => !waiting.some((w) => w.id === payment.id));
                if (payments.length === 0) {
                    continue;
                }
            }

            const total = payments
                .filter((payment) => payment.method !== PaymentMethod.Credits)
                .reduce((sum, payment) => sum + payment.price, 0);
            if (
                total !== 0 &&
                Math.abs(total) <= NEGLIGIBLE_INVOICE_AMOUNT &&
                !payments.some((payment) => payment.paidAt! < cutoffs.negligible)
            ) {
                continue;
            }

            // Group from last to newest (so we use the last customer details if the address changed during the month)
            payments.sort((a, b) => Sorter.byDateValue(a.createdAt, b.createdAt));
            const finish = invoiceWorker.start();
            let outcome: 'success' | 'skipped' | 'error' = 'error';
            try {
                const generalStructs = await AuthenticatedStructures.paymentsGeneral(
                    payments,
                    false,
                );

                const invoice = InvoiceStruct.create({
                    seller,
                    customer: payments[0].customer!,
                    payments: generalStructs,
                });
                invoice.buildFromPayments();

                // Payments that cancel each other out completely are booked with a receipt: nothing was sold
                if (invoice.totalWithVAT === 0 && invoice.items.length === 0) {
                    invoice.isReceipt = true;
                } else if (invoice.totalWithVAT === 0 && !invoice.hasCredits) {
                    // Goods did move (e.g. a swap), which needs a zero invoice: not supported yet
                    logger.emit({
                        severityNumber: SeverityNumber.DEBUG,
                        body: 'Skipping invoice with a zero total',
                    });
                    outcome = 'skipped';
                    continue;
                }

                const model = await InvoiceService.createFrom(organization, invoice);
                invoices.push(model);
                outcome = 'success';
            } catch (e) {
                addError(payments, e);
            } finally {
                finish?.(outcome);
            }
        }
    }

    logger.emit({
        severityNumber: SeverityNumber.INFO,
        body: 'Finished creating invoices',
        attributes: { invoicesCount: invoices.length, errorsCount },
    });

    if (errors.length) {
        await sendEmailTemplate(organization, {
            template: {
                type: EmailTemplateType.InvoiceGenerationErrors,
            },
            recipients: await OrganizationAdminService.getAdminRecipients(organization),
            type: 'transactional',
            fromStamhoofd: true,
            defaultReplacements: [
                Replacement.create({
                    token: 'errors',
                    html: '<ul><li>' + errors.join('</li><li>') + '</li></ul>',
                }),
            ],
        });
        for (const id of failedPaymentIds) {
            emailedPaymentIds.add(id);
        }
    }
}
