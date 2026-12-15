import type { Organization } from '@stamhoofd/models';
import {
    AuditLog,
    BalanceItem,
    BalanceItemFactory,
    Document,
    DocumentTemplateFactory,
    Email,
    EmailRecipient,
    GroupFactory,
    Member,
    MemberFactory,
    MergedMember,
    OrganizationFactory,
    Registration,
    RegistrationFactory,
    User,
    UserFactory,
} from '@stamhoofd/models';
import { Notification } from '@stamhoofd/models/models/Notification.js';
import { SQL } from '@stamhoofd/node-sql';
import type { RecordFileAnswer, RecordTextAnswer } from '@stamhoofd/structures';
import {
    Address,
    AuditLogPatchItem,
    AuditLogReplacement,
    AuditLogReplacementType,
    AuditLogType,
    BalanceItemRelation,
    BalanceItemRelationType,
    EmailStatus,
    EmergencyContact,
    File,
    MemberDetails,
    NamedObject,
    Parent,
    RecordAnswer,
    RecordSettings,
    RecordType,
    Replacement,
    TranslatedString,
} from '@stamhoofd/structures';

import { NotificationType } from '@stamhoofd/structures/notifications/NotificationType.js';
import { Country } from '@stamhoofd/types/Country';
import { v4 as uuidv4 } from 'uuid';

import { FileStorageMocker } from '../../../tests/helpers/FileStorageMocker.js';
import { deleteUnusedUploadedFiles } from '../../crons/delete-unused-uploaded-files.js';
import { replayDeletionLog } from '../../crons/replay-deletion-log.js';
import { DeletionLogService } from '../DeletionLogService.js';
import { UploadedFileService } from '../UploadedFileService.js';
import { DataRetentionMemberAnonymizer } from './DataRetentionMemberAnonymizer.js';

/**
 * Put in every field that holds personal data: after anonymizing it may not appear anywhere.
 */
const MARK = 'Zorro4815';

const storage = new FileStorageMocker();

/**
 * Stored and registered like an upload, so the rows that use it get a reference to it.
 */
async function uploadFile(name: string) {
    const file = storage.addFile(`test/data-retention/${uuidv4()}/${name}`, { isPrivate: true });
    await UploadedFileService.register(file, { organizationId: null, userId: null });
    return file;
}

function textAnswer(value: string) {
    const answer = RecordAnswer.createDefaultAnswer(
        RecordSettings.create({ type: RecordType.Text }),
    ) as RecordTextAnswer;
    answer.value = value;
    return answer;
}

function fileAnswer(file: File) {
    const answer = RecordAnswer.createDefaultAnswer(
        RecordSettings.create({ type: RecordType.File }),
    ) as RecordFileAnswer;
    answer.file = file;
    return answer;
}

function answers(...list: RecordAnswer[]) {
    return new Map(list.map((answer) => [answer.settings.id, answer]));
}

type UploadedFiles = { member: File; registration: File; document: File };

function createFilledDetails(files: UploadedFiles) {
    const address = Address.create({
        street: MARK,
        number: '1',
        postalCode: '9000',
        city: MARK,
        country: Country.Belgium,
    });
    return MemberDetails.create({
        firstName: MARK,
        lastName: MARK,
        // Member numbers are unique
        memberNumber: MARK + Math.random().toString(36).slice(2),
        email: MARK + '@example.com',
        alternativeEmails: [MARK + '.alt@example.com'],
        unverifiedEmails: [MARK + '.unverified@example.com'],
        unverifiedPhones: [MARK],
        unverifiedAddresses: [address],
        phone: MARK,
        notes: MARK,
        nationalRegisterNumber: MARK,
        birthDay: new Date('2010-05-05T00:00:00.000Z'),
        address,
        parents: [
            Parent.create({
                firstName: MARK,
                lastName: MARK,
                email: MARK + '.parent@example.com',
                phone: MARK,
                address,
            }),
        ],
        emergencyContacts: [EmergencyContact.create({ name: MARK, title: MARK, phone: MARK })],
        recordAnswers: answers(
            textAnswer(MARK),
            fileAnswer(files.member),
            fileAnswer(files.document),
        ),
    });
}

