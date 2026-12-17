import { SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import type { Organization, RegistrationPeriod } from '@stamhoofd/models';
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
    MemberPlatformMembership,
    MemberResponsibilityRecord,
    MemberResponsibilityRecordFactory,
    MergedMember,
    OrganizationFactory,
    Registration,
    RegistrationFactory,
    RegistrationPeriodFactory,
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
import { GroupService } from '../GroupService.js';
import { UploadedFileService } from '../UploadedFileService.js';
import { DataRetentionMemberAnonymizer } from './DataRetentionMemberAnonymizer.js';
import { DataRetentionRegistrationAnonymizer } from './DataRetentionRegistrationAnonymizer.js';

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
    recipient.organizationId = organization.id;
    recipient.firstName = MARK;
    recipient.lastName = MARK;
    recipient.email = MARK + '@example.com';
    recipient.replacements = [Replacement.create({ token: 'firstName', value: MARK })];
    // Bounce and error messages repeat the address
    recipient.hardBounceError = `550 5.1.1 <${MARK}@example.com>: Recipient address rejected`;
    recipient.failErrorMessage = `Could not send to ${MARK}@example.com`;
    recipient.failError = new SimpleErrors(
        new SimpleError({ code: 'email_failed', message: `Could not send to ${MARK}@example.com` }),
    );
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
    // As RegisterMembersEndpoint names the item of a registration
    balanceItem.name = `${member.details.name} bij Kapoenen`;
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

    return {
        member,
        registration,
        ownAccount,
        parentAccount,
        files,
        balanceItem,
        document,
        recipient,
    };
}

/**
 * Every row that held personal data of the member, as stored in the database.
 */
async function getStoredRows({
    memberIds,
    registrationIds,
    balanceItemIds,
    organizationId,
}: {
    memberIds: string[];
    registrationIds: string[];
    balanceItemIds: string[];
    organizationId?: string;
}) {
    const rows: unknown[] = [];
    for (const [table, column] of [
        ['members', 'id'],
        ['registrations', 'memberId'],
        ['merged_members', 'mergedToId'],
        ['email_recipients', 'memberId'],
        ['audit_logs', 'objectId'],
    ] as const) {
        rows.push(...(await SQL.select().from(table).where(column, memberIds).fetch()));
    }
    // By id: anonymizing moves the registrations to other members and removes the link between the balance items and the member
    rows.push(...(await SQL.select().from('registrations').where('id', registrationIds).fetch()));
    rows.push(...(await SQL.select().from('balance_items').where('id', balanceItemIds).fetch()));
    rows.push(...(await SQL.select().from('audit_logs').where('objectId', balanceItemIds).fetch()));
    rows.push(...(await SQL.select().from('notifications').fetch()));
    // By organization: a split deletes the member, which removes the link of its recipients
    if (organizationId) {
        rows.push(
            ...(await SQL.select()
                .from('email_recipients')
                .where('organizationId', organizationId)
                .fetch()),
        );
    }
    return JSON.stringify(rows);
}

