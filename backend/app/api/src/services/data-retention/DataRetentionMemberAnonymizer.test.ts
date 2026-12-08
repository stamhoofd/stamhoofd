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

import { FileStorageService } from '../FileStorageService.js';
import { DataRetentionMemberAnonymizer } from './DataRetentionMemberAnonymizer.js';

/**
 * Put in every field that holds personal data: after anonymizing it may not appear anywhere.
 */
const MARK = 'Zorro4815';

function textAnswer(value: string) {
    const answer = RecordAnswer.createDefaultAnswer(
        RecordSettings.create({ type: RecordType.Text }),
    ) as RecordTextAnswer;
    answer.value = value;
    return answer;
}

function fileAnswer(path: string) {
    const answer = RecordAnswer.createDefaultAnswer(
        RecordSettings.create({ type: RecordType.File }),
    ) as RecordFileAnswer;
    answer.file = new File({
        id: path,
        server: 'https://files.example.com',
        path,
        size: 10,
        name: path,
        isPrivate: true,
        signedUrl: null,
        signature: null,
    });
    return answer;
}

function answers(...list: RecordAnswer[]) {
    return new Map(list.map((answer) => [answer.settings.id, answer]));
}

function createFilledDetails() {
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
            fileAnswer('member-file'),
            fileAnswer('document-file'),
        ),
    });
}

async function createFilledMember(organization: Organization) {
    const member = await new MemberFactory({ organization }).create();
    member.details = createFilledDetails();
    await member.save();

    const registration = await new RegistrationFactory({ member, organization }).create();
    registration.recordAnswers = answers(textAnswer(MARK), fileAnswer('registration-file'));
    await registration.save();

    const duplicate = await new MemberFactory({ organization }).create();
    duplicate.details = createFilledDetails();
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
    document.data.fieldAnswers = answers(fileAnswer('document-file'));
    await document.save();

    return { member, ownAccount, parentAccount };
}

/**
 * Every row that held personal data of the member, as stored in the database.
 */
async function getStoredRows(memberId: string) {
    const rows: unknown[] = [];
    for (const [table, column] of [
        ['members', 'id'],
        ['registrations', 'memberId'],
        ['merged_members', 'mergedToId'],
        ['email_recipients', 'memberId'],
        ['balance_items', 'memberId'],
        ['audit_logs', 'objectId'],
    ] as const) {
        rows.push(...(await SQL.select().from(table).where(column, memberId).fetch()));
    }
    rows.push(...(await SQL.select().from('notifications').fetch()));
    return JSON.stringify(rows);
}

async function getBookkeeping(memberId: string) {
    const items = await BalanceItem.select().where('memberId', memberId).fetch();
    return items.map((item) => ({
        id: item.id,
        amount: item.amount,
        unitPrice: item.unitPrice,
        pricePaid: item.pricePaid,
        priceOpen: item.priceOpen,
        status: item.status,
    }));
}

describe('DataRetentionMemberAnonymizer', () => {
    let deletedFiles: string[];

    beforeEach(() => {
        deletedFiles = [];
        vi.spyOn(FileStorageService, 'deleteFile').mockImplementation(async (file) => {
            deletedFiles.push(file.path);
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    test('No personal data of the member remains in any row that held it', async () => {
        const organization = await new OrganizationFactory({}).create();
        const { member } = await createFilledMember(organization);
        expect(await getStoredRows(member.id)).toContain(MARK);

        await DataRetentionMemberAnonymizer.anonymize(member.id);

        const stored = await getStoredRows(member.id);
        expect(stored).not.toContain(MARK);
        expect(stored).not.toContain('2010-05-05');

        const reloaded = (await Member.getByID(member.id))!;
        expect(reloaded.anonymizedAt).toBeInstanceOf(Date);
        expect(reloaded.details.recordAnswers.size).toBe(0);
        expect(reloaded.details.parents).toHaveLength(0);
    });

    test('The bookkeeping and the registrations stay the same', async () => {
        const organization = await new OrganizationFactory({}).create();
        const { member } = await createFilledMember(organization);
        const before = await getBookkeeping(member.id);

        await DataRetentionMemberAnonymizer.anonymize(member.id);

        expect(await getBookkeeping(member.id)).toEqual(before);
        expect(await Registration.select().where('memberId', member.id).count()).toBe(1);
    });

    test('Uploaded files are deleted, except the ones a document of the member still uses', async () => {
        const organization = await new OrganizationFactory({}).create();
        const { member } = await createFilledMember(organization);

        await DataRetentionMemberAnonymizer.anonymize(member.id);

        expect(deletedFiles.sort()).toEqual(['member-file', 'registration-file']);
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

    test('A file that cannot be deleted leaves the member as it was, to try again later', async () => {
        const organization = await new OrganizationFactory({}).create();
        const { member } = await createFilledMember(organization);
        vi.spyOn(FileStorageService, 'deleteFile').mockRejectedValue(
            new Error('Storage unavailable'),
        );

        await expect(DataRetentionMemberAnonymizer.anonymize(member.id)).rejects.toThrow(
            'Storage unavailable',
        );

        const reloaded = (await Member.getByID(member.id))!;
        expect(reloaded.anonymizedAt).toBeNull();
        expect(reloaded.details.firstName).toBe(MARK);
    });

    test('Anonymizing twice gives the same result', async () => {
        const organization = await new OrganizationFactory({}).create();
        const { member } = await createFilledMember(organization);

        await DataRetentionMemberAnonymizer.anonymize(member.id);
        const first = await getStoredRows(member.id);
        const anonymizedAt = (await Member.getByID(member.id))!.anonymizedAt;
        const deletedAfterFirst = deletedFiles.length;

        await DataRetentionMemberAnonymizer.anonymize(member.id);

        expect((await Member.getByID(member.id))!.anonymizedAt).toEqual(anonymizedAt);
        expect(deletedFiles.length).toBe(deletedAfterFirst);
        // Only updatedAt may differ
        const strip = (json: string) => json.replace(/"updatedAt":"[^"]*"/g, '');
        expect(strip(await getStoredRows(member.id))).toEqual(strip(first));
    });
});
