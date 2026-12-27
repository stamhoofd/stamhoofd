import { column } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';
import type {
    AttendanceAnswer,
    AttendanceResult,
} from '@stamhoofd/structures/attendance/Attendance.js';
import { v4 as uuidv4 } from 'uuid';

/**
 * The attendance of one member at one event: what they said beforehand, and what an administrator recorded. A missing
 * row means there is no answer and nothing is recorded.
 */
export class Attendance extends QueryableModel {
    static table = 'attendances';

    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    @column({ type: 'string' })
    eventId: string;

    @column({ type: 'string' })
    memberId: string;

    @column({ type: 'string', nullable: true })
    answer: AttendanceAnswer | null = null;

    @column({ type: 'datetime', nullable: true })
    answeredAt: Date | null = null;

    /** User that gave the answer: someone of the family, or an administrator */
    @column({ type: 'string', nullable: true })
    answeredBy: string | null = null;

    /** Only for administrators, and for the member when someone of their account wrote it */
    @column({ type: 'string', nullable: true })
    reason: string | null = null;

    @column({ type: 'string', nullable: true })
    reasonBy: string | null = null;

    @column({ type: 'string', nullable: true })
    result: AttendanceResult | null = null;

    @column({ type: 'datetime', nullable: true })
    resultAt: Date | null = null;

    @column({ type: 'string', nullable: true })
    resultBy: string | null = null;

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
