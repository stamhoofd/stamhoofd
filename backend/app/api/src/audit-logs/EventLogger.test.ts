import { AuditLog, EventFactory, OrganizationFactory } from '@stamhoofd/models';
import { OrganizationEventType } from '@stamhoofd/structures';
import { AuditLogService } from '../services/AuditLogService.js';
import './init.js';

describe('EventLogger', () => {
    beforeAll(() => {
        AuditLogService.listen();
    });

    test('logs the names of the types that the organization created itself', async () => {
        const types = ['Repetitie', 'Concert'].map((name) =>
            OrganizationEventType.create({ name }),
        );
        const event = await AuditLogService.disable(async () => {
            const organization = await new OrganizationFactory({}).create();
            organization.meta.eventTypes = types;
            await organization.save();
            return await new EventFactory({ organization, typeId: types[0].id }).create();
        });
        event.typeId = types[1].id;
        await event.save();

        const [log] = await AuditLog.select().where('objectId', event.id).fetch();
        const change = log.patchList.find((item) => item.key.value === 'typeId')!;
        expect([change.oldValue?.toString(), change.value?.toString()]).toEqual([
            'Repetitie',
            'Concert',
        ]);
    });
});
