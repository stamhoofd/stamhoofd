import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import type { Event } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

const hour = 60 * 60 * 1000;

/** Asks for confirmation long before the event: one tap makes everyone else absent. */
export async function confirmTakeAttendance(event: Event): Promise<boolean> {
    if (event.startDate.getTime() - Date.now() < 12 * hour) {
        return true;
    }
    return await CenteredMessage.confirm({
        title: $t('Nu al aanwezigheden opnemen?'),
        description: $t('Deze activiteit begint pas op {date}. Zodra je iemand aanduidt, tellen alle anderen als afwezig of verontschuldigd.', { date: Formatter.dateWithDay(event.startDate) }),
        confirmText: $t('Toch opnemen'),
        destructive: false,
    });
}
