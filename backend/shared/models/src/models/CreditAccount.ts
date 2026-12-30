import { column, Database } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';
import type { CreditVAT } from '@stamhoofd/structures/billing/CreditBalance.js';
import type { VATExcemptReason } from '@stamhoofd/structures';
import { v4 as uuidv4 } from 'uuid';

type CreditAccountKey = Pick<CreditAccount, 'organizationId' | 'payingOrganizationId'> & CreditVAT;

/**
 * The credits an organization (payingOrganizationId) can use to pay another organization (organizationId).
 *
 * Credits that were bought with another VAT have their own balance. They can pay the same things: the invoice of what
 * they pay corrects the VAT.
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
     * The VAT that was paid when buying the credits, see CreditVAT. Never changes: other credits get another account.
     */
    @column({ type: 'integer' })
    VATPercentage: number;

    @column({ type: 'string', nullable: true })
    VATExcempt: VATExcemptReason | null = null;

    /**
     * Cached sum of the valid mutations, see updateBalance. Negative when a purchase was refunded after the credits were used.
     */
    @column({ type: 'integer' })
    balance = 0;

    /**
     * When we last warned that the credits are almost used up. Once per purchase.
     */
    @column({ type: 'datetime', nullable: true })
    lastLowBalanceEmailAt: Date | null = null;

    /**
     * When we last told that all credits are used. Again when there were new credits since.
     */
    @column({ type: 'datetime', nullable: true })
    lastEmptyBalanceEmailAt: Date | null = null;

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
    }: Omit<CreditAccountKey, keyof CreditVAT>): Promise<CreditAccount[]> {
        return await CreditAccount.select()
            .where('organizationId', organizationId)
            .where('payingOrganizationId', payingOrganizationId)
            .orderBy('createdAt')
            .fetch();
    }

    static async getOrCreateFor(key: CreditAccountKey): Promise<CreditAccount> {
        const find = async () =>
            await CreditAccount.select()
                .where('organizationId', key.organizationId)
                .where('payingOrganizationId', key.payingOrganizationId)
                .where('VATPercentage', key.VATPercentage)
                .where('VATExcempt', key.VATExcempt)
                .first(false);
        const existing = await find();
        if (existing) {
            return existing;
        }
        const account = new CreditAccount();
        account.organizationId = key.organizationId;
        account.payingOrganizationId = key.payingOrganizationId;
        account.VATPercentage = key.VATPercentage;
        account.VATExcempt = key.VATExcempt;
        try {
            await account.save();
        } catch (e) {
            // Created at the same time
            const created = await find();
            if (created) {
                return created;
            }
            throw e;
        }
        return account;
    }

    static async updateBalance(accountId: string) {
        await Database.update(
            `UPDATE credit_accounts SET balance = (
                SELECT COALESCE(SUM(amount), 0) FROM credit_mutations WHERE accountId = ? AND validAt IS NOT NULL
            ) WHERE id = ?`,
            [accountId, accountId],
        );
    }
}
