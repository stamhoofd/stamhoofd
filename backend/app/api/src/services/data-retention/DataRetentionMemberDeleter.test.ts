import {
    AuditLog,
    BalanceItem,
    BalanceItemFactory,
    Document,
    DocumentTemplateFactory,
    GroupFactory,
    Member,
    MemberFactory,
    MemberPlatformMembership,
    OrganizationFactory,
    Registration,
    RegistrationFactory,
} from '@stamhoofd/models';
import {
    AuditLogReplacement,
    AuditLogReplacementType,
    AuditLogType,
    BalanceItemRelation,
    BalanceItemRelationType,
    BalanceItemStatus,
    MemberDetails,
    TranslatedString,
} from '@stamhoofd/structures';
import { Database } from '@stamhoofd/node-database';
import { v4 as uuidv4 } from 'uuid';

import { FileStorageMocker } from '../../../tests/helpers/FileStorageMocker.js';
import { replayDeletionLog } from '../../crons/replay-deletion-log.js';
import { DeletionLogService } from '../DeletionLogService.js';
import { DataRetentionMemberDeleter } from './DataRetentionMemberDeleter.js';
import { DataRetentionRegistrationDeleter } from './DataRetentionRegistrationDeleter.js';

const storage = new FileStorageMocker();

async function createMember() {
    const organization = await new OrganizationFactory({}).create();
    const member = await new MemberFactory({ organization }).create();
    member.details = MemberDetails.create({ firstName: 'Jan', lastName: 'Peeters' });
    await member.save();

    const group = await new GroupFactory({ organization }).create();
    const registration = await new RegistrationFactory({ member, group }).create();

    const membership = new MemberPlatformMembership();
    membership.memberId = member.id;
    membership.membershipTypeId = uuidv4();
    membership.organizationId = organization.id;
    membership.periodId = organization.periodId;
    membership.startDate = new Date('2018-01-01');
    membership.endDate = new Date('2018-12-31');
    await membership.save();

    const balanceItem = await new BalanceItemFactory({
        organizationId: organization.id,
        memberId: member.id,
        registrationId: registration.id,
        amount: 1,
        unitPrice: 40_00,
        pricePaid: 0,
    }).create();
    balanceItem.relations = new Map([
        [
            BalanceItemRelationType.Member,
            BalanceItemRelation.create({
                id: member.id,
                name: new TranslatedString('Jan Peeters'),
            }),
        ],
    ]);
    await balanceItem.save();

    const template = await new DocumentTemplateFactory({ groups: [group] }).create();
    const document = new Document();
    document.organizationId = organization.id;
    document.templateId = template.id;
    document.memberId = member.id;
    await document.save();

    const log = new AuditLog();
    log.type = AuditLogType.MemberEdited;
    log.organizationId = organization.id;
    log.objectId = member.id;
    log.replacements = new Map([
        [
            'm',
            AuditLogReplacement.create({
                id: member.id,
                value: 'Jan Peeters',
                type: AuditLogReplacementType.Member,
            }),
        ],
    ]);
    await log.save();

    return { member, registration, balanceItem, document, membership };
}

describe('DataRetentionMemberDeleter', () => {
    beforeEach(() => {
        storage.start();
    });

    afterEach(() => {
        storage.stop();
    });

    test('Deletes the member with its registrations, memberships, documents and logs', async () => {
        const { member, registration, document, membership } = await createMember();

        await DataRetentionMemberDeleter.delete(member.id);

        expect(await Member.getByID(member.id)).toBeUndefined();
        expect(await Registration.getByID(registration.id)).toBeUndefined();
        expect(await MemberPlatformMembership.getByID(membership.id)).toBeUndefined();
        expect(await Document.getByID(document.id)).toBeUndefined();
        expect(await AuditLog.select().where('objectId', member.id).count()).toBe(0);
    });

    test('Balance items stay with their amounts and status, without the member', async () => {
        const { member, balanceItem } = await createMember();

        await DataRetentionMemberDeleter.delete(member.id);

        const kept = (await BalanceItem.getByID(balanceItem.id))!;
        expect(kept).toBeDefined();
        expect(kept.memberId).toBeNull();
        expect(kept.registrationId).toBeNull();
        expect(kept.status).toBe(BalanceItemStatus.Due);
        expect(kept.priceOpen).toBe(40_00);
        expect(JSON.stringify(kept.relations.get(BalanceItemRelationType.Member))).not.toContain(
            'Jan',
        );
    });

    test('A member that a restored backup brought back is deleted again, and keeps the balance items', async () => {
        const { member, balanceItem } = await createMember();

        await DataRetentionMemberDeleter.delete(member.id);
        // Only the deletion: deleting it again also anonymizes what stays
        expect(
            (await DeletionLogService.getAll())
                .filter((entry) => entry.id === member.id)
                .map((entry) => entry.type),
        ).toEqual(['retention-deleted-member']);

        // Restore the backup
        const restored = await new MemberFactory({}).create();
        await Database.update('UPDATE `members` SET `id` = ? WHERE `id` = ?', [
            member.id,
            restored.id,
        ]);
        const item = (await BalanceItem.getByID(balanceItem.id))!;
        item.memberId = member.id;
        await item.save();

        // Data retention entries are replayed from the next night
        await replayDeletionLog(new Date(Date.now() + 24 * 60 * 60 * 1000));

        expect(await Member.getByID(member.id)).toBeUndefined();
        expect((await BalanceItem.getByID(balanceItem.id))?.status).toBe(BalanceItemStatus.Due);
    });
});

describe('DataRetentionRegistrationDeleter', () => {
    beforeEach(() => {
        storage.start();
    });

    afterEach(() => {
        storage.stop();
    });

    test('Deletes a registration that was never completed', async () => {
        const { registration } = await createMember();
        registration.registeredAt = null;
        await registration.save();

        await DataRetentionRegistrationDeleter.delete(registration.id);

        expect(await Registration.getByID(registration.id)).toBeUndefined();
    });

    test('Keeps a registration that was completed after it was planned', async () => {
        const { registration } = await createMember();

        await DataRetentionRegistrationDeleter.delete(registration.id);

        expect(await Registration.getByID(registration.id)).toBeDefined();
        expect((await DeletionLogService.getAll()).map((entry) => entry.id)).not.toContain(
            registration.id,
        );
    });
});
