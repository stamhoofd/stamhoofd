import type { Event } from '@stamhoofd/models';
import { AuditLog, EventFactory } from '@stamhoofd/models';
import { AuditLogType, TranslatedString } from '@stamhoofd/structures';
import { Language } from '@stamhoofd/types/Language';
import { AuditLogService } from '../services/AuditLogService.js';
import './init.js';

async function getChanges(event: Event) {
    const logs = await AuditLog.select()
        .where('objectId', event.id)
        .where('type', AuditLogType.EventEdited)
        .fetch();
    return logs.flatMap((log) => log.patchList);
}

describe('EventLogger', () => {
    beforeAll(() => {
        AuditLogService.listen();
    });

    test.each([
        [new TranslatedString('Zomerkamp'), new TranslatedString('Winterkamp')],
        [
            new TranslatedString({ [Language.Dutch]: 'Zomerkamp', [Language.English]: 'Camp' }),
            new TranslatedString({ [Language.Dutch]: 'Winterkamp', [Language.English]: 'Camp' }),
        ],
    ])('A new name is logged once, without the search text', async (oldName, name) => {
        const event = await AuditLogService.disable(
            async () => await new EventFactory({ name: oldName }).create(),
        );

        event.name = name;
        await event.save();

        const changes = await getChanges(event);
        expect(changes).toHaveLength(1);
        expect(changes[0].key.toKey()).toMatch(/^name\b/);
        expect(changes[0].oldValue?.value).toBe('Zomerkamp');
        expect(changes[0].value?.value).toBe('Winterkamp');
    });
});
