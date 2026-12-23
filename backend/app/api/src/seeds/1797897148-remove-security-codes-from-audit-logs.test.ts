import { subscribeToExceptions } from '@stamhoofd/common-errors';
import { AuditLog } from '@stamhoofd/models';
import { Database } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';
import { ObjectDiffer } from '@stamhoofd/object-differ';
import {
    AuditLogPatchItemType,
    AuditLogReplacement,
    AuditLogType,
    MemberDetails,
} from '@stamhoofd/structures';
import { removeSecurityCodesFromAuditLogs } from './1797897148-remove-security-codes-from-audit-logs.js';

describe('Seed.remove-security-codes-from-audit-logs', () => {
    const oldCode = 'ABCD1234WXYZ5678';
    const newCode = 'EFGH1234WXYZ5678';

    beforeEach(async () => {
        // Logs of other tests in the same database
        await removeSecurityCodesFromAuditLogs();
    });

    afterEach(() => {
        QueryableModel.shutdownMigrations = false;
        vi.restoreAllMocks();
    });

    async function createLog(before: MemberDetails, after: MemberDetails) {
        const log = new AuditLog();
        log.organizationId = null;
        log.type = AuditLogType.MemberEdited;
        log.patchList = ObjectDiffer.diff(before, after, AuditLogReplacement.key('details'));
        await log.save();
        return log;
    }

    async function createCodeLog(before: string | null = oldCode, after: string | null = newCode) {
        return await createLog(
            MemberDetails.create({ firstName: 'John', securityCode: before }),
            MemberDetails.create({ firstName: 'Jane', securityCode: after }),
        );
    }

    async function getStoredPatchList(id: string) {
        const [rows] = await Database.select(
            'SELECT CAST(`patchList` AS CHAR) AS `stored` FROM `audit_logs` WHERE `id` = ?',
            [id],
        );
        return rows[0]['']['stored'] as string;
    }

    async function expectWithoutCode(log: AuditLog) {
        const stored = await getStoredPatchList(log.id);
        expect(stored).toContain('details.securityCode');
        expect(stored).not.toContain(oldCode);
        expect(stored).not.toContain(newCode);
    }

    test.each([
        ['added', null, newCode, AuditLogPatchItemType.Added],
        ['changed', oldCode, newCode, AuditLogPatchItemType.Changed],
        ['removed', oldCode, null, AuditLogPatchItemType.Removed],
    ])('It removes a code that was %s', async (_, before, after, type) => {
        const log = await createCodeLog(before, after);
        expect(await getStoredPatchList(log.id)).toContain(after ?? before);

        expect(await removeSecurityCodesFromAuditLogs()).toEqual({ updated: 1, skipped: 0 });
        await expectWithoutCode(log);

        const updated = (await AuditLog.getByID(log.id))!;
        expect(updated.createdAt).toEqual(log.createdAt);
        const keys = updated.patchList.map((i) => i.key.toKey());
        expect(keys.sort()).toEqual(['details.firstName', 'details.securityCode']);

        const code = updated.patchList.find((i) => i.key.toKey() === 'details.securityCode')!;
        expect(code.type).toBe(type);

        const firstName = updated.patchList.find((i) => i.key.toKey() === 'details.firstName')!;
        expect(firstName.oldValue?.value).toBe('John');
        expect(firstName.value?.value).toBe('Jane');

        // Running it again changes nothing
        const stored = await getStoredPatchList(log.id);
        expect(await removeSecurityCodesFromAuditLogs()).toEqual({ updated: 0, skipped: 0 });
        expect(await getStoredPatchList(log.id)).toBe(stored);
    });

    test('It does not save other logs', async () => {
        const other = await createLog(
            MemberDetails.create({ firstName: 'John' }),
            // A value that looks like the key is not a security code
            MemberDetails.create({ firstName: 'securityCode' }),
        );
        const stored = await getStoredPatchList(other.id);

        const save = vi.spyOn(AuditLog.prototype, 'save');
        expect(await removeSecurityCodesFromAuditLogs()).toEqual({ updated: 0, skipped: 0 });
        expect(save).not.toHaveBeenCalled();
        expect(await getStoredPatchList(other.id)).toBe(stored);
    });

    test('It updates the logs of all batches', async () => {
        const created: AuditLog[] = [];
        for (let i = 0; i < 5; i++) {
            created.push(await createCodeLog());
        }

        expect(await removeSecurityCodesFromAuditLogs({ batchSize: 2 })).toEqual({
            updated: 5,
            skipped: 0,
        });
        for (const log of created) {
            await expectWithoutCode(log);
        }
    });

    test('It skips a log that cannot be decoded and reports it once', async () => {
        const before = await createCodeLog();
        const unreadable = [await createCodeLog(), await createCodeLog()];
        const after = await createCodeLog();
        await Database.update(
            "UPDATE `audit_logs` SET `patchList` = JSON_SET(`patchList`, '$.value[0].t', 'Unknown') WHERE `id` IN (?)",
            [unreadable.map((log) => log.id)],
        );
        const reported: string[] = [];
        const unsubscribe = subscribeToExceptions((boundary) => {
            reported.push(boundary);
        });

        try {
            // The unreadable logs fill a batch on their own
            expect(await removeSecurityCodesFromAuditLogs({ batchSize: 1 })).toEqual({
                updated: 2,
                skipped: 2,
            });
            await expectWithoutCode(before);
            await expectWithoutCode(after);
            expect(reported).toEqual(['backend.seed.remove_audit_log_security_codes']);
        } finally {
            unsubscribe();
            await Database.delete('DELETE FROM `audit_logs` WHERE `id` IN (?)', [
                unreadable.map((log) => log.id),
            ]);
        }
    });

    test('It stops at a shutdown and continues the next time', async () => {
        const log = await createCodeLog();

        QueryableModel.shutdownMigrations = true;
        await expect(removeSecurityCodesFromAuditLogs()).rejects.toThrow(
            'Stopping migration gracefully',
        );
        expect(await getStoredPatchList(log.id)).toContain(oldCode);

        QueryableModel.shutdownMigrations = false;
        expect(await removeSecurityCodesFromAuditLogs()).toEqual({ updated: 1, skipped: 0 });
        await expectWithoutCode(log);
    });
});
