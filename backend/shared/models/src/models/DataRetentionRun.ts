import { column } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';
import { v4 as uuidv4 } from 'uuid';

export enum DataRetentionRunPhase {
    Members = 'Members',
    Orders = 'Orders',
    /**
     * E-mails, documents and audit logs, per organization.
     */
    OrganizationData = 'OrganizationData',
    /**
     * E-mails and audit logs without an organization.
     */
    PlatformData = 'PlatformData',
    Accounts = 'Accounts',
}

/**
 * The data retention run of a tenant. A run can take several nights, so it is stored here instead of in memory,
 * where it would not survive a deploy.
 */
export class DataRetentionRun extends QueryableModel {
    static table = 'data_retention_runs';

    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    @column({ type: 'string' })
    tenantId: string;

    /**
     * What the running run is looping over. Null when no run is in progress.
     */
    @column({ type: 'string', nullable: true })
    phase: DataRetentionRunPhase | null = null;

    /**
     * The last id that was processed in the current phase. The PlatformData phase has a single step, and stores 'done' once it ran.
     */
    @column({ type: 'string', nullable: true })
    cursor: string | null = null;

    @column({ type: 'datetime', nullable: true })
    startedAt: Date | null = null;

    @column({ type: 'datetime', nullable: true })
    finishedAt: Date | null = null;

    /**
     * When the webmaster was told that the running run did not finish in the night it started. Reset when a new run starts.
     */
    @column({ type: 'datetime', nullable: true })
    delayReportedAt: Date | null = null;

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

    static async getOrCreate(tenantId: string): Promise<DataRetentionRun> {
        const existing = await DataRetentionRun.select().where('tenantId', tenantId).first(false);
        if (existing) {
            return existing;
        }
        const run = new DataRetentionRun();
        run.tenantId = tenantId;
        await run.save();
        return run;
    }
}
