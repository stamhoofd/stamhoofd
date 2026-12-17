import { logs, SeverityNumber } from '@opentelemetry/api';
import { QueueHandler } from '@stamhoofd/queues';

import type { OrganizationInvoiceSettings } from '@stamhoofd/structures/OrganizationInvoiceSettings.js';
import { Formatter } from '@stamhoofd/utility';
import type { DateTime } from 'luxon';
import { Invoice } from '../models/Invoice.js';
import { InvoiceNumberCounter } from '../models/InvoiceNumberCounter.js';

const logger = logs.getLogger('@stamhoofd/models');

/**
 * Invoice dates are stored per second, so invoices of the same second are ordered by their number. The number of the
 * series is the last group of digits: within the same second, a year prefix is the same for both.
 */
function isLaterNumber(
    a: { number: string; invoicedAt: Date },
    b: { number: string; invoicedAt: Date },
): boolean {
    if (a.invoicedAt.getTime() !== b.invoicedAt.getTime()) {
        return a.invoicedAt > b.invoicedAt;
    }
    const lastDigits = (number: string) => parseInt(number.match(/(\d+)\D*$/)?.[1] ?? '0');
    return lastDigits(a.number) > lastDigits(b.number);
}

export class InvoiceCounter {
    static numberCache: Map<string, { lastNumber: number; date: Date }> = new Map();

    private static getNextResetDate(last: DateTime, resetMonth: number): DateTime {
        const candidate = last.set({ month: resetMonth, day: 1 }).startOf('day');
        return candidate > last ? candidate : candidate.plus({ years: 1 }).startOf('day');
    }

    static shouldStartNewSeries(
        settings: OrganizationInvoiceSettings,
        lastInvoiceDate: Date,
        invoiceDate: Date,
    ) {
        if (settings.resetMonth === null) {
            return false;
        }

        const last = Formatter.luxon(lastInvoiceDate);
        const current = Formatter.luxon(invoiceDate);

        return current >= this.getNextResetDate(last, settings.resetMonth);
    }

    /**
     * XXX-123 -> 123
     * YYY-0001 -> 1
     *
     * if prefix is enabled:
     * 2025001 -> 1
     * STA-2025001 -> 1
     */
    static parseNumber(settings: OrganizationInvoiceSettings, str: string) {
        str = str.replace(/\D+/g, '-').replace(/^-+/, '').replace(/-+$/, '');
        // Remove prefixes and possibly year
        const splitted = str.split('-');

        let last = splitted[splitted.length - 1];

        const stripYear = settings.prefixYear;

        if (last.length) {
            if (stripYear) {
                if (last.length <= 4) {
                    logger.emit({
                        severityNumber: SeverityNumber.WARN,
                        body: 'Could not parse invoice number from string (could not trim year prefix)',
                    });
                    return null;
                }
                last = last.substring(4);
            }

            const int = parseInt(last);
            if (int !== 0 && !isNaN(int) && isFinite(int)) {
                return int;
            }
        }

        logger.emit({
            severityNumber: SeverityNumber.WARN,
            body: 'Could not parse invoice number from string',
        });
        return null;
    }

    /**
     * Receipts use their own series with a fixed 'BON-' prefix instead of the organization prefix, which keeps them apart from invoice numbers (unique per organization)
     */
    static formatNumber(
        settings: OrganizationInvoiceSettings,
        int: number,
        invoicedAt: Date,
        options?: { isReceipt?: boolean },
    ) {
        let str = int.toFixed(0).padStart(settings.padZeroLength, '0');

        if (settings.prefixYear) {
            const year = Formatter.luxon(invoicedAt).year;
            str = year + str;
        }

        if (options?.isReceipt) {
            return 'BON-' + str;
        }

        if (settings.fixedPrefix) {
            if (!settings.fixedPrefix.match(/\D$/)) {
                // Need seperation character
                str = settings.fixedPrefix.replace(/-$/, '') + '-' + str;
            } else {
                str = settings.fixedPrefix + str;
            }
        }

        return str;
    }