async function createFilledMember(organization: Organization) {
    const files: UploadedFiles = {
        member: await uploadFile('member.pdf'),
        registration: await uploadFile('registration.pdf'),
        document: await uploadFile('document.pdf'),
    };

    const member = await new MemberFactory({ organization }).create();
    member.details = createFilledDetails(files);
    await member.save();

    const registration = await new RegistrationFactory({ member, organization }).create();
    registration.recordAnswers = answers(textAnswer(MARK), fileAnswer(files.registration));
    await registration.save();

    const duplicate = await new MemberFactory({ organization }).create();
    duplicate.details = createFilledDetails(files);
    await MergedMember.fromMember(duplicate, member.id).save();

    const email = new Email();
    email.subject = 'Test';
    email.status = EmailStatus.Sent;
    email.json = {};
    email.organizationId = organization.id;
    email.sentAt = new Date();
    await email.save();
    const recipient = new EmailRecipient();
    recipient.emailId = email.id;
    recipient.memberId = member.id;
    recipient.firstName = MARK;
    recipient.lastName = MARK;
    recipient.email = MARK + '@example.com';
    recipient.replacements = [Replacement.create({ token: 'firstName', value: MARK })];
    await recipient.save();

    const balanceItem = await new BalanceItemFactory({
        organizationId: organization.id,
        memberId: member.id,
        registrationId: registration.id,
        amount: 2,
        unitPrice: 15_00,
        pricePaid: 30_00,
    }).create();
    balanceItem.relations = new Map([
        [
            BalanceItemRelationType.Member,
            BalanceItemRelation.create({ id: member.id, name: new TranslatedString(MARK) }),
        ],
    ]);
    await balanceItem.save();

    // BalanceItemLogger puts the name of the member in every log about its balance items
    const balanceItemLog = new AuditLog();
    balanceItemLog.type = AuditLogType.BalanceItemEdited;
    balanceItemLog.organizationId = organization.id;
    balanceItemLog.objectId = balanceItem.id;
    balanceItemLog.replacements = new Map([
        [
            'm',
            AuditLogReplacement.create({
                id: member.id,
                value: MARK,
                type: AuditLogReplacementType.Member,
            }),
        ],
    ]);
    await balanceItemLog.save();

    const notification = new Notification();
    notification.type = NotificationType.RegistrationCreated;
    notification.organizationId = organization.id;
    notification.payload = {};
    notification.groupResources = [NamedObject.create({ id: member.id, name: MARK })];
    await notification.save();

    const log = new AuditLog();
    log.type = AuditLogType.Unknown;
    log.organizationId = organization.id;
    log.objectId = member.id;
    log.description = MARK;
    log.patchList = [
        AuditLogPatchItem.create({
            key: AuditLogReplacement.key('firstName'),
            oldValue: AuditLogReplacement.string(MARK),
        }),
    ];
    log.replacements = new Map([
        [
            'm',
            AuditLogReplacement.create({
                id: member.id,
                value: MARK,
                type: AuditLogReplacementType.Member,
            }),
        ],
        ['t', AuditLogReplacement.create({ value: MARK, type: AuditLogReplacementType.LongText })],
    ]);
    await log.save();

    const ownAccount = await new UserFactory({ organization }).create();
    ownAccount.memberId = member.id;
    await ownAccount.save();
    const parentAccount = await new UserFactory({ organization }).create();
    await Member.users.link(member, [ownAccount, parentAccount]);

    // A document keeps the files it uses until the document itself is deleted
    const group = await new GroupFactory({ organization }).create();
    const template = await new DocumentTemplateFactory({ groups: [group] }).create();
    const document = new Document();
    document.organizationId = organization.id;
    document.templateId = template.id;
    document.memberId = member.id;
    document.data.fieldAnswers = answers(fileAnswer(files.document));
    await document.save();

    return { member, ownAccount, parentAccount, files, balanceItem };
}

/**
 * Every row that held personal data of the member, as stored in the database.
 */
async function getStoredRows(memberId: string, balanceItemIds: string[]) {
    const rows: unknown[] = [];
    for (const [table, column] of [
        ['members', 'id'],
        ['registrations', 'memberId'],
        ['merged_members', 'mergedToId'],
        ['email_recipients', 'memberId'],
        ['audit_logs', 'objectId'],
    ] as const) {
        rows.push(...(await SQL.select().from(table).where(column, memberId).fetch()));
    }
    // By id: anonymizing removes the link between the balance items and the member
    rows.push(...(await SQL.select().from('balance_items').where('id', balanceItemIds).fetch()));
    rows.push(...(await SQL.select().from('audit_logs').where('objectId', balanceItemIds).fetch()));
    rows.push(...(await SQL.select().from('notifications').fetch()));
    return JSON.stringify(rows);
}

async function getBookkeeping(balanceItemIds: string[]) {
    const items = await BalanceItem.select().where('id', balanceItemIds).fetch();
    return items.map((item) => ({
        id: item.id,
        amount: item.amount,
        unitPrice: item.unitPrice,
        pricePaid: item.pricePaid,
        priceOpen: item.priceOpen,
        status: item.status,
        organizationId: item.organizationId,
        relations: [...item.relations.keys()],
    }));
}

