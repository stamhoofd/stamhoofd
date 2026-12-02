import { Database } from '@stamhoofd/node-database';
import { AuditLog, OrganizationFactory, User, UserFactory } from '@stamhoofd/models';
import { AuditLogService } from '../services/AuditLogService.js';
import './init.js';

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
});
