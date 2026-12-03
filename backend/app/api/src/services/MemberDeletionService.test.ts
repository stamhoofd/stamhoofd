import { Member, MemberFactory, OrganizationFactory, RegistrationFactory } from '@stamhoofd/models';
import { Database } from '@stamhoofd/node-database';
import { File, RecordFileAnswer, RecordSettings, RecordType } from '@stamhoofd/structures';
import { vi } from 'vitest';
import { FileStorageMocker } from '../../tests/helpers/FileStorageMocker.js';
import { replayDeletionLog } from '../crons/replay-deletion-log.js';
import { DeletionLogService } from './DeletionLogService.js';
import { FileDeletionService } from './FileDeletionService.js';
import { MemberDeletionService } from './MemberDeletionService.js';

const DAY = 24 * 60 * 60 * 1000;

describe('MemberDeletionService', () => {
    const storage = new FileStorageMocker();

    beforeEach(() => {
        storage.start();
    });

    afterEach(() => {
        storage.stop();
    });

    async function createMemberWithFile(file: File) {
        const organization = await new OrganizationFactory({}).create();
        const member = await new MemberFactory({ organization }).create();
        const record = RecordSettings.create({ type: RecordType.File });
        member.details.recordAnswers.set(
            record.id,
            RecordFileAnswer.create({ settings: record, file }),
        );
        await member.save();

        return (await Member.getByIdWithUsersAndRegistrations(member.id))!;
    }

    test('deletes the uploaded files of a deleted member', async () => {
        const file = storage.addFile('test/users/123/medical.pdf');
        const otherFile = storage.addFile('test/users/456/medical.pdf');
        const member = await createMemberWithFile(file);
        const otherMember = await createMemberWithFile(otherFile);

        await MemberDeletionService.delete([member]);

        expect(await Member.getByID(member.id)).toBeUndefined();
        expect(storage.has(file.path)).toBe(false);

        expect(await Member.getByID(otherMember.id)).toBeDefined();
        expect(storage.has(otherFile.path)).toBe(true);
    });

    test('keeps files that are public, stored somewhere else or outside the folder of the environment', async () => {
        const publicFile = storage.addFile('test/p/logo.png', { isPrivate: false });
        const member = await createMemberWithFile(publicFile);

        const externalFile = storage.addFile('test/users/123/external.pdf');
        externalFile.server = 'https://example.org';

        // A file of another environment that shares the storage
        const productionFile = storage.addFile('users/123/medical.pdf');

        await MemberDeletionService.delete([member]);
        await FileDeletionService.deleteFiles([externalFile, productionFile]);

        expect(storage.has(publicFile.path)).toBe(true);
        expect(storage.has(externalFile.path)).toBe(true);
        expect(storage.has(productionFile.path)).toBe(true);
    });

    test('deletes the files that were uploaded for a registration', async () => {
        const organization = await new OrganizationFactory({}).create();
        const member = await new MemberFactory({ organization }).create();
        const registration = await new RegistrationFactory({ member, organization }).create();
        const file = storage.addFile('test/users/123/permission.pdf');
        const record = RecordSettings.create({ type: RecordType.File });
        registration.recordAnswers.set(
            record.id,
            RecordFileAnswer.create({ settings: record, file }),
        );
        await registration.save();

        await MemberDeletionService.delete([
            (await Member.getByIdWithUsersAndRegistrations(member.id))!,
        ]);

        expect(await Member.getByID(member.id)).toBeUndefined();
        expect(storage.has(file.path)).toBe(false);
    });

    test('keeps the members when the files cannot be deleted, so nothing deletes them later', async () => {
        const member = await createMemberWithFile(storage.addFile('test/users/123/medical.pdf'));
        const otherMember = await createMemberWithFile(
            storage.addFile('test/users/456/medical.pdf'),
        );
        vi.spyOn(FileDeletionService, 'deleteKey').mockRejectedValue(new Error('Unavailable'));

        await expect(MemberDeletionService.delete([member, otherMember])).rejects.toThrow(
            'Unavailable',
        );
        vi.restoreAllMocks();

        expect(await DeletionLogService.getAll()).toHaveLength(0);
        await replayDeletionLog(new Date());
        expect(await Member.getByID(member.id)).toBeDefined();
        expect(await Member.getByID(otherMember.id)).toBeDefined();
    });

    describe('deletion log', () => {
        test('deletes a member again when a backup brought it back', async () => {
            const member = await createMemberWithFile(
                storage.addFile('test/users/123/medical.pdf'),
            );
            const otherMember = await createMemberWithFile(
                storage.addFile('test/users/456/medical.pdf'),
            );
            await MemberDeletionService.delete([member]);

            // Restore the backup
            const restored = await new MemberFactory({}).create();
            await Database.update('UPDATE `members` SET `id` = ? WHERE `id` = ?', [
                member.id,
                restored.id,
            ]);

            await replayDeletionLog(new Date());

            expect(await Member.getByID(member.id)).toBeUndefined();
            expect(await Member.getByID(otherMember.id)).toBeDefined();
        });

        test('forgets a deletion once all backups that contain the member are gone', async () => {
            const member = await createMemberWithFile(
                storage.addFile('test/users/123/medical.pdf'),
            );
            await MemberDeletionService.delete([member]);
            expect(await DeletionLogService.getAll()).toHaveLength(1);

            await replayDeletionLog(new Date(Date.now() + 99 * DAY));
            expect(await DeletionLogService.getAll()).toHaveLength(1);

            await replayDeletionLog(new Date(Date.now() + 101 * DAY));
            expect(await DeletionLogService.getAll()).toHaveLength(0);
        });
    });
});