describe('DataRetentionMemberAnonymizer', () => {
    beforeEach(() => {
        storage.start();
    });

    afterEach(() => {
        storage.stop();
    });

    test('No personal data of the member remains in any row that held it', async () => {
        const organization = await new OrganizationFactory({}).create();
        const { member, balanceItem } = await createFilledMember(organization);
        expect(await getStoredRows(member.id, [balanceItem.id])).toContain(MARK);

        await DataRetentionMemberAnonymizer.anonymize(member.id);

        const stored = await getStoredRows(member.id, [balanceItem.id]);
        expect(stored).not.toContain(MARK);
        expect(stored).not.toContain('2010-05-05');

        const reloaded = (await Member.getByID(member.id))!;
        expect(reloaded.anonymizedAt).toBeInstanceOf(Date);
        expect(reloaded.details.recordAnswers.size).toBe(0);
        expect(reloaded.details.parents).toHaveLength(0);
    });

    test('The postal code and the birth year are kept', async () => {
        const organization = await new OrganizationFactory({}).create();
        const { member } = await createFilledMember(organization);

        await DataRetentionMemberAnonymizer.anonymize(member.id);

        const reloaded = (await Member.getByID(member.id))!;
        expect(reloaded.details.address?.postalCode).toBe('9000');
        expect(reloaded.details.address?.country).toBe(Country.Belgium);
        expect(reloaded.details.address?.street).toBe('');
        expect(reloaded.details.address?.city).toBe('');
        expect(reloaded.details.birthDay?.toISOString()).toBe('2010-01-01T12:00:00.000Z');
        expect(reloaded.birthDay).toBe('2010-01-01');
        expect(reloaded.details.trackedAgeForYear(2026)).toBe(16);
    });

    test('A member that a restored backup brought back is anonymized again', async () => {
        const organization = await new OrganizationFactory({}).create();
        const { member, balanceItem } = await createFilledMember(organization);
        const backup = (await Member.getByID(member.id))!.details.clone();

        await DataRetentionMemberAnonymizer.anonymize(member.id);
        expect((await DeletionLogService.getAll()).map((entry) => [entry.type, entry.id])).toEqual([
            ['anonymized-member', member.id],
        ]);

        // Restore the backup
        const restored = (await Member.getByID(member.id))!;
        restored.details = backup;
        restored.anonymizedAt = null;
        await restored.save();
        expect(await getStoredRows(member.id, [balanceItem.id])).toContain(MARK);

        await replayDeletionLog(new Date());

        expect(await getStoredRows(member.id, [balanceItem.id])).not.toContain(MARK);
        expect((await Member.getByID(member.id))!.anonymizedAt).toBeInstanceOf(Date);
    });

    test('The bookkeeping and the registrations stay the same', async () => {
        const organization = await new OrganizationFactory({}).create();
        const { member, balanceItem } = await createFilledMember(organization);
        const before = await getBookkeeping([balanceItem.id]);

        await DataRetentionMemberAnonymizer.anonymize(member.id);

        expect(await getBookkeeping([balanceItem.id])).toEqual(before);
        expect(await Registration.select().where('memberId', member.id).count()).toBe(1);
    });

    test('A balance item no longer leads to the member or its registration', async () => {
        const organization = await new OrganizationFactory({}).create();
        const { member, balanceItem } = await createFilledMember(organization);

        await DataRetentionMemberAnonymizer.anonymize(member.id);

        const reloaded = (await BalanceItem.getByID(balanceItem.id))!;
        expect(reloaded.memberId).toBeNull();
        expect(reloaded.registrationId).toBeNull();
        expect(reloaded.relations.get(BalanceItemRelationType.Member)?.name.toString()).toBe(
            'Geanonimiseerd lid',
        );
        expect(JSON.stringify(await SQL.select().from('balance_items').where('id', balanceItem.id).fetch())).not.toContain(member.id);
    });

    test('Uploaded files are deleted by the nightly cleanup, except the ones a document of the member still uses', async () => {
        const organization = await new OrganizationFactory({}).create();
        const { member, files } = await createFilledMember(organization);

        await DataRetentionMemberAnonymizer.anonymize(member.id);
        await deleteUnusedUploadedFiles(new Date());

        expect(storage.has(files.member.path)).toBe(false);
        expect(storage.has(files.registration.path)).toBe(false);
        expect(storage.has(files.document.path)).toBe(true);
    });

    test('Accounts are unlinked, but never deleted', async () => {
        const organization = await new OrganizationFactory({}).create();
        const { member, ownAccount, parentAccount } = await createFilledMember(organization);

        await DataRetentionMemberAnonymizer.anonymize(member.id);

        const links = await SQL.select()
            .from('_members_users')
            .where('membersId', member.id)
            .fetch();
        expect(links).toHaveLength(0);
        expect((await User.getByID(ownAccount.id))?.memberId).toBeNull();
        expect(await User.getByID(parentAccount.id)).toBeDefined();
    });

    test('Anonymizing twice gives the same result', async () => {
        const organization = await new OrganizationFactory({}).create();
        const { member, balanceItem } = await createFilledMember(organization);

        await DataRetentionMemberAnonymizer.anonymize(member.id);
        const first = await getStoredRows(member.id, [balanceItem.id]);
        const anonymizedAt = (await Member.getByID(member.id))!.anonymizedAt;

        await DataRetentionMemberAnonymizer.anonymize(member.id);

        expect((await Member.getByID(member.id))!.anonymizedAt).toEqual(anonymizedAt);
        // Only updatedAt may differ
        const strip = (json: string) => json.replace(/"updatedAt":"[^"]*"/g, '');
        expect(strip(await getStoredRows(member.id, [balanceItem.id]))).toEqual(strip(first));
    });
});
