import { ArrayDecoder, EnumDecoder } from '@stamhoofd/common-encoding';
import { column } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';
import type {
    DataRetentionAction,
    DataRetentionCancelReason,
    DataRetentionObjectType,
    DataRetentionTermStart,
} from '@stamhoofd/structures';
import { DataRetentionHoldReason, DataRetentionPlannedFields } from '@stamhoofd/structures';
import { v4 as uuidv4 } from 'uuid';

/**
 * One action on one object, for one key, in a plan. Only ids: names are never stored here.
 */
export class DataRetentionPlannedItem extends QueryableModel {
    static table = 'data_retention_planned_items';

    /**
     * One row (plannedItemId, objectId) per balance item and payment of a planned payment group. The tables of
     * balance items and payments find what is in a plan through its index on objectId: searching the ids in the JSON
     * of every planned group took seconds. The rows are deleted with their planned item (ON DELETE CASCADE).
     */
    static partsTable = 'data_retention_planned_item_parts';

    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    @column({ type: 'string' })
    planId: string;

    /**
     * The level of the plan: null for the platform.
     */
    @column({ type: 'string', nullable: true })
    organizationId: string | null = null;

    @column({ type: 'string' })
    objectType: DataRetentionObjectType;

    @column({ type: 'string' })
    objectId: string;

    @column({ type: 'string' })
    action: DataRetentionAction;

    /**
     * The key of the term, e.g. 'members' or 'members.field.nationalRegisterNumber'.
     * Null for actions without a setting (members without registrations).
     */
    @column({ type: 'string', nullable: true })
    key: string | null = null;

    /**
     * Only for EraseData.
     */
    @column({ type: 'json', decoder: DataRetentionPlannedFields, nullable: true })
    fields: DataRetentionPlannedFields | null = null;

    /**
     * How many objects the item is about: 1, except for audit logs, where one item holds the lines of one type.
     */
    @column({ type: 'integer' })
    objectCount = 1;

    /**
     * The term and start date the item was planned with, to tell why it is not executed anymore.
     */
    @column({ type: 'integer', nullable: true })
    termMonths: number | null = null;

    @column({ type: 'datetime', nullable: true })
    startAt: Date | null = null;

    /**
     * Null for the usual start of the key, e.g. the end of the last registration.
     */
    @column({ type: 'string', nullable: true })
    termStart: DataRetentionTermStart | null = null;

    /**
     * Not null when the term passes before the plan runs, but something keeps the object. These items are never executed.
     */
    @column({
        type: 'json',
        decoder: new ArrayDecoder(new EnumDecoder(DataRetentionHoldReason)),
        nullable: true,
    })
    heldBy: DataRetentionHoldReason[] | null = null;

    @column({ type: 'datetime', nullable: true })
    cancelledAt: Date | null = null;

    @column({ type: 'string', nullable: true })
    cancelReason: DataRetentionCancelReason | null = null;

    @column({ type: 'datetime', nullable: true })
    executedAt: Date | null = null;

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
