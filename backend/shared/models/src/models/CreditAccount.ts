import { column, Database } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';
import type { CreditType } from '@stamhoofd/structures/billing/CreditBalance.js';
import { v4 as uuidv4 } from 'uuid';

type CreditAccountKey = Pick<CreditAccount, 'organizationId' | 'payingOrganizationId' | 'type'>;

/**
 * The credits an organization (payingOrganizationId) can use to pay another organization (organizationId).
 *
 * Every type of credits has its own balance, because they can't pay the same things.
 *
 * Credits are kept apart from the balance items on purpose: they are a way to pay, not something that is due.
 */
export class CreditAccount extends QueryableModel {
    static table = 'credit_accounts';

    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    /**
     * Where the credits can be used
     */
    @column({ type: 'string' })
    organizationId: string;

    /**
     * Who owns the credits
     */
    @column({ type: 'string' })
    payingOrganizationId: string;

    /**
     * What the credits can pay. Never changes: other credits get another account.
     */
    @column({ type: 'string' })
    type: CreditType;

    /**
     * Cached sum of the mutations, see updateBalance. Negative when a purchase was refunded after the credits were used.
     */
    @column({ type: 'integer' })
    balance = 0;

    /**
     * When we warned that the credits are almost used up. Cleared when new credits are bought.
     */
    @column({ type: 'datetime', nullable: true })
    lowBalanceEmailAt: Date | null = null;

    /**
     * When we told that all credits are used. Cleared when there are credits again.
     */
    @column({ type: 'datetime', nullable: true })
    emptyBalanceEmailAt: Date | null = null;

    @column({
        type: 'datetime',
        beforeSave(old?: any) {
            if (old !== undefined) {
                return old;
            }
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
        skipUpdate: true,
    })
    updatedAt: Date;

    static async getAllFor({
        organizationId,
        payingOrganizationId,
    }: Omit<CreditAccountKey, 'type'>): Promise<CreditAccount[]> {
        return await CreditAccount.select()
            .where('organizationId', organizationId)
            .where('payingOrganizationId', payingOrganizationId)
            .fetch();
    }

    static async getFor({
        organizationId,
        payingOrganizationId,
        type,
    }: CreditAccountKey): Promise<CreditAccount | null> {
        return await CreditAccount.select()
            .where('organizationId', organizationId)
            .where('payingOrganizationId', payingOrganizationId)
            .where('type', type)
            .first(false);
    }

    static async getOrCreateFor(key: CreditAccountKey): Promise<CreditAccount> {
        const existing = await this.getFor(key);
        if (existing) {
            return existing;
        }
        const account = new CreditAccount();
        account.organizationId = key.organizationId;
        account.payingOrganizationId = key.payingOrganizationId;
        account.type = key.type;
        await account.save();
        return account;
    }

    static async updateBalance(accountId: string) {
        await Database.update(
            `UPDATE credit_accounts SET balance = (
                SELECT COALESCE(SUM(amount), 0) FROM credit_mutations WHERE accountId = ?
            ) WHERE id = ?`,
            [accountId, accountId],
        );
    }
}
