import { BalanceItem, Invoice, MemberUser, Payment } from '@stamhoofd/models';
import type { SQLWhere } from '@stamhoofd/node-sql';
import { SQL } from '@stamhoofd/node-sql';
import { ReceivableBalanceType } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

export class ReceivableBalanceService {
    /**
     * Builds the condition that matches all balance items that belong to this receivable balance.
     * Requires the balance_items table to be selected or joined in the query.
     */
    static async getBalanceItemWhere(type: ReceivableBalanceType, id: string): Promise<SQLWhere> {
        switch (type) {
            case ReceivableBalanceType.organization:
                return SQL.where(SQL.column(BalanceItem.table, 'payingOrganizationId'), id);

            case ReceivableBalanceType.member:
                return SQL.where(SQL.column(BalanceItem.table, 'memberId'), id);

            case ReceivableBalanceType.user: {
                const memberUsers = await MemberUser.select().where('usersId', id).fetch();
                const memberIds = Formatter.uniqueArray(memberUsers.map((mu) => mu.membersId));

                if (memberIds.length === 0) {
                    return SQL.where(SQL.column(BalanceItem.table, 'userId'), id);
                }
                return SQL.where(SQL.column(BalanceItem.table, 'userId'), id).or(
                    SQL.column(BalanceItem.table, 'memberId'),
                    memberIds,
                );
            }

            case ReceivableBalanceType.userWithoutMembers:
                return SQL.where(SQL.column(BalanceItem.table, 'userId'), id);

            case ReceivableBalanceType.registration:
                return SQL.where(SQL.column(BalanceItem.table, 'registrationId'), id);
        }
    }

    /**
     * Whether the object was ever charged by the organization.
     *
     * Objects with a balance item are also in the receivable balances list as soon as their cached balance is calculated.
     * Paying organizations that are only linked to a payment or invoice never get a cached balance, but can be opened
     * from that payment.
     */
    static async isChargedByOrganization(
        organizationId: string,
        type: ReceivableBalanceType,
        id: string,
    ): Promise<boolean> {
        const balanceItem = await BalanceItem.select()
            .where('organizationId', organizationId)
            .andWhere(await this.getBalanceItemWhere(type, id))
            .first(false);
        if (balanceItem) {
            return true;
        }

        if (type === ReceivableBalanceType.organization) {
            // Payments and invoices can be linked to a paying organization without linking the balance items
            const payment = await Payment.select()
                .where('organizationId', organizationId)
                .where('payingOrganizationId', id)
                .first(false);
            if (payment) {
                return true;
            }

            const invoice = await Invoice.select()
                .where('organizationId', organizationId)
                .where('payingOrganizationId', id)
                .first(false);
            if (invoice) {
                return true;
            }
        }

        return false;
    }
}
