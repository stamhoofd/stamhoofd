import { WorkerMetrics } from '@stamhoofd/node-application/worker-metrics';
import { logs, SeverityNumber } from '@opentelemetry/api';
import { isSimpleError, isSimpleErrors, reportException } from '@stamhoofd/common-errors';
import type { CronJobResult } from '@stamhoofd/crons';
import { registerTenantCron } from './helpers/registerTenantCron.js';
import type { Invoice } from '@stamhoofd/models';
import { Organization, Payment } from '@stamhoofd/models';
import type { SQLSelect } from '@stamhoofd/node-sql';
import { SQL } from '@stamhoofd/node-sql';
import { sendEmailTemplate } from '../helpers/EmailBuilder.js';
import {
    EmailTemplateType,
    InvoiceStruct,
    PaymentStatus,
    Replacement,
} from '@stamhoofd/structures';
import { Formatter, Sorter } from '@stamhoofd/utility';
import { AuthenticatedStructures } from '../helpers/AuthenticatedStructures.js';
import { InvoiceService } from '../services/InvoiceService.js';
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

/** The monthly pass completes when the saved iterator exhausts the organization scan. */
async function invoices(): Promise<CronJobResult> {
    if (STAMHOOFD.environment !== 'development') {
        // Do not run within 5 hours after boot
        if (bootAt.getTime() > new Date().getTime() - 1000 * 60 * 60 * 5) {
            return 'startup_grace';
        }

        // Once a month, from the 10th on: the payments of the previous month are invoiced
        const today = Formatter.luxon();
        if (today.day < 10) {
            return 'outside_window';
        }
        if (Formatter.luxon(iterator.lastFullRun).hasSame(today, 'month')) {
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

            await createInvoicesFor(organization);
        }
    });
    if (iterator.lastFullRun === previousFullRun) {
        return 'incomplete';
    }
}

/** Payments of one paying organization that are fetched for a single run. */
const MAX_PAYMENTS_PER_PAYER = 5_000;

export async function createInvoicesFor(
    organization: Organization,
    { maxPaymentsPerPayer = MAX_PAYMENTS_PER_PAYER }: { maxPaymentsPerPayer?: number } = {},
) {
    const seller = organization.meta.companies[0];
    if (!seller) {
        return;
    }

    // Payments of the current month wait for next month's run
    const endDate = Formatter.luxon().startOf('month').toJSDate();

    const uninvoiced = <T extends object>(query: SQLSelect<T>) =>
        query
            .where('organizationId', organization.id)
            .where('status', PaymentStatus.Succeeded)
            .where('paidAt', '<', endDate)
            .where('invoiceId', null)
            .where('customer', '!=', null)
            .where('payingOrganizationId', '!=', null)
            .where('price', '!=', 0);

    // One capped query for all payers starves the payers that sort last, every month
    const payerRows = await uninvoiced(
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
    const invoices: Invoice[] = [];

    for (const payingOrganizationId of payingOrganizationIds) {
        const groups = new Map<string, Payment[]>();
        const payments = await uninvoiced(Payment.select())
            .where('payingOrganizationId', payingOrganizationId)
            .orderBy('paidAt')
            .limit(maxPaymentsPerPayer)
            .fetch();

        // Group by VATNumber, company number or company name
        for (const payment of payments) {
            const blob = {
                // Grouping by payingOrganizationId avoid privacy issues and data leaks
                payingOrganizationId: payment.payingOrganizationId ?? null,
                vatNumber: Formatter.slugVATNumber(
                    payment.customer?.company?.VATNumber ??
                        payment.customer?.company?.companyNumber ??
                        '',
                ),
                // Name and adress is ignored, because subject to changes
            };
            const id = JSON.stringify(blob);
            const existing = groups.get(id);
            if (existing) {
                existing.push(payment);
            } else {
                groups.set(id, [payment]);
            }
        }

        for (const payments of groups.values()) {
            // Group from last to newest (so we use the last customer details if the address changed during the month)
            payments.sort((a, b) => Sorter.byDateValue(a.createdAt, b.createdAt));
            const customer = payments[0].customer!.dynamicName;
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
                } else if (invoice.totalWithVAT === 0) {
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
                void reportException({
                    error: e,
                    boundary: 'backend.invoice.create',
                    logger,
                    body: 'Failed to create invoice from payments',
                });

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
            } finally {
                finish?.(outcome);
            }
        }
    }

    logger.emit({
        severityNumber: SeverityNumber.INFO,
        body: 'Finished creating invoices',
        attributes: { invoicesCount: invoices.length, errorsCount: errors.length },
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
    }
}