async function getMemberOf(registrationId: string) {
    const registration = (await Registration.getByID(registrationId))!;
    return (await Member.getByID(registration.memberId))!;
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

function createMembership(member: Member, period: RegistrationPeriod) {
    const membership = new MemberPlatformMembership();
    membership.memberId = member.id;
    membership.membershipTypeId = uuidv4();
    membership.organizationId = member.organizationId!;
    membership.periodId = period.id;
    membership.startDate = period.startDate;
    membership.endDate = period.endDate;
    return membership.save().then(() => membership);
}

async function createDocument(member: Member, registration: Registration | null) {
    const document = new Document();
    document.organizationId = member.organizationId!;
    document.templateId = (await new DocumentTemplateFactory({ groups: [] }).create()).id;
    document.memberId = member.id;
    document.registrationId = registration?.id ?? null;
    await document.save();
    return document;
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
        const { member, registration, balanceItem } = await createFilledMember(organization);
        const ids = {
            memberIds: [member.id],
            registrationIds: [registration.id],
            balanceItemIds: [balanceItem.id],
            organizationId: organization.id,
        };
        expect(await getStoredRows(ids)).toContain(MARK);

        await DataRetentionMemberAnonymizer.anonymize(member.id);

        const anonymizedMember = await getMemberOf(registration.id);
        const stored = await getStoredRows({ ...ids, memberIds: [member.id, anonymizedMember.id] });
        expect(stored).not.toContain(MARK);
        expect(stored).not.toContain('2010-05-05');

        expect(anonymizedMember.anonymizedAt).toBeInstanceOf(Date);
        expect(anonymizedMember.details.recordAnswers.size).toBe(0);
        expect(anonymizedMember.details.parents).toHaveLength(0);
        expect((await Registration.getByID(registration.id))!.recordAnswers.size).toBe(0);
    });

    test('The postal code and the birth year are kept', async () => {
        const organization = await new OrganizationFactory({}).create();
        const { member, registration } = await createFilledMember(organization);

        await DataRetentionMemberAnonymizer.anonymize(member.id);

        const reloaded = await getMemberOf(registration.id);
        expect(reloaded.organizationId).toBe(organization.id);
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
        const { member, registration, balanceItem } = await createFilledMember(organization);
        const backup = (await Member.getByID(member.id))!.details.clone();
        const backupAnswers = (await Registration.getByID(registration.id))!.recordAnswers;

        await DataRetentionMemberAnonymizer.anonymize(member.id);
        expect((await DeletionLogService.getAll()).map((entry) => [entry.type, entry.id])).toEqual([
            ['anonymized-member', member.id],
        ]);

        // Restore the backup: the member comes back, with its registration
        const restored = new Member();
        restored.id = member.id;
        restored.organizationId = organization.id;
        restored.details = backup;
        await restored.save();
        const restoredRegistration = (await Registration.getByID(registration.id))!;
        restoredRegistration.memberId = member.id;
        restoredRegistration.recordAnswers = backupAnswers;
        await restoredRegistration.save();
        const ids = {
            memberIds: [member.id],
            registrationIds: [registration.id],
            balanceItemIds: [balanceItem.id],
        };
        expect(await getStoredRows(ids)).toContain(MARK);

        // Data retention entries are replayed from the next night
        await replayDeletionLog(new Date(Date.now() + 24 * 60 * 60 * 1000));

        expect(await Member.getByID(member.id)).toBeUndefined();
        const anonymizedMember = await getMemberOf(registration.id);
        expect(anonymizedMember.anonymizedAt).toBeInstanceOf(Date);
        expect(
            await getStoredRows({ ...ids, memberIds: [member.id, anonymizedMember.id] }),
        ).not.toContain(MARK);
    });

    test('The bookkeeping and the registrations stay the same', async () => {
        const organization = await new OrganizationFactory({}).create();
        const { member, registration, balanceItem } = await createFilledMember(organization);
        const before = await getBookkeeping([balanceItem.id]);

        await DataRetentionMemberAnonymizer.anonymize(member.id);

        expect(await getBookkeeping([balanceItem.id])).toEqual(before);
        const moved = (await Registration.getByID(registration.id))!;
        expect(moved.groupId).toBe(registration.groupId);
        expect(moved.registeredAt).toEqual(registration.registeredAt);
        expect(await Registration.select().where('groupId', registration.groupId).count()).toBe(1);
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
        expect(reloaded.name).toBe('Geanonimiseerd lid bij Kapoenen');
        expect(
            JSON.stringify(
                await SQL.select().from('balance_items').where('id', balanceItem.id).fetch(),
            ),
        ).not.toContain(member.id);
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

    test('Anonymizing the anonymized member of a registration again changes nothing', async () => {
        const organization = await new OrganizationFactory({}).create();
        const { member, registration, balanceItem } = await createFilledMember(organization);

        await DataRetentionMemberAnonymizer.anonymize(member.id);
        const anonymizedMember = await getMemberOf(registration.id);
        const ids = {
            memberIds: [anonymizedMember.id],
            registrationIds: [registration.id],
            balanceItemIds: [balanceItem.id],
        };
        const first = await getStoredRows(ids);

        await DataRetentionMemberAnonymizer.anonymize(anonymizedMember.id);

        expect((await getMemberOf(registration.id)).id).toBe(anonymizedMember.id);
        // Only updatedAt may differ
        const strip = (json: string) => json.replace(/"updatedAt":"[^"]*"/g, '');
        expect(strip(await getStoredRows(ids))).toEqual(strip(first));
    });

    test('Each registration gets its own anonymized member, and documents and memberships go with them', async () => {
        const organization = await new OrganizationFactory({}).create();
        const periods = await Promise.all(
            [2023, 2024, 2025, 2026].map((year) =>
                new RegistrationPeriodFactory({
                    organization,
                    startDate: new Date(year, 8, 1),
                    endDate: new Date(year + 1, 7, 31),
                }).create(),
            ),
        );
        const member = await new MemberFactory({ organization }).create();
        const groups = await Promise.all(
            [periods[0], periods[0], periods[1], periods[2]].map((period) =>
                new GroupFactory({ organization, period }).create(),
            ),
        );
        const registrations: Registration[] = [];
        for (const group of groups) {
            registrations.push(await new RegistrationFactory({ member, group }).create());
        }
        const registrationDocument = await createDocument(member, registrations[1]);
        const looseDocument = await createDocument(member, null);
        const membershipWithRegistration = await createMembership(member, periods[1]);
        const membershipWithoutRegistration = await createMembership(member, periods[3]);
        await new MemberResponsibilityRecordFactory({
            member,
            organizationId: organization.id,
        }).create();

        await DataRetentionMemberAnonymizer.anonymize(member.id);

        expect(await Member.getByID(member.id)).toBeUndefined();
        const anonymizedMembers = await Promise.all(registrations.map((r) => getMemberOf(r.id)));
        expect(new Set(anonymizedMembers.map((m) => m.id)).size).toBe(4);
        for (const [index, anonymizedMember] of anonymizedMembers.entries()) {
            expect(anonymizedMember.anonymizedAt).toBeInstanceOf(Date);
            expect(await Registration.select().where('memberId', anonymizedMember.id).count()).toBe(
                1,
            );
            expect(await Registration.select().where('groupId', groups[index].id).count()).toBe(1);
            expect(
                (await GroupService.updateOccupancy(groups[index].id))!.settings.registeredMembers,
            ).toBe(1);
        }

        expect((await Document.getByID(registrationDocument.id))!.memberId).toBe(
            anonymizedMembers[1].id,
        );
        // The first registration by creation date: these were created in the same second
        expect(anonymizedMembers.map((m) => m.id)).toContain(
            (await Document.getByID(looseDocument.id))!.memberId,
        );

        expect(
            (await MemberPlatformMembership.getByID(membershipWithRegistration.id))!.memberId,
        ).toBe(anonymizedMembers[2].id);
        const ownMember = (await Member.getByID(
            (await MemberPlatformMembership.getByID(membershipWithoutRegistration.id))!.memberId,
        ))!;
        expect(ownMember.anonymizedAt).toBeInstanceOf(Date);
        expect(anonymizedMembers.map((m) => m.id)).not.toContain(ownMember.id);
        expect(await Registration.select().where('memberId', ownMember.id).count()).toBe(0);

        expect(await MemberResponsibilityRecord.select().where('memberId', member.id).count()).toBe(
            0,
        );
    });

    test('A registration that was never completed is deleted instead of getting its own anonymized member', async () => {
        const organization = await new OrganizationFactory({}).create();
        const member = await new MemberFactory({ organization }).create();
        const completed = await new RegistrationFactory({ member, organization }).create();
        const incomplete = await new RegistrationFactory({ member, organization }).create();
        incomplete.registeredAt = null;
        await incomplete.save();

        await DataRetentionMemberAnonymizer.anonymize(member.id);

        expect(await Registration.getByID(incomplete.id)).toBeUndefined();
        expect((await getMemberOf(completed.id)).anonymizedAt).toBeInstanceOf(Date);
        expect(await Member.select().where('organizationId', organization.id).count()).toBe(1);
    });

    test('A split that fails halfway is finished by the next run', async () => {
        const organization = await new OrganizationFactory({}).create();
        const member = await new MemberFactory({ organization }).create();
        const registrations: Registration[] = [];
        for (let i = 0; i < 3; i++) {
            const group = await new GroupFactory({ organization }).create();
            registrations.push(await new RegistrationFactory({ member, group }).create());
        }

        const move = DataRetentionRegistrationAnonymizer.moveRegistration.bind(
            DataRetentionRegistrationAnonymizer,
        );
        let moves = 0;
        const spy = vi
            .spyOn(DataRetentionRegistrationAnonymizer, 'moveRegistration')
            .mockImplementation(async (...args) => {
                moves++;
                if (moves === 2) {
                    throw new Error('Failed halfway');
                }
                return await move(...args);
            });
        await expect(DataRetentionMemberAnonymizer.anonymize(member.id)).rejects.toThrow(
            'Failed halfway',
        );
        spy.mockRestore();

        // Not marked as anonymized, so the planner and the replay still pick it up
        expect((await Member.getByID(member.id))!.anonymizedAt).toBeNull();

        await DataRetentionMemberAnonymizer.anonymize(member.id);

        expect(await Member.getByID(member.id)).toBeUndefined();
        const anonymizedMembers = await Promise.all(registrations.map((r) => getMemberOf(r.id)));
        expect(new Set(anonymizedMembers.map((m) => m.id)).size).toBe(3);
        expect(anonymizedMembers.every((m) => m.anonymizedAt !== null)).toBe(true);
    });

    test('A member without registrations stays one anonymized member', async () => {
        const organization = await new OrganizationFactory({}).create();
        const period = await new RegistrationPeriodFactory({}).create();
        const member = await new MemberFactory({ organization }).create();
        const document = await createDocument(member, null);
        const membership = await createMembership(member, period);
        await new MemberResponsibilityRecordFactory({
            member,
            organizationId: organization.id,
        }).create();

        await DataRetentionMemberAnonymizer.anonymize(member.id);

        expect((await Member.getByID(member.id))!.anonymizedAt).toBeInstanceOf(Date);
        expect((await Document.getByID(document.id))!.memberId).toBe(member.id);
        expect((await MemberPlatformMembership.getByID(membership.id))!.memberId).toBe(member.id);
        expect(await MemberResponsibilityRecord.select().where('memberId', member.id).count()).toBe(
            0,
        );
    });
});
