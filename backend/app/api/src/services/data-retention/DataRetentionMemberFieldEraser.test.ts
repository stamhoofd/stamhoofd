import {
    AuditLog,
    Member,
    MemberFactory,
    OrganizationFactory,
    Registration,
    RegistrationFactory,
} from '@stamhoofd/models';
import type { RecordTextAnswer } from '@stamhoofd/structures';
import {
    Address,
    AuditLogPatchItem,
    AuditLogReplacement,
    AuditLogReplacementType,
    AuditLogType,
    DataRetentionMemberField,
    EmergencyContact,
    Gender,
    MemberDetails,
    Parent,
    RecordAnswer,
    RecordSettings,
    RecordType,
    TranslatedString,
    UitpasNumberDetails,
} from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';

import { DataRetentionMemberFieldEraser } from './DataRetentionMemberFieldEraser.js';

function textAnswer(id: string, value: string) {
    const answer = RecordAnswer.createDefaultAnswer(
        RecordSettings.create({ id, name: TranslatedString.create(id), type: RecordType.Text }),
    ) as RecordTextAnswer;
    answer.value = value;
    return answer;
}

async function createMember() {
    const organization = await new OrganizationFactory({}).create();
    const member = await new MemberFactory({ organization }).create();
    member.details = MemberDetails.create({
        firstName: 'Jan',
        lastName: 'Peeters',
        gender: Gender.Male,
        birthDay: new Date('2012-07-14T10:00:00.000Z'),
        nationalRegisterNumber: '12.07.14-123.45',
        email: 'jan@example.com',
        alternativeEmails: ['jan.alt@example.com'],
        phone: '+32 470 12 34 56',
        address: Address.create({
            street: 'Kerkstraat',
            number: '1',
            postalCode: '9000',
            city: 'Gent',
            country: Country.Belgium,
        }),
        parents: [Parent.create({ firstName: 'An', lastName: 'Peeters' })],
        emergencyContacts: [
            EmergencyContact.create({ name: 'Piet', title: 'Oom', phone: '+32 470 00 00 00' }),
        ],
        uitpasNumberDetails: UitpasNumberDetails.create({ uitpasNumber: '0900000031618' }),
        recordAnswers: new Map([
            ['medical', textAnswer('medical', 'Allergie')],
            ['totem', textAnswer('totem', 'Wakkere Wolf')],
        ]),
    });
    await member.save();
    return { organization, member };
}