    static async assignNextNumber(
        invoice: Invoice,
        settings: OrganizationInvoiceSettings,
    ): Promise<void> {
        const organizationId = invoice.organizationId;
        const isReceipt = invoice.isReceipt;
        const cacheKey = organizationId + (isReceipt ? '-receipt' : '');
        return await QueueHandler.schedule({
            queue: 'invoice/numbers',
            id: organizationId,
            handler: async () => {
                // Invoice date should be inside the queue to ensure it is chronologically generated
                const invoicedAt = new Date();

                const c = this.numberCache.get(cacheKey);
                if (c !== undefined) {
                    const lastNumber = c.lastNumber;

                    // check date
                    if (!this.shouldStartNewSeries(settings, c.date, invoicedAt)) {
                        // Set and save.
                        // we do this here because it assures we'll not increase the next number if the save fails
                        invoice.number = this.formatNumber(settings, lastNumber + 1, invoicedAt, {
                            isReceipt,
                        });
                        invoice.invoicedAt = invoicedAt;
                        await invoice.save();

                        // If save succeeds, increase cache:
                        this.numberCache.set(cacheKey, {
                            lastNumber: lastNumber + 1,
                            date: new Date(invoicedAt),
                        });
                        return;
                    }
                }

                const lastInvoice = await this.getLastNumber(organizationId, isReceipt);

                if (lastInvoice) {
                    // check date
                    if (!this.shouldStartNewSeries(settings, lastInvoice.invoicedAt, invoicedAt)) {
                        const lastNumber = this.parseNumber(settings, lastInvoice.number);

                        if (lastNumber) {
                            invoice.number = this.formatNumber(
                                settings,
                                lastNumber + 1,
                                invoicedAt,
                                {
                                    isReceipt,
                                },
                            );
                            invoice.invoicedAt = invoicedAt;
                            await invoice.save();

                            this.numberCache.set(cacheKey, {
                                lastNumber: lastNumber + 1,
                                date: new Date(invoicedAt),
                            });
                            return;
                        }
                    }
                }

                // Start new
                invoice.number = this.formatNumber(settings, 1, invoicedAt, { isReceipt });
                invoice.invoicedAt = invoicedAt;
                await invoice.save();

                this.numberCache.set(cacheKey, {
                    lastNumber: 1,
                    date: new Date(invoicedAt),
                });
                return;
            },
        });
    }

    /**
     * The latest number of the series: of the remaining invoices, or of the last invoice deleted by data retention.
     */
    private static async getLastNumber(
        organizationId: string,
        isReceipt: boolean,
    ): Promise<{ number: string; invoicedAt: Date } | null> {
        const lastInvoice = await Invoice.select()
            .where('organizationId', organizationId)
            .where('isReceipt', isReceipt)
            .where('number', '!=', null)
            .where('invoicedAt', '!=', null)
            .orderBy('invoicedAt', 'DESC')
            .orderBy('number', 'DESC')
            .first(false);
        const deleted = await InvoiceNumberCounter.select()
            .where('organizationId', organizationId)
            .where('isReceipt', isReceipt)
            .first(false);

        const invoice =
            lastInvoice?.number && lastInvoice.invoicedAt
                ? { number: lastInvoice.number, invoicedAt: lastInvoice.invoicedAt }
                : null;
        if (!deleted) {
            return invoice;
        }
        if (!invoice || isLaterNumber(deleted, invoice)) {
            return { number: deleted.number, invoicedAt: deleted.invoicedAt };
        }
        return invoice;
    }

    /**
     * Call before data retention deletes a numbered invoice: when it is the latest of its series, the numbering
     * continues from it, also when no invoice of the series is left.
     */
    static async rememberDeletedNumber(invoice: Invoice): Promise<void> {
        const { number, invoicedAt } = invoice;
        if (!number || !invoicedAt) {
            return;
        }
        await QueueHandler.schedule({
            queue: 'invoice/numbers',
            id: invoice.organizationId,
            handler: async () => {
                const counter =
                    (await InvoiceNumberCounter.select()
                        .where('organizationId', invoice.organizationId)
                        .where('isReceipt', invoice.isReceipt)
                        .first(false)) ?? new InvoiceNumberCounter();
                if (counter.invoicedAt && !isLaterNumber({ number, invoicedAt }, counter)) {
                    return;
                }
                counter.organizationId = invoice.organizationId;
                counter.isReceipt = invoice.isReceipt;
                counter.number = number;
                counter.invoicedAt = invoicedAt;
                await counter.save();
            },
        });
    }

    static async resetNumbers(organizationId: string): Promise<void> {
        // Prevent race conditions: create a queue
        // The queue can only run one at a time for the same webshop (so multiple webshops at the same time are allowed)
        return await QueueHandler.schedule({
            queue: 'invoice/numbers',
            id: organizationId,
            handler: async () => {
                this.numberCache.delete(organizationId);
                this.numberCache.delete(organizationId + '-receipt');
                return Promise.resolve();
            },
        });
    }

    static clearAll() {
        this.numberCache.clear();
    }
}
