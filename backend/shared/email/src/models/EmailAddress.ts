import { column, Database } from '@stamhoofd/node-database';
import { QueueHandler } from '@stamhoofd/queues';
import { QueryableModel, SQL } from '@stamhoofd/node-sql';
import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import type { EmailInterfaceRecipient } from './EmailInterfaceRecipient.js';

async function randomBytes(size: number): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        crypto.randomBytes(size, (err: Error | null, buf: Buffer) => {
            if (err) {
                reject(err);
                return;
            }
            resolve(buf);
        });
    });
}

export class EmailAddress extends QueryableModel {
    static table = 'email_addresses';

    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    @column({ type: 'string', nullable: true })
    organizationId: string | null = null;

    // Columns
    @column({ type: 'string' })
    email: string;

    @column({ type: 'boolean' })
    markedAsSpam = false;

    @column({ type: 'boolean' })
    hardBounce = false;

    @column({ type: 'boolean' })
    unsubscribedMarketing = false;

    @column({ type: 'boolean' })
    unsubscribedAll = false;

    @column({ type: 'string', nullable: true })
    token: string | null;

    /**
     * createdAt behaves more like createdAt for Challenge. Since every save is considered to have a new challenge
     */
    @column({
        type: 'datetime',
        beforeSave() {
            const date = new Date();
            date.setMilliseconds(0);
            return date;
        },
    })
    createdAt: Date;

    @column({
        type: 'datetime',
        beforeSave() {
            const date = new Date();
            date.setMilliseconds(0);
            return date;
        },
    })
    updatedAt: Date;

    /**
     * Last time we tried to send an email to this address (also when it was blocked).
     * Addresses are deleted 2 years after the last attempt.
     */
    @column({ type: 'datetime', nullable: true })
    lastAttemptAt: Date | null = null;

    static async getOrCreate(email: string, organizationId: string | null): Promise<EmailAddress> {
        // Prevent race conditions when checking the same email address at the same time, and creating a new one
        return await QueueHandler.schedule({
            queue: 'email-address/create',
            id: email + '-' + organizationId,
            handler: async () => {
                const existing = await this.getByEmail(email, organizationId);
                if (existing) {
                    return existing;
                }

                const n = new EmailAddress();
                n.organizationId = organizationId;
                n.email = email;
                n.token = (await randomBytes(64)).toString('base64').toUpperCase();
                n.lastAttemptAt = new Date();

                await n.save();

                return n;
            },
        });
    }

    // Methods
    static async getByEmails(
        emails: string[],
        organizationId: string | null,
    ): Promise<EmailAddress[]> {
        if (emails.length > 1000) {
            // Normally an organization will never have so much bounces, so we'll request all emails and filter in them
            const all = await this.where({ organizationId }, { limit: 1000 });
            return all.filter((e) => emails.includes(e.email));
        }

        if (emails.length === 0) {
            return [];
        }

        const query = EmailAddress.select().where('email', emails);
        if (organizationId) {
            query.andWhere(SQL.where('organizationId', organizationId).or('organizationId', null));
        } else {
            query.andWhere(
                SQL.where('organizationId', null).or('hardBounce', 1).or('markedAsSpam', 1),
            );
        }

        return query.fetch();
    }

    // Methods
    static async getByEmail(
        email: string,
        organizationId: string | null,
    ): Promise<EmailAddress | undefined> {
        return (await this.where({ email, organizationId }, { limit: 1 }))[0];
    }

    /**
     * Search organization wide if this email has been marked as spam or hard bounced
     */
    static async getWhereHardBounceOrSpam(email: string): Promise<EmailAddress | null> {
        return await this.select()
            .where('email', email)
            .where(SQL.where('hardBounce', 1).or('markedAsSpam', 1))
            .first(false);
    }

    // Methods
    static async filterSendTo(
        recipients: EmailInterfaceRecipient[],
    ): Promise<EmailInterfaceRecipient[]> {
        if (recipients.length === 0) {
            return [];
        }

        const emails = recipients.map((r) => r.email);
        await this.markAttempt(emails);

        const [results] = await Database.select(
            `SELECT email FROM ${this.table} WHERE \`email\` IN (?) AND (\`hardBounce\` = 1 OR \`markedAsSpam\` = 1)`,
            [emails],
        );

        const remove = results.map((r) => r[this.table]['email']);
        if (remove.length === 0) {
            return recipients;
        }

        return recipients.filter((r) => !remove.includes(r.email));
    }

    /**
     * Remember that we tried to email these addresses. Only written once a day per address.
     */
    static async markAttempt(emails: string[], now = new Date()) {
        if (emails.length === 0) {
            return;
        }

        const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
        await Database.update(
            `UPDATE ${this.table} SET \`lastAttemptAt\` = ? WHERE \`email\` IN (?) AND (\`lastAttemptAt\` IS NULL OR \`lastAttemptAt\` < ?)`,
            [now, emails, oneDayAgo],
        );
    }

    /**
     * Delete addresses we didn't try to email for 2 years.
     */
    static async deleteNotAttemptedForTwoYears(now = new Date()): Promise<number> {
        const result = await EmailAddress.delete().where(
            'lastAttemptAt',
            '<',
            this.getTwoYearsBefore(now),
        );

        return result.affectedRows;
    }

    /**
     * The number of addresses deleteNotAttemptedForTwoYears would delete
     */
    static async countNotAttemptedForTwoYears(now = new Date()): Promise<number> {
        return await EmailAddress.select()
            .where('lastAttemptAt', '<', this.getTwoYearsBefore(now))
            .count();
    }

    private static getTwoYearsBefore(now: Date): Date {
        const twoYearsAgo = new Date(now);
        twoYearsAgo.setFullYear(twoYearsAgo.getFullYear() - 2);
        return twoYearsAgo;
    }
}
