import { SimpleError } from '@stamhoofd/common-errors';
import { maxAttendanceDaysBefore } from '@stamhoofd/structures/attendance/attendanceAnswerPeriod.js';

/** Null is until the end of the event */
export function validateAttendanceDaysBefore(days: number | null, field: string) {
    if (days !== null && (days < 0 || days > maxAttendanceDaysBefore)) {
        throw new SimpleError({
            code: 'invalid_field',
            message: 'Invalid attendanceDaysBefore',
            human: $t('Kies hoogstens {count} dagen om vooraf te antwoorden', {
                count: maxAttendanceDaysBefore.toString(),
            }),
            field,
        });
    }
}
