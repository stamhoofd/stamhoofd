import {
    BalanceItem,
    BalanceItemFactory,
    Document,
    DocumentTemplateFactory,
    GroupFactory,
    Member,
    MemberFactory,
    OrganizationFactory,
    Registration,
    RegistrationFactory,
} from '@stamhoofd/models';
import { Address, MemberDetails, RecordAnswer, RecordSettings, RecordTextAnswer, RecordType } from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';

import { FileStorageMocker } from '../../../tests/helpers/FileStorageMocker.js';
import { replayDeletionLog } from '../../crons/replay-deletion-log.js';
import { DeletionLogService } from '../DeletionLogService.js';
import { DataRetentionRegistrationAnonymizer } from './DataRetentionRegistrationAnonymizer.js';

const storage = new FileStorageMocker();

async function createRegisteredMember() {
    const organization = await new OrganizationFactory({}).create();
    const member = await new MemberFactory({ organization }).create();
    member.details = MemberDetails.create({
        firstName: 'Zorro',
        lastName: 'Retentie',
        birthDay: new Date('2010-05-05T12:00:00.000Z'),
        address: Address.create({ street: 'Straat', number: '1', postalCode: '9000', city: 'Gent', country: Country.Belgium }),
    });
    await member.save();

    const group = await new GroupFactory({ organization }).create();
    const registration = await new RegistrationFactory({ member, group }).create();
    const endDate = new Date('2025-08-31T22:00:00.000Z');
    registration.endDate = endDate;
    const answer = RecordTextAnswer.create({
        settings: RecordSettings.create({ type: RecordType.Text }),
        value: 'Zorro',
    }) as RecordAnswer;
    registration.recordAnswers = new Map([[answer.settings.id, answer]]);
    await registration.save();

    const otherRegistration = await new RegistrationFactory({ member, organization }).create();

    const document = new Document();
    document.organizationId = organization.id;
    document.templateId = (await new DocumentTemplateFactory({ groups: [group] }).create()).id;
    document.memberId = member.id;
    document.registrationId = registration.id;
    await document.save();

    const balanceItem = await new BalanceItemFactory({
        organizationId: organization.id,
        memberId: member.id,
        registrationId: registration.id,
        amount: 1,
        unitPrice: 10_00,
        pricePaid: 10_00,
    }).create();

    return { member, registration, otherRegistration, document, balanceItem, endDate };
}

describe('DataRetentionRegistrationAnonymizer', () => {
    beforeEach(() => {
        storage.start();
    });

    afterEach(() => {
        storage.stop();
    });

    test('A registration of an active member moves to its own anonymized member, with its documents', async () => {
        const { member, registration, otherRegistration, document, balanceItem, endDate } = await createRegisteredMember();

        await DataRetentionRegistrationAnonymizer.anonymize(registration.id);

        const moved = (await Registration.getByID(registration.id))!;
        expect(moved.memberId).not.toBe(member.id);
        expect(moved.recordAnswers.size).toBe(0);
        const anonymizedMember = (await Member.getByID(moved.memberId))!;
        expect(anonymizedMember.anonymizedAt).toBeInstanceOf(Date);
        expect(anonymizedMember.organizationId).toBe(member.organizationId);
        expect(anonymizedMember.details.name).toBe('');
        expect(anonymizedMember.details.birthDay?.getFullYear()).toBe(2010);
        expect(anonymizedMember.details.address?.postalCode).toBe('9000');
        expect(anonymizedMember.details.address?.street).toBe('');

        expect((await Document.getByID(document.id))!.memberId).toBe(anonymizedMember.id);

        // The balance item of the member no longer leads to the anonymized registration
        const reloadedItem = (await BalanceItem.getByID(balanceItem.id))!;
        expect(reloadedItem.memberId).toBe(member.id);
        expect(reloadedItem.registrationId).toBeNull();

        // The member keeps its other registration, and its terms do not start sooner
        const reloadedMember = (await Member.getByID(member.id))!;
        expect(reloadedMember.anonymizedAt).toBeNull();
        expect(reloadedMember.details.firstName).toBe('Zorro');
        expect(reloadedMember.lastDeletedRegistrationEndAt).toEqual(endDate);
        expect((await Registration.getByID(otherRegistration.id))!.memberId).toBe(member.id);
    });

    test('A registration that is already on its own anonymized member stays there', async () => {
        const { registration } = await createRegisteredMember();

        await DataRetentionRegistrationAnonymizer.anonymize(registration.id);
        const anonymizedMemberId = (await Registration.getByID(registration.id))!.memberId;
        const logged = await DeletionLogService.getAll();

        await DataRetentionRegistrationAnonymizer.anonymize(registration.id);

        expect((await Registration.getByID(registration.id))!.memberId).toBe(anonymizedMemberId);
        // Not logged again, which would keep the entry in the log forever
        expect((await DeletionLogService.getAll()).map(e => e.deletedAt)).toEqual(logged.map(e => e.deletedAt));
    });

    test('A registration that a restored backup brought back to the member is moved again', async () => {
        const { member, registration } = await createRegisteredMember();
        const backupAnswers = (await Registration.getByID(registration.id))!.recordAnswers;

        await DataRetentionRegistrationAnonymizer.anonymize(registration.id);
        expect((await DeletionLogService.getAll()).map((entry) => [entry.type, entry.id])).toEqual([
            ['anonymized-registration', registration.id],
        ]);

        // Restore the backup
        const restored = (await Registration.getByID(registration.id))!;
        restored.memberId = member.id;
        restored.recordAnswers = backupAnswers;
        await restored.save();

        await replayDeletionLog(new Date());

        const moved = (await Registration.getByID(registration.id))!;
        expect(moved.memberId).not.toBe(member.id);
        expect(moved.recordAnswers.size).toBe(0);
        expect((await Member.getByID(moved.memberId))!.anonymizedAt).toBeInstanceOf(Date);
    });
});
