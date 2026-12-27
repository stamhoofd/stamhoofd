import { AttendanceAnswer, AttendanceResult } from '@stamhoofd/structures/attendance/Attendance.js';
import type { StatusOption } from '@stamhoofd/ui/inputs/StatusOption.ts';
import type { StatusVariant } from '@stamhoofd/ui/typography/StatusVariant.ts';

export interface AttendanceStatus {
    label: string;
    icon: string;
    variant: StatusVariant;
}

const looks = {
    present: { icon: 'success', variant: 'success' },
    maybe: { icon: 'help', variant: 'warning' },
    absent: { icon: 'canceled', variant: 'error' },
    excused: { icon: 'declined', variant: 'gray' },
    unanswered: { icon: 'clock', variant: 'gray' },
} as const;

/** What a member said before the event, in the words of an administrator or another member. */
export function getAnswerStatus(answer: AttendanceAnswer | null): AttendanceStatus {
    switch (answer) {
        case AttendanceAnswer.Present: return { ...looks.present, label: $t('Komt') };
        case AttendanceAnswer.Maybe: return { ...looks.maybe, label: $t('Misschien') };
        case AttendanceAnswer.Absent: return { ...looks.absent, label: $t('Komt niet') };
        case null: return { ...looks.unanswered, label: $t('Nog geen antwoord') };
    }
}

/** Who was really there. */
export function getResultStatus(result: AttendanceResult): AttendanceStatus {
    switch (result) {
        case AttendanceResult.Present: return { ...looks.present, label: $t('Aanwezig') };
        case AttendanceResult.Absent: return { ...looks.absent, label: $t('Afwezig') };
        case AttendanceResult.Excused: return { ...looks.excused, label: $t('Verontschuldigd') };
    }
}

const answers = [AttendanceAnswer.Present, AttendanceAnswer.Maybe, AttendanceAnswer.Absent];

export function getAnswerOptions({ allowMaybe }: { allowMaybe: boolean }): StatusOption<AttendanceAnswer>[] {
    return answers.filter(answer => allowMaybe || answer !== AttendanceAnswer.Maybe).map(value => ({ value, ...getAnswerStatus(value) }));
}

/** The same options, in the words of a member who answers for themselves. */
export function getOwnAnswerOptions({ allowMaybe }: { allowMaybe: boolean }): StatusOption<AttendanceAnswer>[] {
    const labels = {
        [AttendanceAnswer.Present]: $t('Ik kom'),
        [AttendanceAnswer.Maybe]: $t('Misschien'),
        [AttendanceAnswer.Absent]: $t('Ik kom niet'),
    };
    return getAnswerOptions({ allowMaybe }).map(option => ({ ...option, label: labels[option.value] }));
}

export function getResultOptions(): StatusOption<AttendanceResult>[] {
    return [AttendanceResult.Present, AttendanceResult.Excused, AttendanceResult.Absent].map(value => ({ value, ...getResultStatus(value) }));
}

export function getAttendeeCountText(count: number) {
    if (count === 0) {
        return $t('Nog geen aanwezigen');
    }
    return count === 1 ? $t('1 aanwezige') : $t('{count} aanwezigen', { count: count.toString() });
}

/** Once the event started, members still only see who said they would come. */
export function getExpectedCountText(count: number) {
    return count === 1 ? $t('1 persoon zou komen') : $t('{count} personen zouden komen', { count: count.toString() });
}

export function getMemberCountText(count: number) {
    return count === 1 ? $t('1 lid') : $t('{count} leden', { count: count.toString() });
}
