import type { ModelEvent } from '@stamhoofd/node-database';
import { Database } from '@stamhoofd/node-database';
import { AuditLog, OrganizationFactory, User, UserFactory } from '@stamhoofd/models';
import { AuditLogPatchItemType, AuditLogType } from '@stamhoofd/structures';
import { AuditLogService } from '../services/AuditLogService.js';
import './init.js';
import { getDefaultGenerator, ModelLogger } from './ModelLogger.js';

describe('ModelLogger', () => {
    const deadlock = Object.assign(new Error('Deadlock'), { code: 'ER_LOCK_DEADLOCK' });

    beforeAll(() => {
        AuditLogService.listen();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    test('A deadlock while logging fails the transaction, so the change is rolled back', async () => {
        const user = await AuditLogService.disable(
            async () => await new UserFactory({ firstName: 'John' }).create(),
        );
        const firstName = user.firstName;
        vi.spyOn(AuditLog.prototype, 'save').mockRejectedValue(deadlock);

        await expect(
            Database.instance.beginTransaction(async () => {
                user.firstName = 'Jane';
                await user.save();
            }),
        ).rejects.toBe(deadlock);
        const reloaded = await User.getByID(user.id);
        expect(reloaded).toBeDefined();
        expect(reloaded?.firstName).toBe(firstName);
    });

    test('Inside a transaction, other failures to log do not fail it', async () => {
        const user = await AuditLogService.disable(async () => await new UserFactory({}).create());
        vi.spyOn(AuditLog.prototype, 'save').mockRejectedValue(new Error('Failed'));
        vi.spyOn(console, 'error').mockImplementation(() => {});

        await Database.instance.beginTransaction(async () => {
            user.firstName = 'Jane';
            await user.save();
        });
        expect((await User.getByID(user.id))?.firstName).toBe('Jane');
    });

    test('Outside a transaction, a failure to log does not fail the change', async () => {
        const user = await AuditLogService.disable(async () => await new UserFactory({}).create());
        vi.spyOn(AuditLog.prototype, 'save').mockRejectedValue(deadlock);
        vi.spyOn(console, 'error').mockImplementation(() => {});

        user.firstName = 'Jane';
        await expect(user.save()).resolves.toBe(true);
    });

    test('A log is saved inside the transaction of the change, so it is rolled back with it', async () => {
        const organization = await AuditLogService.disable(
            async () => await new OrganizationFactory({}).create(),
        );
        let logsInTransaction: number | undefined;

        await expect(
            Database.instance.beginTransaction(async () => {
                organization.name = 'Rolled back';
                await organization.save();
                logsInTransaction = await AuditLog.select()
                    .where('objectId', organization.id)
                    .count();
                throw new Error('Roll back the transaction');
            }),
        ).rejects.toThrow('Roll back the transaction');

        expect(logsInTransaction).toBe(1);
        expect(await AuditLog.select().where('objectId', organization.id).count()).toBe(0);
    });

    test('Logs a change of a sensitive field without its values', async () => {
        const user = await AuditLogService.disable(
            async () => await new UserFactory({ firstName: 'John', lastName: 'Doe' }).create(),
        );
        const sensitiveLogger = new ModelLogger(User, {
            sensitiveKeys: ['lastName'],
            renamedKeys: new Map([['lastName', 'familyName']]),
            optionsGenerator: getDefaultGenerator({ updated: AuditLogType.UserEdited }),
        });
        const events: ModelEvent<User>[] = [];
        const listener = {};
        User.modelEventBus.addListener(listener, (event) => {
            events.push(event as ModelEvent<User>);
            return Promise.resolve();
        });

        try {
            user.firstName = 'Jane';
            user.lastName = 'Secret';
            await AuditLogService.disable(async () => await user.save());
        } finally {
            User.modelEventBus.removeListener(listener);
        }
        expect(events).toHaveLength(1);
        await sensitiveLogger.logEvent(events[0]);

        const logs = await AuditLog.select()
            .where('objectId', user.id)
            .where('type', AuditLogType.UserEdited)
            .fetch();
        expect(logs).toHaveLength(1);
        expect(JSON.stringify(logs[0].patchList)).not.toContain('Doe');
        expect(JSON.stringify(logs[0].patchList)).not.toContain('Secret');

        const sensitive = logs[0].patchList.find((i) => i.key.toKey() === 'familyName');
        expect(sensitive?.type).toBe(AuditLogPatchItemType.Changed);

        const firstName = logs[0].patchList.find((i) => i.key.toKey() === 'firstName');
        expect(firstName?.oldValue?.value).toBe('John');
        expect(firstName?.value?.value).toBe('Jane');
    });
});
