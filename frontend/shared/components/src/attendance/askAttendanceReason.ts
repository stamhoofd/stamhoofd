import { CenteredMessage, CenteredMessageButton } from '#overlays/CenteredMessage.ts';
import type { OwnAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { AttendanceAnswer } from '@stamhoofd/structures/attendance/Attendance.js';
import { reactive } from 'vue';

/** The answer itself is already saved, so closing the message only skips the reason. */
export function askAttendanceReason(attendance: OwnAttendance, { hasFamily, save }: { hasFamily: boolean; save: (reason: string) => Promise<void> }) {
    const isMaybe = attendance.answer === AttendanceAnswer.Maybe;
    const name = attendance.firstName;
    const title = hasFamily
        ? (isMaybe ? $t('Waarom komt {name} misschien?', { name }) : $t('Waarom komt {name} niet?', { name }))
        : (isMaybe ? $t('Waarom misschien?') : $t('Waarom kom je niet?'));

    const input = reactive({ label: $t('Reden'), placeholder: $t('Reden'), multiline: true, value: attendance.reason ?? '' });
    const message = new CenteredMessage(title, $t('Enkel beheerders zien de reden.'));
    message.input = input;
    message
        .addButton(new CenteredMessageButton($t('Opslaan'), {
            // An empty reason removes the one that was saved before
            requireInput: !attendance.reason,
            action: async () => await save(input.value),
        }))
        .addCloseButton(attendance.reason ? $t('Annuleren') : $t('Geen reden'))
        .show();
}
