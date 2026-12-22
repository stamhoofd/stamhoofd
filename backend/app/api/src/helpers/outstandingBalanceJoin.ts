import { CachedBalance, Member, Registration } from '@stamhoofd/models';
import { SQL, SQLSafeValue } from '@stamhoofd/node-sql';
import { ReceivableBalanceType } from '@stamhoofd/structures';

/*
 * The joins in this file use the balances directly, without grouping them in a subquery: MySQL would group
 * the balances of all organizations again for every page. Grouping is not needed, because
 * (organizationId, objectId, objectType) is unique.
 */

type SQLJoin = ReturnType<typeof SQL.leftJoin>;

const memberCachedBalanceJoinCache = new Map<string, SQLJoin>();

/** Joins the outstanding balance the member of a registration has at the organization of that registration. */
export const memberCachedBalanceForOrganizationJoin = SQL.leftJoin(
    CachedBalance.table,
    'memberCachedBalance',
)
    .where(SQL.column('objectId'), SQL.column(Registration.table, 'memberId'))
    .andWhere(SQL.column('objectType'), ReceivableBalanceType.member)
    .andWhere(SQL.column('organizationId'), SQL.column(Registration.table, 'organizationId'));

/**
 * Joins the outstanding balance a member has at one organization as `memberCachedBalance.amountOpen`.
 * The join is cached per organization because SQLSelect dedupes joins by reference: the sorter and the
 * pagination filter must hand over the same object or the query would join the same alias twice.
 */
export function memberCachedBalanceJoinForOrganization(organizationId: string): SQLJoin {
    const cached = memberCachedBalanceJoinCache.get(organizationId);
    if (cached) {
        return cached;
    }

    const join = SQL.leftJoin(CachedBalance.table, 'memberCachedBalance')
        .where(SQL.column('objectId'), SQL.column(Member.table, 'id'))
        .andWhere(SQL.column('objectType'), ReceivableBalanceType.member)
        .andWhere(SQL.column('organizationId'), organizationId);

    memberCachedBalanceJoinCache.set(organizationId, join);
    return join;
}

/**
 * Joins the balance of a registration. The balance items of a registration all belong to one organization,
 * so there is at most one row.
 */
export const registrationCachedBalanceJoin = SQL.leftJoin(
    CachedBalance.table,
    'registrationCachedBalance',
)
    .where(SQL.column('objectId'), SQL.column(Registration.table, 'id'))
    .andWhere(SQL.column('objectType'), ReceivableBalanceType.registration);

/** What still has to be paid for a registration. Needs `registrationCachedBalanceJoin`. */
export const registrationToPayExpression = SQL.coalesce(
    SQL.calculation(SQL.column('registrationCachedBalance', 'amountOpen')).add(
        SQL.column('registrationCachedBalance', 'amountPending'),
    ),
    new SQLSafeValue(0),
);

/** The total price of a registration. Needs `registrationCachedBalanceJoin`. */
export const registrationPriceExpression = SQL.coalesce(
    SQL.calculation(SQL.column('registrationCachedBalance', 'amountOpen'))
        .add(SQL.column('registrationCachedBalance', 'amountPaid'))
        .add(SQL.column('registrationCachedBalance', 'amountPending')),
    new SQLSafeValue(0),
);
