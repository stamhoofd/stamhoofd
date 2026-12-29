import { CenteredMessage, CenteredMessageButton } from '#overlays/CenteredMessage.ts';
import type { OwnAttendance } from '@stamhoofd/structures/attendance/Attendance.js';

/** Asked once per member, with the first answer. Closing the message is the same as no: then the member stays anonymous. */
export function askAttendanceVisibility({ isSelf, firstName: name, publicName }: OwnAttendance, save: (visible: boolean) => Promise<void>) {
    const title = isSelf ? $t('Mogen andere leden zien of je komt?') : $t('Mogen andere leden zien of {name} komt?', { name });
    const description = isSelf
        ? $t('Ze zien dan de naam {publicName}, je profielfoto en je antwoord. Nooit je familienaam of een reden. Je kan dit later aanpassen bij je gegevens, en daar ook een bijnaam kiezen.', { publicName })
        : $t('Ze zien dan de naam {publicName}, de profielfoto en het antwoord. Nooit de familienaam of een reden. Je kan dit later aanpassen bij de gegevens van {name}, en daar ook een bijnaam kiezen.', { publicName, name });

    new CenteredMessage(title, description)
        .addButton(new CenteredMessageButton($t('Ja, toon {name}', { name: publicName }), { action: async () => await save(true) }))
        .addCloseButton($t('Nee, blijf anoniem'), async () => {
            try {
                await save(false);
            } catch (error) {
                // Still anonymous, and we ask again with the next answer
                console.error(error);
            }
        })
        .show();
}