describe('DataRetentionMemberFieldEraser', () => {
    test('Erases only the given fields and answers', async () => {
        const { member } = await createMember();

        await DataRetentionMemberFieldEraser.eraseMemberData(member.id, {
            fields: [
                DataRetentionMemberField.NationalRegisterNumber,
                DataRetentionMemberField.Phone,
            ],
            recordIds: ['medical'],
        });

        const details = (await Member.getByID(member.id))!.details;
        expect(details.nationalRegisterNumber).toBeNull();
        expect(details.phone).toBeNull();
        expect([...details.recordAnswers.keys()]).toEqual(['totem']);

        expect(details.firstName).toBe('Jan');
        expect(details.email).toBe('jan@example.com');
        expect(details.parents).toHaveLength(1);
        expect(details.address?.street).toBe('Kerkstraat');
    });

    test('Erasing the address and birth date keeps the postal code and the birth year', async () => {
        const { member } = await createMember();

        await DataRetentionMemberFieldEraser.eraseMemberData(member.id, {
            fields: [DataRetentionMemberField.Address, DataRetentionMemberField.BirthDay],
        });

        const reloaded = (await Member.getByID(member.id))!;
        expect(reloaded.details.address?.toString()).not.toContain('Kerkstraat');
        expect(reloaded.details.address?.postalCode).toBe('9000');
        expect(reloaded.details.address?.city).toBe('');
        expect(reloaded.birthDay).toBe('2012-01-01');
    });

    test('Every built-in field can be erased', async () => {
        const { member } = await createMember();

        await DataRetentionMemberFieldEraser.eraseMemberData(member.id, {
            fields: Object.values(DataRetentionMemberField),
        });

        const details = (await Member.getByID(member.id))!.details;
        expect(details.gender).toBe(Gender.Other);
        expect(details.email).toBeNull();
        expect(details.alternativeEmails).toEqual([]);
        expect(details.parents).toEqual([]);
        expect(details.emergencyContacts).toEqual([]);
        expect(details.uitpasNumberDetails).toBeNull();
        expect(details.requiresFinancialSupport).toBeNull();
        expect(details.firstName).toBe('Jan');
    });

    test('The erased values are not written to the audit log', async () => {
        const { member } = await createMember();

        await DataRetentionMemberFieldEraser.eraseMemberData(member.id, {
            fields: [DataRetentionMemberField.NationalRegisterNumber],
        });

        const logs = await AuditLog.select().where('objectId', member.id).fetch();
        expect(JSON.stringify(logs)).not.toContain('12.07.14-123.45');
    });

    test('Earlier changes to an erased field or answer in the audit log lose their values', async () => {
        const { member } = await createMember();
        const listItem = (key: string, item: string) =>
            AuditLogReplacement.create({
                type: AuditLogReplacementType.Array,
                values: [AuditLogReplacement.key(key), AuditLogReplacement.create({ value: item })],
            });
        const log = new AuditLog();
        log.type = AuditLogType.MemberEdited;
        log.organizationId = member.organizationId;
        log.objectId = member.id;
        log.patchList = [
            AuditLogPatchItem.create({
                key: AuditLogReplacement.key('details.nationalRegisterNumber'),
                oldValue: AuditLogReplacement.create({ value: '11.11.11-111.11' }),
                value: AuditLogReplacement.create({ value: '12.07.14-123.45' }),
            }).autoType(),
            AuditLogPatchItem.create({
                key: listItem('details.parents', 'An Peeters (Mama)'),
            }).autoType(),
            AuditLogPatchItem.create({
                key: listItem('details.recordAnswers', 'medical'),
                value: AuditLogReplacement.create({ value: 'Allergie' }),
            }).autoType(),
            AuditLogPatchItem.create({
                key: listItem('details.recordAnswers', 'totem'),
                value: AuditLogReplacement.create({ value: 'Wakkere Wolf' }),
            }).autoType(),
            AuditLogPatchItem.create({
                key: AuditLogReplacement.key('details.email'),
                value: AuditLogReplacement.create({ value: 'jan@example.com' }),
            }).autoType(),
        ];
        await log.save();

        await DataRetentionMemberFieldEraser.eraseMemberData(member.id, {
            fields: [
                DataRetentionMemberField.NationalRegisterNumber,
                DataRetentionMemberField.Parents,
            ],
            recordIds: ['medical'],
        });

        const stored = JSON.stringify(await AuditLog.getByID(log.id));
        for (const erased of ['111.11', '123.45', 'An Peeters', 'Allergie']) {
            expect(stored).not.toContain(erased);
        }
        expect(stored).toContain('Wakkere Wolf');
        expect(stored).toContain('jan@example.com');
        // The log still tells that these fields changed
        const keys = (await AuditLog.getByID(log.id))!.patchList.map((item) => item.key.toKey());
        expect(keys).toEqual(
            expect.arrayContaining([
                'details.nationalRegisterNumber',
                'details.parents',
                'details.recordAnswers.medical',
            ]),
        );
    });

    test('Answers of a registration are erased per registration', async () => {
        const { organization, member } = await createMember();
        const first = await new RegistrationFactory({ member, organization }).create();
        const second = await new RegistrationFactory({ member, organization }).create();
        for (const registration of [first, second]) {
            registration.recordAnswers = new Map([['camp', textAnswer('camp', 'Vegetarisch')]]);
            await registration.save();
        }

        await DataRetentionMemberFieldEraser.eraseRegistrationAnswers(first.id, ['camp']);

        expect((await Registration.getByID(first.id))!.recordAnswers.size).toBe(0);
        expect((await Registration.getByID(second.id))!.recordAnswers.size).toBe(1);
    });
});
