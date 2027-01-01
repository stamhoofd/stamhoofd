import { column } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';
import type {
    MemberTrustReason,
    MemberTrustStatus,
} from '@stamhoofd/structures/attendance/MemberTrust.js';
import { v4 as uuidv4 } from 'uuid';

/**
 * Whether an organization trusts a member enough to show other members. Without a row the member is not trusted, unless
 * the automatic rules of MemberTrustService apply.
 */
export class MemberTrust extends QueryableModel {
    static table = 'member_trusts';

    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    @column({ type: 'string' })
    memberId: string;

    @column({ type: 'string' })
    organizationId: string;

    @column({ type: 'string' })
    status: MemberTrustStatus;

    @column({ type: 'string' })
    reason: MemberTrustReason;

    @column({ type: 'datetime' })
    changedAt: Date;

    /** Null when the system decided */
    @column({ type: 'string', nullable: true })
    changedBy: string | null = null;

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
}
