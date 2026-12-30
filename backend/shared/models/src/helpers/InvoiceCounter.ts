import { logs, SeverityNumber } from '@opentelemetry/api';
import { QueueHandler } from '@stamhoofd/queues';

import type { OrganizationInvoiceSettings } from '@stamhoofd/structures/OrganizationInvoiceSettings.js';
import { Formatter } from '@stamhoofd/utility';
import type { DateTime } from 'luxon';
import { Invoice } from '../models/Invoice.js';

const logger = logs.getLogger('@stamhoofd/models');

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
     * Receipts and pro forma invoices use their own series with a fixed prefix instead of the organization prefix, which keeps them apart from invoice numbers (unique per organization)
     */
    static formatNumber(
        settings: OrganizationInvoiceSettings,
        int: number,
        invoicedAt: Date,
        options?: { isReceipt?: boolean; isProForma?: boolean },
    ) {
        let str = int.toFixed(0).padStart(settings.padZeroLength, '0');

        if (settings.prefixYear) {
            const year = Formatter.luxon(invoicedAt).year;
            str = year + str;
        }

        if (options?.isReceipt) {
            return 'BON-' + str;
        }

        if (options?.isProForma) {
            return 'PRO-' + str;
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

                const lastInvoice = await Invoice.select()
                    .where('organizationId', organizationId)
                    .where('isReceipt', isReceipt)
                    .where('number', '!=', null)
                    .where('invoicedAt', '!=', null)
                    .orderBy('invoicedAt', 'DESC')
                    .orderBy('number', 'DESC')
                    .first(false);

                if (lastInvoice && lastInvoice.number && lastInvoice.invoicedAt) {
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
