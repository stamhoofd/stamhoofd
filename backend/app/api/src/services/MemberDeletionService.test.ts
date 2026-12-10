import { Image, JudicialRecord, Member, MemberFactory, OrganizationFactory } from '@stamhoofd/models';
import { JudicialRecordFile, JudicialRecordReviewDecision } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { Database } from '@stamhoofd/node-database';
import { vi } from 'vitest';
import { replayDeletionLog } from '../crons/replay-deletion-log.js';
import { MemberUserSyncer } from '../helpers/MemberUserSyncer.js';
import { DeletionLogService } from './DeletionLogService.js';
import { MemberDeletionService } from './MemberDeletionService.js';

const DAY = 24 * 60 * 60 * 1000;

describe('MemberDeletionService', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    async function createMember() {
        const organization = await new OrganizationFactory({}).create();
        const member = await new MemberFactory({ organization }).create();
        return (await Member.getByIdWithUsersAndRegistrations(member.id))!;
    }

    test('only logs the members that are deleted when a deletion fails', async () => {
        const member = await createMember();
        const otherMember = await createMember();
        vi.spyOn(MemberUserSyncer, 'onDeleteMember').mockRejectedValue(new Error('Unavailable'));

        await expect(MemberDeletionService.delete([member, otherMember])).rejects.toThrow(
            'Unavailable',
        );

        vi.restoreAllMocks();

        // The first member is finished by the replay, the second one was never started
        expect((await DeletionLogService.getAll()).map((entry) => entry.id)).toEqual([member.id]);
        await replayDeletionLog(new Date());
        expect(await Member.getByID(member.id)).toBeUndefined();
        expect(await Member.getByID(otherMember.id)).toBeDefined();
    });

    test('deletes the stored judicial record extract of the member', async () => {
        TestUtils.setEnvironment('SPACES_BUCKET', 'test-bucket');
        TestUtils.setEnvironment('SPACES_ENDPOINT', 'test.digitaloceanspaces.com');
        TestUtils.setEnvironment('SPACES_KEY', 'test-key');
        TestUtils.setEnvironment('SPACES_SECRET', 'test-secret');

        const deletedKeys: string[] = [];
        Image.s3Client = {
            send: (command: { constructor: { name: string }; input: { Key: string } }) => {
                if (command.constructor.name !== 'DeleteObjectCommand') {
                    return Promise.reject(new Error('Unexpected command ' + command.constructor.name));
                }
                deletedKeys.push(command.input.Key);
                return Promise.resolve({});
            },
        } as any;

        try {
            const member = await createMember();
            const otherMember = await createMember();

            const records: JudicialRecord[] = [];
            for (const m of [member, otherMember]) {
                const record = new JudicialRecord();
                record.memberId = m.id;
                record.identityHash = 'identity-' + m.id;
                record.reviewDecision = JudicialRecordReviewDecision.UnderReview;
                record.file = JudicialRecordFile.create({
                    reference: `judicial-records/${m.id}.pdf`,
                });
                await record.save();
                records.push(record);
            }

            await MemberDeletionService.delete([member]);

            expect(deletedKeys).toEqual([`judicial-records/${member.id}.pdf`]);
            expect(await JudicialRecord.getByID(records[0].id)).toBeUndefined();
            expect(await JudicialRecord.getByID(records[1].id)).toBeDefined();
        } finally {
            Image.s3Client = null;
        }
    });

    describe('deletion log', () => {
        test('deletes a member again when a backup brought it back', async () => {
            const member = await createMember();
            const otherMember = await createMember();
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

        test('a dry run keeps the member that came back and the log', async () => {
            const member = await createMember();
            await MemberDeletionService.delete([member]);

            // Restore the backup
            const restored = await new MemberFactory({}).create();
            await Database.update('UPDATE `members` SET `id` = ? WHERE `id` = ?', [
                member.id,
                restored.id,
            ]);

            await replayDeletionLog(new Date(Date.now() + 101 * DAY), { dryRun: true });
            expect(await DeletionLogService.getAll()).toHaveLength(1);

            await replayDeletionLog(new Date(), { dryRun: true });
            expect(await Member.getByID(member.id)).toBeDefined();
        });

        test('forgets a deletion once all backups that contain the member are gone', async () => {
            const member = await createMember();
            await MemberDeletionService.delete([member]);
            expect(await DeletionLogService.getAll()).toHaveLength(1);

            await replayDeletionLog(new Date(Date.now() + 99 * DAY));
            expect(await DeletionLogService.getAll()).toHaveLength(1);

            await replayDeletionLog(new Date(Date.now() + 101 * DAY));
            expect(await DeletionLogService.getAll()).toHaveLength(0);
        });
    });
});
