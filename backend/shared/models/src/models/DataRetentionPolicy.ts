import { column } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';
import { v4 as uuidv4 } from 'uuid';

const PLATFORM_SCOPE_ID = 'platform';

/**
 * A retention term that a platform or an organization changed. Without a row, the default term of the key applies.
 */
export class DataRetentionPolicy extends QueryableModel {
    static table = 'data_retention_policies';

    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    /**
     * The platform this term belongs to. A term of a platform has no organizationId, so this is what tells platforms apart.
     */
    @column({ type: 'string' })
    tenantId: string;

    @column({ type: 'string', nullable: true })
    organizationId: string | null = null;

    /**
     * Who set this term: the organizationId, or 'platform'. Always derived from organizationId.
     * Only exists for the unique key: MySQL allows duplicate NULL values, so organizationId cannot prevent two terms for the platform.
     */
    @column({
        type: 'string',
        beforeSave(this: DataRetentionPolicy) {
            return this.organizationId ?? PLATFORM_SCOPE_ID;
        },
    })
    scopeId: string;

    /**
     * Which data the term applies to, e.g. 'members' or 'members.recordCategory.<id>'.
     */
    @column({ type: 'string' })
    key: string;

    /**
     * Null when the data is never removed.
     */
    @column({ type: 'integer', nullable: true })
    months: number | null = null;

    /**
     * A second term that starts when the data was last checked. Null when there is none.
     */
    @column({ type: 'integer', nullable: true })
    reviewedMonths: number | null = null;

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
