import { CenteredMessage, CenteredMessageButton } from '#overlays/CenteredMessage.ts';
import type { OwnAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { AttendanceAnswer } from '@stamhoofd/structures/attendance/Attendance.js';
import { reactive } from 'vue';

type ReasonActions = {
    save: (reason: string) => Promise<void>;
    skip?: () => Promise<void>;
    /** Once the message is gone, with or without a reason */
    onClosed?: () => void;
};

/** The answer itself is already sent, so the close button only skips the reason. */
export function askAttendanceReason(attendance: OwnAttendance, actions: ReasonActions) {
    const isMaybe = attendance.answer === AttendanceAnswer.Maybe;
    const name = attendance.firstName;
    const title = attendance.isSelf
        ? (isMaybe ? $t('Waarom misschien?') : $t('Waarom kom je niet?'))
        : (isMaybe ? $t('Waarom komt {name} misschien?', { name }) : $t('Waarom komt {name} niet?', { name }));
    askReason(title, attendance.reason, actions);
}

export function askReason(title: string, reason: string | null, { save, skip, onClosed }: ReasonActions) {
    const input = reactive({ label: $t('Reden'), placeholder: $t('Reden'), multiline: true, value: reason ?? '' });
    const message = new CenteredMessage(title, $t('Enkel beheerders zien de reden.'));
    message.input = input;
    message.onClosed = onClosed ?? null;
    message
        .addButton(new CenteredMessageButton($t('Opslaan'), {
            // An empty reason removes the one that was saved before
            requireInput: !reason,
            action: async () => await save(input.value),
        }))
        .addCloseButton(reason ? $t('Annuleren') : $t('Geen reden'), skip)
        .show();
}
