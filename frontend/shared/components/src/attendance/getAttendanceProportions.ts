import type { MemberAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { AttendanceResult } from '@stamhoofd/structures/attendance/Attendance.js';
import { getResultStatus } from './attendanceStatus.ts';

/** How often a member was present, as the properties of STProportionBar. */
export function getAttendanceProportions(attendances: MemberAttendance[], periodName: string | null = null) {
    const count = (result: AttendanceResult) => attendances.filter(a => a.result === result).length;
    const total = attendances.length.toString();

    return {
        value: count(AttendanceResult.Present),
        title: periodName
            ? $t('van de {total} keer aanwezig in {period}', { total, period: periodName })
            : $t('van de {total} keer aanwezig', { total }),
        items: [
            { key: 'present', label: $t('aanwezig'), result: AttendanceResult.Present },
            { key: 'excused', label: $t('verontschuldigd'), result: AttendanceResult.Excused },
            { key: 'absent', label: $t('afwezig'), result: AttendanceResult.Absent },
        ].map(({ key, label, result }) => ({ key, label, value: count(result), variant: getResultStatus(result).variant })),
    };
}
