import { column } from '@stamhoofd/node-database';
import { QueryableModel, SQL, SQLGreatest, SQLWhereSign } from '@stamhoofd/node-sql';
import type { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

/** A user's temporary access to one member. Each permission level expires independently. */
export class MemberTemporaryAccess extends QueryableModel {
    static table = 'temporary_member_access';

    @column({ primary: true, type: 'integer' })
    id!: number;

    @column({ type: 'string' })
    userId: string;

    @column({ type: 'string' })
    memberId: string;

    @column({ type: 'string' })
    level: PermissionLevel;

    @column({ type: 'datetime' })
    validUntil: Date;

    /** Load the user's active grants. Cached results still need an expiry check at use time. */
    static getActiveForUser(userId: string) {
        return this.select()
            .where('userId', userId)
            .andWhere('validUntil', SQLWhereSign.Greater, new Date())
            .fetch();
    }

    /** Atomically create or renew a grant, keeping the later expiry across concurrent requests. */
    static async grant(userId: string, memberId: string, level: PermissionLevel, validUntil: Date) {
        await this.insert()
            .columns('userId', 'memberId', 'level', 'validUntil')
            .values([userId, memberId, level, validUntil])
            .onDuplicateKeyUpdate(
                SQL.assignment('validUntil', new SQLGreatest(SQL.column('validUntil'), validUntil)),
            )
            .insert();
    }

    /** Remove expired grants for all users and return the number removed. */
    static async deleteExpired(): Promise<number> {
        const { affectedRows } = await this.delete()
            .where('validUntil', SQLWhereSign.LessEqual, new Date())
            .delete();
        return affectedRows;
    }
}
