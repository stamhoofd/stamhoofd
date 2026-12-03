import { EmailAddress } from '@stamhoofd/email';
import {
    AuditLog,
    Member,
    MemberFactory,
    Organization,
    OrganizationFactory,
    Platform,
} from '@stamhoofd/models';
import { Database } from '@stamhoofd/node-database';
import { RecordFileAnswer, RecordSettings, RecordType } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { v4 as uuidv4 } from 'uuid';
import { vi } from 'vitest';
import { FileStorageMocker } from '../../tests/helpers/FileStorageMocker.js';
import { AutomaticDeletionService } from '../services/AutomaticDeletionService.js';
import { MemberDeletionService } from '../services/MemberDeletionService.js';
import { OrganizationTerminationService } from '../services/OrganizationTerminationService.js';
import { UploadedFileService } from '../services/UploadedFileService.js';
import { clearOldAuditLogIps } from './clear-old-audit-log-ips.js';
import { deleteOldEmailAddresses } from './delete-old-email-addresses.js';
import { deleteUnusedUploadedFilesCron } from './delete-unused-uploaded-files.js';
import { replayDeletionLogCron } from './replay-deletion-log.js';
import { terminateInactiveOrganizations } from './terminate-inactive-organizations.js';

const DAY = 24 * 60 * 60 * 1000;

/**
 * Every cron is called twice: the first night without the feature flag, the second night with it.
 */
describe('Automatic deletion crons', () => {
    const storage = new FileStorageMocker();
    const today = new Date();

    async function setFeatureFlag(enabled: boolean) {
        const platform = await Platform.getForEditing();
        platform.config.featureFlags = platform.config.featureFlags.filter(
            (flag) => flag !== AutomaticDeletionService.featureFlag,
        );
        if (enabled) {
            platform.config.featureFlags.push(AutomaticDeletionService.featureFlag);
        }
        await platform.save();
    }

    /**
     * The crons only run during one hour of the night, once a day
     */
    function setNight(hour: number, night: 'first' | 'second') {
        const date = new Date(today);
        date.setDate(date.getDate() + (night === 'first' ? 0 : 1));
        date.setHours(hour, 30, 0, 0);
        vi.setSystemTime(date);
        return date;
    }

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'organization');
        storage.start();
        vi.useFakeTimers({ toFake: ['Date'] });
        await setFeatureFlag(false);
    });

    afterEach(async () => {
        vi.useRealTimers();
        await setFeatureFlag(false);
    });

    test('the IP addresses of old audit logs are only cleared with the feature flag', async () => {
        const now = setNight(5, 'first');
        const log = new AuditLog();
        log.organizationId = null;
        log.description = 'Test';
        log.ip = '203.0.113.5';
        await log.save();
        await Database.update('UPDATE `audit_logs` SET `createdAt` = ? WHERE `id` = ?', [
            new Date(now.getTime() - 2 * 366 * DAY),
            log.id,
        ]);

        await clearOldAuditLogIps();
        expect((await AuditLog.getByID(log.id))!.ip).toBe('203.0.113.5');

        await setFeatureFlag(true);
        setNight(5, 'second');
        await clearOldAuditLogIps();
        expect((await AuditLog.getByID(log.id))!.ip).toBeNull();
    });

    test('old email addresses are only deleted with the feature flag', async () => {
        const now = setNight(5, 'first');
        const address = await EmailAddress.getOrCreate(uuidv4() + '@example.org', null);
        address.hardBounce = true;
        address.lastAttemptAt = new Date(now.getTime() - 2 * 366 * DAY);
        await address.save();

        await deleteOldEmailAddresses();
        expect(await EmailAddress.getByID(address.id)).toBeDefined();

        await setFeatureFlag(true);
        setNight(5, 'second');
        await deleteOldEmailAddresses();
        expect(await EmailAddress.getByID(address.id)).toBeUndefined();
    });

    test('a terminated organization is only anonymized with the feature flag', async () => {
        const now = setNight(4, 'first');
        const organization = await new OrganizationFactory({}).create();
        const member = await new MemberFactory({ organization }).create();
        await OrganizationTerminationService.terminate(
            organization,
            new Date(now.getTime() - 31 * DAY),
        );

        await terminateInactiveOrganizations();
        expect((await Organization.getByID(organization.id))!.anonymizedAt).toBeNull();
        expect(await Member.getByID(member.id)).toBeDefined();

        await setFeatureFlag(true);
        setNight(4, 'second');
        await terminateInactiveOrganizations();
        expect((await Organization.getByID(organization.id))!.anonymizedAt).not.toBeNull();
        expect(await Member.getByID(member.id)).toBeUndefined();
    });

    test('a member that a backup brought back is only deleted again with the feature flag', async () => {
        setNight(3, 'first');
        const member = await new MemberFactory({
            organization: await new OrganizationFactory({}).create(),
        }).create();
        await MemberDeletionService.delete([
            (await Member.getByIdWithUsersAndRegistrations(member.id))!,
        ]);

        // Restore the backup
        const restored = await new MemberFactory({}).create();
        await Database.update('UPDATE `members` SET `id` = ? WHERE `id` = ?', [
            member.id,
            restored.id,
        ]);

        await replayDeletionLogCron();
        expect(await Member.getByID(member.id)).toBeDefined();

        await setFeatureFlag(true);
        setNight(3, 'second');
        await replayDeletionLogCron();
        expect(await Member.getByID(member.id)).toBeUndefined();
    });

    test('an unused file is only deleted with the feature flag', async () => {
        setNight(5, 'first');
        const file = storage.addFile('test/users/123/' + uuidv4() + '/file.pdf', {
            isPrivate: true,
        });
        await UploadedFileService.register(file, { organizationId: null, userId: null });

        const member = await new MemberFactory({
            organization: await new OrganizationFactory({}).create(),
        }).create();
        const record = RecordSettings.create({ type: RecordType.File });
        member.details.recordAnswers.set(
            record.id,
            RecordFileAnswer.create({ settings: record, file }),
        );
        await member.save();
        await MemberDeletionService.delete([
            (await Member.getByIdWithUsersAndRegistrations(member.id))!,
        ]);

        await deleteUnusedUploadedFilesCron();
        expect(storage.has(file.path)).toBe(true);

        await setFeatureFlag(true);
        setNight(5, 'second');
        await deleteUnusedUploadedFilesCron();
        expect(storage.has(file.path)).toBe(false);
    });
});
