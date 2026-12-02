import { Database } from '@stamhoofd/node-database';
import type { AutoEncoderPatchType, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray, PatchMap } from '@stamhoofd/common-encoding';
import type { Endpoint } from '@stamhoofd/node-endpoints';
import { Request } from '@stamhoofd/node-endpoints';
import {
    AuditLog,
    GroupFactory,
    Member,
    MemberFactory,
    MemberResponsibilityRecordFactory,
    OrganizationFactory,
    Platform,
    RegistrationFactory,
    UserFactory,
} from '@stamhoofd/models';
import type { User } from '@stamhoofd/models';
import type { PatchAnswers } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    Address,
    AuditLogSource,
    AuditLogType,
    BooleanStatus,
    MemberDetails,
    MemberWithRegistrationsBlob,
    OrganizationMetaData,
    OrganizationRecordsConfiguration,
    Parent,
    ParentType,
    RecordCategory,
    RecordSettings,
    RecordTextAnswer,
    ReviewTime,
    ReviewTimes,
    TranslatedString,
    UitpasNumberDetails,
    UitpasSocialTariff,
    UitpasSocialTariffStatus,
} from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { initUitpasApi } from '../../../../tests/init/index.js';
import { PatchUserMembersEndpoint } from './PatchUserMembersEndpoint.js';
import { MemberUserSyncer } from '../../../helpers/MemberUserSyncer.js';
import { SessionService } from '../../../services/SessionService.js';
import { Country } from '@stamhoofd/types/Country';

const baseUrl = '/members';
const endpoint = new PatchUserMembersEndpoint();
type EndpointType = typeof endpoint;
type Body = EndpointType extends Endpoint<any, any, infer B, any> ? B : never;

async function getSecurityCodeLogs(memberId: string) {
    const logs = await AuditLog.select().where('objectId', memberId).fetch();
    return logs.filter(
        (l) =>
            l.type === AuditLogType.MemberSecurityCodeUsed ||
            l.type === AuditLogType.MemberSecurityCodeFailed,
    );
}

const firstName = 'John';
const lastName = 'Doe';
const birthDay = { year: 1993, month: 4, day: 5 };

describe('Endpoint.PatchUserMembersEndpoint', () => {
    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    afterEach(async () => {
        // Delete all members (so the duplicate checks work as expected)
        await Database.delete('DELETE FROM `members`');
    });

    describe('Duplicate members', () => {
        test('The security code should be a requirement', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({}).create();
            const existingMember = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: true,
            }).create();
            existingMember.details.nationalRegisterNumber = '123454123';
            await existingMember.save();

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            const put = MemberWithRegistrationsBlob.create({
                details: MemberDetails.create({
                    firstName,
                    lastName,
                    birthDay: new Date(existingMember.details.birthDay!.getTime() + 1),
                }),
            });
            arr.addPut(put);

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.errorWithCode('known_member_missing_rights'),
            );
        });

        test("A security code is required when user it's email is not listed on an existing member", async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({ email: 'attacker@example.com' }).create();
            const existingMember = await new MemberFactory({
                firstName: 'Victim',
                lastName: 'Member',
                birthDay,
                generateData: false,
            }).create();

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            const put = MemberWithRegistrationsBlob.create({
                details: MemberDetails.create({
                    firstName: 'Victim',
                    lastName: 'Member',
                    birthDay: new Date(existingMember.details.birthDay!.getTime() + 1),
                }),
            });
            arr.addPut(put);

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.errorWithCode('known_member_missing_rights'),
            );
        });

        test("No security code is required when user it's email is listed on a member without responsibilities", async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({ email: 'owner@example.com' }).create();
            const existingMember = await new MemberFactory({
                firstName: 'Victim',
                lastName: 'Member',
                birthDay,
                generateData: false,
                details: MemberDetails.create({ email: 'owner@example.com' }),
            }).create();

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            const put = MemberWithRegistrationsBlob.create({
                details: MemberDetails.create({
                    firstName: 'Victim',
                    lastName: 'Member',
                    birthDay: new Date(existingMember.details.birthDay!.getTime() + 1),
                }),
            });
            arr.addPut(put);

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.members[0].id).toBe(existingMember.id);
        });

        test('A security code is always required if the user has a responsibility', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({ email: 'responsible-owner@example.com' }).create();
            const existingMember = await new MemberFactory({
                firstName: 'Victim',
                lastName: 'Member',
                birthDay,
                generateData: false,
                details: MemberDetails.create({ email: 'responsible-owner@example.com' }),
            }).create();
            await new MemberResponsibilityRecordFactory({ member: existingMember }).create();

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            const put = MemberWithRegistrationsBlob.create({
                details: MemberDetails.create({
                    firstName: 'Victim',
                    lastName: 'Member',
                    birthDay: new Date(existingMember.details.birthDay!.getTime() + 1),
                }),
            });
            arr.addPut(put);

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.errorWithCode('known_member_missing_rights'),
            );
        });

        test('A security code is required when the user email is a parent email but parents have no access', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                email: 'parent-without-access@example.com',
            }).create();
            const existingMember = await new MemberFactory({
                firstName: 'Victim',
                lastName: 'Member',
                birthDay,
                generateData: false,
                details: MemberDetails.create({
                    email: 'victim@example.com',
                    parentsHaveAccess: BooleanStatus.create({ value: false }),
                    parents: [
                        Parent.create({
                            firstName: 'Jane',
                            lastName: 'Member',
                            email: 'parent-without-access@example.com',
                        }),
                    ],
                }),
            }).create();

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            const put = MemberWithRegistrationsBlob.create({
                details: MemberDetails.create({
                    firstName: 'Victim',
                    lastName: 'Member',
                    birthDay: new Date(existingMember.details.birthDay!.getTime() + 1),
                }),
            });
            arr.addPut(put);

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.errorWithCode('known_member_missing_rights'),
            );
        });

        test('No security code is required when the user email is a parent email and parents have access', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                email: 'parent-with-access@example.com',
            }).create();
            const existingMember = await new MemberFactory({
                firstName: 'Victim',
                lastName: 'Member',
                birthDay,
                generateData: false,
                details: MemberDetails.create({
                    email: 'victim@example.com',
                    parentsHaveAccess: BooleanStatus.create({ value: true }),
                    parents: [
                        Parent.create({
                            firstName: 'Jane',
                            lastName: 'Member',
                            email: 'parent-with-access@example.com',
                        }),
                    ],
                }),
            }).create();

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            const put = MemberWithRegistrationsBlob.create({
                details: MemberDetails.create({
                    firstName: 'Victim',
                    lastName: 'Member',
                    birthDay: new Date(existingMember.details.birthDay!.getTime() + 1),
                }),
            });
            arr.addPut(put);

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.members[0].id).toBe(existingMember.id);
        });

        test('A wrong security code is refused and written to the audit log', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({}).create();
            const existingMember = await new MemberFactory({
                firstName: 'Wrongcode',
                lastName: 'Member',
                birthDay,
                generateData: false,
                details: MemberDetails.create({ securityCode: 'ABC-123' }),
            }).create();

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            const put = MemberWithRegistrationsBlob.create({
                details: MemberDetails.create({
                    firstName: 'Wrongcode',
                    lastName: 'Member',
                    birthDay: new Date(existingMember.details.birthDay!.getTime() + 1),
                    securityCode: 'WRONG-CODE-987',
                }),
            });
            arr.addPut(put);

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.simpleError({ code: 'invalid_field', field: 'details.securityCode' }),
            );

            const logs = await getSecurityCodeLogs(existingMember.id);
            expect(logs.map((l) => l.type)).toEqual([AuditLogType.MemberSecurityCodeFailed]);
            expect(logs[0].userId).toBe(user.id);
            expect(logs[0].source).toBe(AuditLogSource.User);
            expect(logs[0].organizationId).toBe(existingMember.organizationId);
            expect(logs[0].replacements.get('m')?.id).toBe(existingMember.id);

            // The entered code is never stored
            const [stored] = await Database.select('SELECT * FROM `audit_logs` WHERE `id` = ?', [
                logs[0].id,
            ]);
            expect(stored).toHaveLength(1);
            expect(JSON.stringify(stored)).not.toContain('WRONG-CODE-987');
        });

        test('A correct security code is written to the audit log', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({}).create();
            const existingMember = await new MemberFactory({
                firstName: 'Rightcode',
                lastName: 'Member',
                birthDay,
                generateData: false,
                details: MemberDetails.create({ securityCode: 'ABC-123' }),
            }).create();

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            const put = MemberWithRegistrationsBlob.create({
                details: MemberDetails.create({
                    firstName: 'Rightcode',
                    lastName: 'Member',
                    birthDay: new Date(existingMember.details.birthDay!.getTime() + 1),
                    securityCode: 'ABC-123',
                }),
            });
            arr.addPut(put);

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.members[0].id).toBe(existingMember.id);

            const logs = await getSecurityCodeLogs(existingMember.id);
            expect(logs.map((l) => l.type)).toEqual([AuditLogType.MemberSecurityCodeUsed]);
            expect(logs[0].userId).toBe(user.id);
        });

        test('A duplicate member with existing registrations returns those registrations after a merge', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({ organization }).create();
            const details = MemberDetails.create({
                firstName,
                lastName,
                securityCode: 'ABC-123',
                email: 'original@example.com',
                parents: [
                    Parent.create({
                        firstName: 'Jane',
                        lastName: 'Doe',
                        email: 'jane.doe@example.com',
                    }),
                ],
            });

            const existingMember = await new MemberFactory({
                birthDay,
                details,
            }).create();

            // Create a registration for this member
            const group = await new GroupFactory({ organization }).create();
            const registration = await new RegistrationFactory({
                member: existingMember,
                group,
            }).create();

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            const newBirthDay = new Date(existingMember.details.birthDay!.getTime() + 1);
            const put = MemberWithRegistrationsBlob.create({
                details: MemberDetails.create({
                    firstName,
                    lastName,
                    birthDay: newBirthDay,
                    securityCode: existingMember.details.securityCode,
                    email: 'anewemail@example.com',
                }),
            });
            arr.addPut(put);

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);

            // Check id of the returned memebr matches the existing member
            expect(response.body.members.length).toBe(1);
            expect(response.body.members[0].id).toBe(existingMember.id);

            // Check data matches the original data + changes from the put
            const member = response.body.members[0];
            expect(member.details.firstName).toBe(firstName);
            expect(member.details.lastName).toBe(lastName);
            expect(member.details.birthDay).toEqual(newBirthDay);
            expect(member.details.email).toBe('anewemail@example.com'); // this has been merged
            expect(member.details.alternativeEmails).toEqual(['original@example.com']); // this has been merged

            // Check the registration is still there
            expect(member.registrations.length).toBe(1);
            expect(member.registrations[0].id).toBe(registration.id);

            // Check parent is still there
            expect(member.details.parents.length).toBe(1);
            expect(member.details.parents[0]).toEqual(existingMember.details.parents[0]);

            // Check access
            expect(member.users.filter((u) => u.id === user.id)).toHaveLength(1);
        });

        test('Putting a new member without email address gives you access and links your user', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({ organization }).create();

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            const put = MemberWithRegistrationsBlob.create({
                details: MemberDetails.create({
                    firstName: 'Invented ' + Math.floor(Math.random() * 100000),
                    lastName: 'Last ' + Math.floor(Math.random() * 100000),
                    birthDay: new Date(),
                    // Security code is not required: you have access
                }),
            });
            arr.addPut(put);

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);

            // Check id of the returned memebr matches the existing member
            expect(response.body.members.length).toBe(1);

            // Check data matches the original data + changes from the put
            const member = response.body.members[0];

            // Check access
            expect(member.users.map((u) => u.id)).toEqual([user.id]);
        });

        test('[Regression] Putting a new member with same name of existing member you have access to does not create a duplicate link', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({ organization }).create();
            const details = MemberDetails.create({
                firstName,
                lastName,
                securityCode: 'ABC-123',
                parents: [
                    Parent.create({
                        firstName: 'Jane',
                        lastName: 'Doe',
                    }),
                ],
            });

            const existingMember = await new MemberFactory({
                birthDay,
                details,
            }).create();

            await MemberUserSyncer.linkUser(user.email, existingMember, true);

            // Check access
            expect(existingMember.users).toHaveLength(1);

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            const newBirthDay = new Date(existingMember.details.birthDay!.getTime() + 1000);
            const put = MemberWithRegistrationsBlob.create({
                details: MemberDetails.create({
                    firstName,
                    lastName,
                    birthDay: newBirthDay,
                    // Security code is not required: you have access
                }),
            });
            arr.addPut(put);

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);

            // Check id of the returned memebr matches the existing member
            expect(response.body.members.length).toBe(1);
            expect(response.body.members[0].id).toBe(existingMember.id);

            // Check data matches the original data + changes from the put
            const member = response.body.members[0];
            expect(member.details.firstName).toBe(firstName);
            expect(member.details.lastName).toBe(lastName);
            expect(member.details.birthDay).toEqual(newBirthDay);

            // Check access
            expect(member.users.map((u) => u.id)).toEqual([user.id]);
        });
    });

    describe('Member number', () => {
        test('A user manager without admin access cannot set the member number in organization mode', async () => {
            TestUtils.setEnvironment('userMode', 'organization');

            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({ organization }).create();
            const existingMember = await new MemberFactory({
                organization,
                firstName,
                lastName,
                birthDay,
                generateData: false,
                user,
            }).create();

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            arr.addPatch(
                MemberWithRegistrationsBlob.patch({
                    id: existingMember.id,
                    details: MemberDetails.patch({ memberNumber: 'LID-300' }),
                }),
            );

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            await testServer.test(endpoint, request);

            const member = await Member.getByID(existingMember.id);
            expect(member!.details.memberNumber).toBeNull();
        });
    });

    describe('Record answers', () => {
        test('A user can save answers of records of an organization it has not yet registered for', async () => {
            const commentsRecord = RecordSettings.create({
                name: TranslatedString.create('Opmerkingen'),
            });

            const recordCategory = RecordCategory.create({
                name: TranslatedString.create('Medische fiche'),
                records: [commentsRecord],
            });
            const organization = await new OrganizationFactory({
                meta: OrganizationMetaData.create({
                    recordsConfiguration: OrganizationRecordsConfiguration.create({
                        recordCategories: [recordCategory],
                    }),
                }),
            }).create();

            const user = await new UserFactory({}).create();
            const existingMember = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
                // Give user access to this member
                user,
            }).create();

            const token = await SessionService.createSession(user);

            const recordAnswers = new PatchMap() as PatchAnswers;

            recordAnswers.set(
                commentsRecord.id,
                RecordTextAnswer.create({
                    settings: commentsRecord,
                    value: 'Some comments',
                }),
            );

            const arr: Body = new PatchableArray();
            const patch = MemberWithRegistrationsBlob.patch({
                id: existingMember.id,
                details: MemberDetails.patch({
                    recordAnswers,
                }),
            });
            arr.addPatch(patch);

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);

            // Check returned
            expect(response.status).toBe(200);
            expect(response.body.members.length).toBe(1);
            const member = response.body.members[0];
            expect(member.details.recordAnswers.get(commentsRecord.id)).toMatchObject({
                value: 'Some comments',
            });
        });

        test('A user cannot save answers to organization read-only records', async () => {
            const commentsRecord = RecordSettings.create({
                name: TranslatedString.create('Opmerkingen'),
                externalPermissionLevel: PermissionLevel.Read,
            });

            const recordCategory = RecordCategory.create({
                name: TranslatedString.create('Medische fiche'),
                records: [commentsRecord],
            });
            const organization = await new OrganizationFactory({
                meta: OrganizationMetaData.create({
                    recordsConfiguration: OrganizationRecordsConfiguration.create({
                        recordCategories: [recordCategory],
                    }),
                }),
            }).create();

            const user = await new UserFactory({}).create();
            const existingMember = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
                // Give user access to this member
                user,
            }).create();

            const token = await SessionService.createSession(user);

            const recordAnswers = new PatchMap() as PatchAnswers;

            recordAnswers.set(
                commentsRecord.id,
                RecordTextAnswer.create({
                    settings: commentsRecord,
                    value: 'Some comments',
                }),
            );

            const arr: Body = new PatchableArray();
            const patch = MemberWithRegistrationsBlob.patch({
                id: existingMember.id,
                details: MemberDetails.patch({
                    recordAnswers,
                }),
            });
            arr.addPatch(patch);

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );
        });

        test('A user can save answers of records of the platform', async () => {
            const commentsRecord = RecordSettings.create({
                name: TranslatedString.create('Opmerkingen'),
            });

            const recordCategory = RecordCategory.create({
                name: TranslatedString.create('Medische fiche'),
                records: [commentsRecord],
            });

            const platform = await Platform.getForEditing();
            platform.config.recordsConfiguration.recordCategories.push(recordCategory);
            await platform.save();

            const organization = await new OrganizationFactory({}).create();

            const user = await new UserFactory({}).create();
            const existingMember = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
                // Give user access to this member
                user,
            }).create();

            const token = await SessionService.createSession(user);

            const recordAnswers = new PatchMap() as PatchAnswers;

            recordAnswers.set(
                commentsRecord.id,
                RecordTextAnswer.create({
                    settings: commentsRecord,
                    value: 'Some comments',
                }),
            );

            const arr: Body = new PatchableArray();
            const patch = MemberWithRegistrationsBlob.patch({
                id: existingMember.id,
                details: MemberDetails.patch({
                    recordAnswers,
                }),
            });
            arr.addPatch(patch);

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);

            // Check returned
            expect(response.status).toBe(200);
            expect(response.body.members.length).toBe(1);
            const member = response.body.members[0];
            expect(member.details.recordAnswers.get(commentsRecord.id)).toMatchObject({
                value: 'Some comments',
            });
        });

        test('A user cannot save answers to platform read-only records', async () => {
            const commentsRecord = RecordSettings.create({
                name: TranslatedString.create('Opmerkingen'),
                externalPermissionLevel: PermissionLevel.Read,
            });

            const recordCategory = RecordCategory.create({
                name: TranslatedString.create('Medische fiche'),
                records: [commentsRecord],
            });

            const platform = await Platform.getForEditing();
            platform.config.recordsConfiguration.recordCategories.push(recordCategory);
            await platform.save();

            const organization = await new OrganizationFactory({}).create();

            const user = await new UserFactory({}).create();
            const existingMember = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
                // Give user access to this member
                user,
            }).create();

            const token = await SessionService.createSession(user);

            const recordAnswers = new PatchMap() as PatchAnswers;

            recordAnswers.set(
                commentsRecord.id,
                RecordTextAnswer.create({
                    settings: commentsRecord,
                    value: 'Some comments',
                }),
            );

            const arr: Body = new PatchableArray();
            const patch = MemberWithRegistrationsBlob.patch({
                id: existingMember.id,
                details: MemberDetails.patch({
                    recordAnswers,
                }),
            });
            arr.addPatch(patch);

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );
        });

        test('A user can not save anwers to inexisting records', async () => {
            const commentsRecord = RecordSettings.create({
                name: TranslatedString.create('Opmerkingen'),
            });

            const organization = await new OrganizationFactory({
                meta: OrganizationMetaData.create({
                    recordsConfiguration: OrganizationRecordsConfiguration.create({
                        recordCategories: [],
                    }),
                }),
            }).create();

            const user = await new UserFactory({}).create();
            const existingMember = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
                // Give user access to this member
                user,
            }).create();

            const token = await SessionService.createSession(user);

            const recordAnswers = new PatchMap() as PatchAnswers;

            recordAnswers.set(
                commentsRecord.id,
                RecordTextAnswer.create({
                    settings: commentsRecord,
                    value: 'Some comments',
                }),
            );

            const arr: Body = new PatchableArray();
            const patch = MemberWithRegistrationsBlob.patch({
                id: existingMember.id,
                details: MemberDetails.patch({
                    recordAnswers,
                }),
            });
            arr.addPatch(patch);

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );
        });
    });

    describe('Uitpas number', () => {
        describe('PUT', () => {
            test('Should not set socialTariff from request', async () => {
                initUitpasApi();

                const user = await new UserFactory({}).create();

                const token = await SessionService.createSession(user);

                const organization = await new OrganizationFactory({}).create();

                // patch uitpas number
                const arr: Body = new PatchableArray();

                const member = MemberWithRegistrationsBlob.create({
                    details: MemberDetails.create({
                        firstName,
                        lastName,
                        uitpasNumberDetails: UitpasNumberDetails.create({
                            // active number
                            uitpasNumber: '0900011354819',
                            socialTariff: UitpasSocialTariff.create({
                                status: UitpasSocialTariffStatus.None,
                                endDate: new Date(2050, 0, 1),
                                updatedAt: new Date(2040, 0, 1),
                            }),
                        }),
                    }),
                });

                arr.addPut(member);

                const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
                request.headers.authorization = 'Bearer ' + token.accessToken;

                const result = await testServer.test(endpoint, request);

                expect(result.status).toBe(200);
                expect(result.body.members.length).toBe(1);
                expect(
                    result.body.members[0].details.uitpasNumberDetails?.socialTariff?.status,
                ).toBe(UitpasSocialTariffStatus.Active);
                expect(
                    result.body.members[0].details.uitpasNumberDetails?.socialTariff?.endDate?.getTime(),
                ).not.toBe(new Date(2050, 0, 1).getTime());
                expect(
                    result.body.members[0].details.uitpasNumberDetails?.socialTariff?.updatedAt?.getTime(),
                ).not.toBe(new Date(2040, 0, 1).getTime());
            });
        });

        describe('PATCH', () => {
            test('Should update socialTariff if uitpasNumber changes', async () => {
                initUitpasApi();

                const organization = await new OrganizationFactory({}).create();

                const user = await new UserFactory({}).create();

                const token = await SessionService.createSession(user);

                // create member
                const member = await new MemberFactory({
                    firstName,
                    lastName,
                    birthDay,
                    generateData: false,
                    // Give user access to this member
                    user,
                    details: MemberDetails.create({
                        uitpasNumberDetails: UitpasNumberDetails.create({
                            // expired
                            uitpasNumber: '0900000095902',
                            socialTariff: UitpasSocialTariff.create({
                                status: UitpasSocialTariffStatus.None,
                                updatedAt: new Date(2030, 0, 1),
                            }),
                        }),
                    }),
                }).create();

                // patch uitpas number
                const arr: Body = new PatchableArray();

                arr.addPatch(
                    MemberWithRegistrationsBlob.patch({
                        id: member.id,
                        details: MemberDetails.patch({
                            uitpasNumberDetails: UitpasNumberDetails.patch({
                                // active
                                uitpasNumber: '0900011354819',
                            }),
                        }),
                    }),
                );

                const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
                request.headers.authorization = 'Bearer ' + token.accessToken;

                const result = await testServer.test(endpoint, request);

                expect(result.status).toBe(200);
                expect(result.body.members.length).toBe(1);
                expect(result.body.members[0].details.uitpasNumberDetails?.uitpasNumber).toEqual(
                    '0900011354819',
                );
                expect(
                    result.body.members[0].details.uitpasNumberDetails?.socialTariff?.status,
                ).toEqual(UitpasSocialTariffStatus.Active);
                expect(
                    result.body.members[0].details.uitpasNumberDetails?.socialTariff?.updatedAt.getTime(),
                ).not.toEqual(new Date(2030, 0, 1).getTime());
                expect(
                    result.body.members[0].details.uitpasNumberDetails?.socialTariff?.endDate,
                ).toBeInstanceOf(Date);
            });

            test('Should throw if invalid uitpas number', async () => {
                initUitpasApi();

                const organization = await new OrganizationFactory({}).create();

                const user = await new UserFactory({}).create();

                const token = await SessionService.createSession(user);

                // create member
                const member = await new MemberFactory({
                    firstName,
                    lastName,
                    birthDay,
                    generateData: false,
                    // Give user access to this member
                    user,
                    details: MemberDetails.create({
                        uitpasNumberDetails: UitpasNumberDetails.create({
                            // expired
                            uitpasNumber: '0900000095902',
                            socialTariff: UitpasSocialTariff.create({
                                status: UitpasSocialTariffStatus.None,
                                updatedAt: new Date(2030, 0, 1),
                            }),
                        }),
                    }),
                }).create();

                // patch uitpas number
                const arr: Body = new PatchableArray();

                arr.addPatch(
                    MemberWithRegistrationsBlob.patch({
                        id: member.id,
                        details: MemberDetails.patch({
                            uitpasNumberDetails: UitpasNumberDetails.patch({
                                // invalid (too short)
                                uitpasNumber: '094',
                            }),
                        }),
                    }),
                );

                const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
                request.headers.authorization = 'Bearer ' + token.accessToken;

                await expect(testServer.test(endpoint, request)).rejects.toThrow(
                    STExpect.errorWithCode('invalid_uitpas_number'),
                );
            });

            describe('unknown uitpas number', () => {
                test('Should throw if number changed', async () => {
                    initUitpasApi();

                    const organization = await new OrganizationFactory({}).create();

                    const user = await new UserFactory({}).create();

                    const token = await SessionService.createSession(user);

                    // create member
                    const member = await new MemberFactory({
                        firstName,
                        lastName,
                        birthDay,
                        generateData: false,
                        // Give user access to this member
                        user,
                        details: MemberDetails.create({
                            uitpasNumberDetails: UitpasNumberDetails.create({
                                // expired
                                uitpasNumber: '0900000095902',
                                socialTariff: UitpasSocialTariff.create({
                                    status: UitpasSocialTariffStatus.None,
                                    updatedAt: new Date(2030, 0, 1),
                                }),
                            }),
                        }),
                    }).create();

                    // patch uitpas number
                    const arr: Body = new PatchableArray();

                    arr.addPatch(
                        MemberWithRegistrationsBlob.patch({
                            id: member.id,
                            details: MemberDetails.patch({
                                uitpasNumberDetails: UitpasNumberDetails.patch({
                                    // unknown number
                                    uitpasNumber: '0900000095999',
                                }),
                            }),
                        }),
                    );

                    const request = Request.buildJson(
                        'PATCH',
                        baseUrl,
                        organization.getApiHost(),
                        arr,
                    );
                    request.headers.authorization = 'Bearer ' + token.accessToken;

                    await expect(testServer.test(endpoint, request)).rejects.toThrow(
                        STExpect.errorWithCode('https://api.publiq.be/probs/uitpas/pass-not-found'),
                    );
                });

                test('Should throw and set status to unknown if number did not change', async () => {
                    initUitpasApi();

                    const organization = await new OrganizationFactory({}).create();

                    const user = await new UserFactory({}).create();

                    const token = await SessionService.createSession(user);

                    // create member
                    const member = await new MemberFactory({
                        firstName,
                        lastName,
                        birthDay,
                        generateData: false,
                        // Give user access to this member
                        user,
                        details: MemberDetails.create({
                            uitpasNumberDetails: UitpasNumberDetails.create({
                                // unknown number
                                uitpasNumber: '0900000095999',
                                socialTariff: UitpasSocialTariff.create({
                                    status: UitpasSocialTariffStatus.None,
                                    updatedAt: new Date(2030, 0, 1),
                                }),
                            }),
                        }),
                    }).create();

                    // patch uitpas number
                    const arr: Body = new PatchableArray();

                    arr.addPatch(
                        MemberWithRegistrationsBlob.patch({
                            id: member.id,
                            details: MemberDetails.patch({
                                uitpasNumberDetails: UitpasNumberDetails.patch({
                                    // same unknown number
                                    uitpasNumber: '0900000095999',
                                }),
                            }),
                        }),
                    );

                    const request = Request.buildJson(
                        'PATCH',
                        baseUrl,
                        organization.getApiHost(),
                        arr,
                    );
                    request.headers.authorization = 'Bearer ' + token.accessToken;

                    await expect(testServer.test(endpoint, request)).rejects.toThrow(
                        STExpect.errorWithCode('https://api.publiq.be/probs/uitpas/pass-not-found'),
                    );

                    const updatedMember = await Member.getByID(member.id);
                    expect(updatedMember!.details.uitpasNumberDetails?.uitpasNumber).toEqual(
                        '0900000095999',
                    );
                    expect(
                        updatedMember!.details.uitpasNumberDetails?.socialTariff?.status,
                    ).toEqual(UitpasSocialTariffStatus.Unknown);
                    expect(
                        updatedMember!.details.uitpasNumberDetails?.socialTariff?.updatedAt.getTime(),
                    ).not.toEqual(new Date(2030, 0, 1).getTime());
                    expect(
                        updatedMember!.details.uitpasNumberDetails?.socialTariff?.endDate,
                    ).toBeNull();
                });
            });

            describe('Should not set socialTariff from request', () => {
                test('Only patch social tariff', async () => {
                    initUitpasApi();

                    const organization = await new OrganizationFactory({}).create();

                    const user = await new UserFactory({}).create();

                    const token = await SessionService.createSession(user);

                    // create member
                    const member = await new MemberFactory({
                        firstName,
                        lastName,
                        birthDay,
                        generateData: false,
                        // Give user access to this member
                        user,
                        details: MemberDetails.create({
                            uitpasNumberDetails: UitpasNumberDetails.create({
                                uitpasNumber: '0900000095902',
                                socialTariff: UitpasSocialTariff.create({
                                    status: UitpasSocialTariffStatus.None,
                                    updatedAt: new Date(2000, 0, 1),
                                }),
                            }),
                        }),
                    }).create();

                    // patch uitpas number
                    const arr: Body = new PatchableArray();

                    arr.addPatch(
                        MemberWithRegistrationsBlob.patch({
                            id: member.id,
                            details: MemberDetails.patch({
                                uitpasNumberDetails: UitpasNumberDetails.patch({
                                    socialTariff: UitpasSocialTariff.create({
                                        status: UitpasSocialTariffStatus.Active,
                                        endDate: new Date(2050, 0, 1),
                                        updatedAt: new Date(2040, 0, 1),
                                    }),
                                }),
                            }),
                        }),
                    );

                    const request = Request.buildJson(
                        'PATCH',
                        baseUrl,
                        organization.getApiHost(),
                        arr,
                    );
                    request.headers.authorization = 'Bearer ' + token.accessToken;

                    const result = await testServer.test(endpoint, request);

                    expect(result.status).toBe(200);
                    expect(result.body.members.length).toBe(1);
                    expect(
                        result.body.members[0].details.uitpasNumberDetails?.socialTariff?.status,
                    ).toEqual(UitpasSocialTariffStatus.None);
                    expect(
                        result.body.members[0].details.uitpasNumberDetails?.socialTariff?.updatedAt.getTime(),
                    ).toEqual(new Date(2000, 0, 1).getTime());
                    expect(
                        result.body.members[0].details.uitpasNumberDetails?.socialTariff?.endDate,
                    ).toBeNull();
                });

                test('New uitpas number', async () => {
                    initUitpasApi();

                    const organization = await new OrganizationFactory({}).create();

                    const user = await new UserFactory({}).create();

                    const token = await SessionService.createSession(user);

                    // create member
                    const member = await new MemberFactory({
                        firstName,
                        lastName,
                        birthDay,
                        generateData: false,
                        // Give user access to this member
                        user,
                        details: MemberDetails.create({
                            uitpasNumberDetails: UitpasNumberDetails.create({
                                socialTariff: UitpasSocialTariff.create({
                                    status: UitpasSocialTariffStatus.None,
                                    updatedAt: new Date(2000, 0, 1),
                                }),
                            }),
                        }),
                    }).create();

                    // patch uitpas number
                    const arr: Body = new PatchableArray();

                    arr.addPatch(
                        MemberWithRegistrationsBlob.patch({
                            id: member.id,
                            details: MemberDetails.patch({
                                uitpasNumberDetails: UitpasNumberDetails.patch({
                                    // expired
                                    uitpasNumber: '0900000031618',
                                    socialTariff: UitpasSocialTariff.create({
                                        status: UitpasSocialTariffStatus.Active,
                                        endDate: new Date(2050, 0, 1),
                                        updatedAt: new Date(2040, 0, 1),
                                    }),
                                }),
                            }),
                        }),
                    );

                    const request = Request.buildJson(
                        'PATCH',
                        baseUrl,
                        organization.getApiHost(),
                        arr,
                    );
                    request.headers.authorization = 'Bearer ' + token.accessToken;

                    const result = await testServer.test(endpoint, request);

                    expect(result.status).toBe(200);
                    expect(result.body.members.length).toBe(1);
                    expect(
                        result.body.members[0].details.uitpasNumberDetails?.uitpasNumber,
                    ).toEqual('0900000031618');
                    expect(
                        result.body.members[0].details.uitpasNumberDetails?.socialTariff?.status,
                    ).toEqual(UitpasSocialTariffStatus.Expired);
                    expect(
                        result.body.members[0].details.uitpasNumberDetails?.socialTariff?.updatedAt.getTime(),
                    ).not.toEqual(new Date(2040, 0, 1).getTime());
                    expect(
                        result.body.members[0].details.uitpasNumberDetails?.socialTariff?.endDate?.getTime(),
                    ).not.toEqual(new Date(2050, 0, 1).getTime());
                });

                test('Same uitpas number', async () => {
                    initUitpasApi();

                    const organization = await new OrganizationFactory({}).create();

                    const user = await new UserFactory({}).create();

                    const token = await SessionService.createSession(user);

                    // create member
                    const member = await new MemberFactory({
                        firstName,
                        lastName,
                        birthDay,
                        generateData: false,
                        // Give user access to this member
                        user,
                        details: MemberDetails.create({
                            uitpasNumberDetails: UitpasNumberDetails.create({
                                // expired
                                uitpasNumber: '0900000031618',
                                socialTariff: UitpasSocialTariff.create({
                                    status: UitpasSocialTariffStatus.None,
                                    updatedAt: new Date(2000, 0, 1),
                                }),
                            }),
                        }),
                    }).create();

                    // patch uitpas number
                    const arr: Body = new PatchableArray();

                    arr.addPatch(
                        MemberWithRegistrationsBlob.patch({
                            id: member.id,
                            details: MemberDetails.patch({
                                uitpasNumberDetails: UitpasNumberDetails.patch({
                                    // expired
                                    uitpasNumber: '0900000031618',
                                    socialTariff: UitpasSocialTariff.create({
                                        status: UitpasSocialTariffStatus.Active,
                                        endDate: new Date(2050, 0, 1),
                                        updatedAt: new Date(2040, 0, 1),
                                    }),
                                }),
                            }),
                        }),
                    );

                    const request = Request.buildJson(
                        'PATCH',
                        baseUrl,
                        organization.getApiHost(),
                        arr,
                    );
                    request.headers.authorization = 'Bearer ' + token.accessToken;

                    const result = await testServer.test(endpoint, request);

                    expect(result.status).toBe(200);
                    expect(result.body.members.length).toBe(1);
                    expect(
                        result.body.members[0].details.uitpasNumberDetails?.uitpasNumber,
                    ).toEqual('0900000031618');
                    expect(
                        result.body.members[0].details.uitpasNumberDetails?.socialTariff?.status,
                    ).toEqual(UitpasSocialTariffStatus.Expired);
                    expect(
                        result.body.members[0].details.uitpasNumberDetails?.socialTariff?.updatedAt.getTime(),
                    ).not.toEqual(new Date(2000, 0, 1).getTime());
                    expect(
                        result.body.members[0].details.uitpasNumberDetails?.socialTariff?.updatedAt.getTime(),
                    ).not.toEqual(new Date(2040, 0, 1).getTime());
                    expect(
                        result.body.members[0].details.uitpasNumberDetails?.socialTariff?.endDate?.getTime(),
                    ).not.toEqual(new Date(2050, 0, 1).getTime());
                });
            });

            test('Should not fail if uitpas api is down and number did not change', async () => {
                const mocker = initUitpasApi();
                mocker.forceFailure();

                const organization = await new OrganizationFactory({}).create();

                const user = await new UserFactory({}).create();

                const token = await SessionService.createSession(user);

                // create member
                const member = await new MemberFactory({
                    firstName,
                    lastName,
                    birthDay,
                    generateData: false,
                    // Give user access to this member
                    user,
                    details: MemberDetails.create({
                        uitpasNumberDetails: UitpasNumberDetails.create({
                            // active
                            uitpasNumber: '0900011354819',
                            socialTariff: UitpasSocialTariff.create({
                                status: UitpasSocialTariffStatus.Active,
                                updatedAt: new Date(2000, 0, 1),
                                endDate: new Date(2050, 0, 1),
                            }),
                        }),
                    }),
                }).create();

                // patch uitpas number
                const arr: Body = new PatchableArray();

                arr.addPatch(
                    MemberWithRegistrationsBlob.patch({
                        id: member.id,
                        details: MemberDetails.patch({
                            uitpasNumberDetails: UitpasNumberDetails.patch({
                                // same number
                                uitpasNumber: '0900011354819',
                            }),
                        }),
                    }),
                );

                const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
                request.headers.authorization = 'Bearer ' + token.accessToken;

                const result = await testServer.test(endpoint, request);

                expect(result.status).toBe(200);
                expect(result.body.members.length).toBe(1);
                expect(result.body.members[0].details.uitpasNumberDetails?.uitpasNumber).toEqual(
                    '0900011354819',
                );
                expect(
                    result.body.members[0].details.uitpasNumberDetails?.socialTariff?.status,
                ).toEqual(UitpasSocialTariffStatus.Active);
                expect(
                    result.body.members[0].details.uitpasNumberDetails?.socialTariff?.updatedAt.getTime(),
                ).toEqual(new Date(2000, 0, 1).getTime());
                expect(
                    result.body.members[0].details.uitpasNumberDetails?.socialTariff?.endDate?.getTime(),
                ).toEqual(new Date(2050, 0, 1).getTime());
            });

            test('Should remove memberDetails if member details null', async () => {
                const organization = await new OrganizationFactory({}).create();

                const user = await new UserFactory({}).create();

                const token = await SessionService.createSession(user);

                // create member
                const member = await new MemberFactory({
                    firstName,
                    lastName,
                    birthDay,
                    generateData: false,
                    // Give user access to this member
                    user,
                    details: MemberDetails.create({
                        uitpasNumberDetails: UitpasNumberDetails.create({
                            // expired
                            uitpasNumber: '0900000095902',
                            socialTariff: UitpasSocialTariff.create({
                                status: UitpasSocialTariffStatus.None,
                                updatedAt: new Date(2030, 0, 1),
                            }),
                        }),
                    }),
                }).create();

                // patch uitpas number
                const arr: Body = new PatchableArray();

                arr.addPatch(
                    MemberWithRegistrationsBlob.patch({
                        id: member.id,
                        details: MemberDetails.patch({
                            uitpasNumberDetails: null,
                        }),
                    }),
                );

                const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
                request.headers.authorization = 'Bearer ' + token.accessToken;

                const result = await testServer.test(endpoint, request);

                expect(result.status).toBe(200);
                expect(result.body.members.length).toBe(1);
                expect(result.body.members[0].details.uitpasNumberDetails).toBeNull();
            });

            test('Should update social tariff if uitpas review changed', async () => {
                initUitpasApi();
                const organization = await new OrganizationFactory({}).create();

                const user = await new UserFactory({}).create();

                const token = await SessionService.createSession(user);

                // create member
                const member = await new MemberFactory({
                    firstName,
                    lastName,
                    birthDay,
                    generateData: false,
                    // Give user access to this member
                    user,
                    details: MemberDetails.create({
                        uitpasNumberDetails: UitpasNumberDetails.create({
                            // expired (but active on last check)
                            uitpasNumber: '0900000031618',
                            socialTariff: UitpasSocialTariff.create({
                                status: UitpasSocialTariffStatus.Active,
                                updatedAt: new Date(2020, 0, 1),
                                endDate: new Date(2050, 0, 1),
                            }),
                        }),
                    }),
                }).create();

                // set uitpas review
                member.details.reviewTimes.markReviewed('uitpasNumber', new Date(2020, 0, 1));
                await member.save();

                // patch uitpas number review
                const arr: Body = new PatchableArray();

                const timesClone = member.details.reviewTimes.clone();
                timesClone.markReviewed('uitpasNumber', new Date(2020, 0, 2));

                arr.addPatch(
                    MemberWithRegistrationsBlob.patch({
                        id: member.id,
                        details: MemberDetails.patch({
                            reviewTimes: timesClone,
                        }),
                    }),
                );

                const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
                request.headers.authorization = 'Bearer ' + token.accessToken;

                const result = await testServer.test(endpoint, request);

                expect(result.status).toBe(200);
                expect(result.body.members.length).toBe(1);
                expect(
                    result.body.members[0].details.uitpasNumberDetails?.socialTariff?.status,
                ).toEqual(UitpasSocialTariffStatus.Expired);
                expect(
                    result.body.members[0].details.uitpasNumberDetails?.socialTariff?.updatedAt.getTime(),
                ).not.toEqual(new Date(2020, 0, 1).getTime());
                expect(
                    result.body.members[0].details.uitpasNumberDetails?.socialTariff?.endDate?.getTime(),
                ).not.toEqual(new Date(2050, 0, 1).getTime());
            });

            test('Should update social tariff if uitpas review patched with same date', async () => {
                initUitpasApi();
                const organization = await new OrganizationFactory({}).create();

                const user = await new UserFactory({}).create();

                const token = await SessionService.createSession(user);

                // create member
                const member = await new MemberFactory({
                    firstName,
                    lastName,
                    birthDay,
                    generateData: false,
                    // Give user access to this member
                    user,
                    details: MemberDetails.create({
                        uitpasNumberDetails: UitpasNumberDetails.create({
                            // expired (but active on last check)
                            uitpasNumber: '0900000031618',
                            socialTariff: UitpasSocialTariff.create({
                                status: UitpasSocialTariffStatus.Active,
                                updatedAt: new Date(2020, 0, 1),
                                endDate: new Date(2050, 0, 1),
                            }),
                        }),
                    }),
                }).create();

                // set uitpas review
                member.details.reviewTimes.markReviewed('uitpasNumber', new Date(2020, 0, 1));
                await member.save();

                // patch uitpas number review
                const arr: Body = new PatchableArray();

                const timesClone = member.details.reviewTimes.clone();
                timesClone.markReviewed('uitpasNumber', new Date(2020, 0, 1));

                arr.addPatch(
                    MemberWithRegistrationsBlob.patch({
                        id: member.id,
                        details: MemberDetails.patch({
                            reviewTimes: timesClone,
                        }),
                    }),
                );

                const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
                request.headers.authorization = 'Bearer ' + token.accessToken;

                const result = await testServer.test(endpoint, request);

                expect(result.status).toBe(200);
                expect(result.body.members.length).toBe(1);
                expect(
                    result.body.members[0].details.uitpasNumberDetails?.socialTariff?.status,
                ).toEqual(UitpasSocialTariffStatus.Active);
            });
        });
    });

    describe('Name, birth date and email changes', () => {
        async function createOwnedMember() {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({}).create();
            const member = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
                // Give user access to this member
                user,
            }).create();
            const token = await SessionService.createSession(user);
            return { organization, user, member, token };
        }

        async function patchMember(
            organization: Awaited<ReturnType<typeof createOwnedMember>>['organization'],
            token: Awaited<ReturnType<typeof createOwnedMember>>['token'],
            memberId: string,
            details: AutoEncoderPatchType<MemberDetails>,
        ) {
            const arr: Body = new PatchableArray();
            arr.addPatch(
                MemberWithRegistrationsBlob.patch({
                    id: memberId,
                    details,
                }),
            );
            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            return await testServer.test(endpoint, request);
        }

        test('A user cannot drastically change the first name of their member', async () => {
            const { organization, member, token } = await createOwnedMember();
            await expect(
                patchMember(
                    organization,
                    token,
                    member.id,
                    MemberDetails.patch({ firstName: 'Michael' }),
                ),
            ).rejects.toThrow(STExpect.errorWithCode('not_allowed'));
        });

        test('A user can fix a typo in the first name', async () => {
            const { organization, member, token } = await createOwnedMember();
            const response = await patchMember(
                organization,
                token,
                member.id,
                MemberDetails.patch({ firstName: 'Jon' }),
            );
            expect(response.status).toBe(200);
            expect(response.body.members[0].details.firstName).toBe('Jon');
        });

        test('A user can change the last name', async () => {
            const { organization, member, token } = await createOwnedMember();
            const response = await patchMember(
                organization,
                token,
                member.id,
                MemberDetails.patch({ lastName: 'Smith' }),
            );
            expect(response.status).toBe(200);
            expect(response.body.members[0].details.lastName).toBe('Smith');
        });

        test('A user cannot change the day, month and year of the birth date all at once', async () => {
            const { organization, member, token } = await createOwnedMember();
            const base = member.details.birthDay!;
            const newBirthDay = new Date(
                base.getFullYear() + 2,
                base.getMonth() + 3,
                base.getDate() + 5,
            );
            await expect(
                patchMember(
                    organization,
                    token,
                    member.id,
                    MemberDetails.patch({ birthDay: newBirthDay }),
                ),
            ).rejects.toThrow(STExpect.errorWithCode('not_allowed'));
        });

        test('A user can correct a single part of the birth date', async () => {
            const { organization, member, token } = await createOwnedMember();
            const base = member.details.birthDay!;
            const newBirthDay = new Date(base.getFullYear() + 1, base.getMonth(), base.getDate());
            const response = await patchMember(
                organization,
                token,
                member.id,
                MemberDetails.patch({ birthDay: newBirthDay }),
            );
            expect(response.status).toBe(200);
            expect(response.body.members[0].details.birthDay?.getFullYear()).toBe(
                base.getFullYear() + 1,
            );
        });

        test('A user can still change his own email', async () => {
            const { organization, member, token } = await createOwnedMember();
            const response = await patchMember(
                organization,
                token,
                member.id,
                MemberDetails.patch({ email: 'jon@stamhoofd.be' }),
            );
            expect(response.status).toBe(200);
            expect(response.body.members[0].details.email).toBe('jon@stamhoofd.be');
        });
    });

    describe('Parents', () => {
        test("Updating isMemberTaxDependent for one parent doesn't change it for the whole family", async () => {
            const user = await new UserFactory({}).create();

            const parent1 = Parent.create({
                firstName: 'Linda',
                lastName: 'Doe',
                email: 'linda@example.com',
                alternativeEmails: ['linda@work.com'],
                phone: '+32412345678',
                address: Address.create({
                    street: 'Main street 1',
                    postalCode: '1000',
                    city: 'Brussels',
                    country: Country.Belgium,
                }),
                nationalRegisterNumber: '93042012345',
                updatedAt: new Date(0),
            });

            const member1 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'John',
                    lastName: 'Doe',
                    parents: [parent1],
                }),
            }).create();

            const member2 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'Jane',
                    lastName: 'Doe',
                    parents: [parent1],
                }),
            }).create();

            // Parent3 was reviewed last, so has priority
            const member3 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'Bob',
                    lastName: 'Doe',
                    parents: [parent1],
                }),
            }).create();

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            const d = new Date();
            const parentsPatch = new PatchableArray() as PatchableArrayAutoEncoder<Parent>;
            parentsPatch.addPatch(
                Parent.patch({
                    id: parent1.id,
                    updatedAt: d,
                    isMemberTaxDependent: true,
                }),
            );

            const patch = MemberWithRegistrationsBlob.patch({
                id: member1.id,
                details: MemberDetails.patch({
                    parents: parentsPatch,
                }),
            });
            arr.addPatch(patch);

            const request = Request.buildJson('PATCH', baseUrl, undefined, arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);

            // Check returned
            expect(response.status).toBe(200);
            expect(response.body.members.length).toBe(3);

            // Load parents again
            await member1.refresh();
            await member2.refresh();
            await member3.refresh();

            // Check all parents equal
            const expectedParent = (isMemberTaxDependent: boolean | null = null) =>
                Parent.create({
                    ...parent1,
                    isMemberTaxDependent,
                    updatedAt: d,
                });

            expect(member1.details.parents).toEqual([expectedParent(true)]);
            expect(member2.details.parents).toEqual([expectedParent()]);
            expect(member3.details.parents).toEqual([expectedParent()]);
        });

        describe('Parent type', () => {
            async function createFamily(types: ParentType[]) {
                const user = await new UserFactory({}).create();
                const parent = Parent.create({
                    firstName: 'Linda',
                    lastName: 'Doe',
                    email: 'linda@example.com',
                    phone: '+32412345678',
                    updatedAt: new Date(0),
                });

                const members: Member[] = [];
                for (const [index, type] of types.entries()) {
                    const memberParent = parent.clone();
                    memberParent.type = type;
                    members.push(
                        await new MemberFactory({
                            user,
                            details: MemberDetails.create({
                                firstName: `Member ${index}`,
                                lastName: 'Doe',
                                parents: [memberParent],
                            }),
                        }).create(),
                    );
                }
                return { user, parent, members };
            }

            async function patchParent(
                user: User,
                patches: { member: Member; parent: AutoEncoderPatchType<Parent> }[],
            ) {
                const arr: Body = new PatchableArray();
                for (const { member, parent } of patches) {
                    const parentsPatch = new PatchableArray() as PatchableArrayAutoEncoder<Parent>;
                    parentsPatch.addPatch(parent);
                    arr.addPatch(
                        MemberWithRegistrationsBlob.patch({
                            id: member.id,
                            details: MemberDetails.patch({ parents: parentsPatch }),
                        }),
                    );
                }

                const token = await SessionService.createSession(user);
                const request = Request.buildJson('PATCH', baseUrl, undefined, arr);
                request.headers.authorization = 'Bearer ' + token.accessToken;
                const response = await testServer.test(endpoint, request);
                expect(response.status).toBe(200);
            }

            async function getParents(members: Member[]) {
                const result: Parent[] = [];
                for (const member of members) {
                    await member.refresh();
                    expect(member.details.parents).toHaveLength(1);
                    result.push(member.details.parents[0]);
                }
                return result;
            }

            test("Updating the parent type for one member doesn't change it for the whole family", async () => {
                const { user, parent, members } = await createFamily([
                    ParentType.Mother,
                    ParentType.Mother,
                ]);

                await patchParent(user, [
                    {
                        member: members[0],
                        parent: Parent.patch({
                            id: parent.id,
                            updatedAt: new Date(),
                            type: ParentType.Stepmother,
                            phone: '+32470999999',
                        }),
                    },
                ]);

                const parents = await getParents(members);
                expect(parents.map((p) => p.type)).toEqual([
                    ParentType.Stepmother,
                    ParentType.Mother,
                ]);

                // Other data is still shared with the family
                expect(parents.map((p) => p.phone)).toEqual(['+32470999999', '+32470999999']);
            });

            test('Updating the parent type for every member changes it for the whole family', async () => {
                const { user, parent, members } = await createFamily([
                    ParentType.Mother,
                    ParentType.Mother,
                ]);

                // This is what the member portal sends when a parent is edited for the whole family
                const d = new Date();
                await patchParent(
                    user,
                    members.map((member) => ({
                        member,
                        parent: Parent.patch({
                            id: parent.id,
                            updatedAt: d,
                            type: ParentType.Stepmother,
                        }),
                    })),
                );

                const parents = await getParents(members);
                expect(parents.map((p) => p.type)).toEqual([
                    ParentType.Stepmother,
                    ParentType.Stepmother,
                ]);
            });

            test("Adding an existing parent to a member doesn't change the parent type of the family", async () => {
                const { user, parent, members } = await createFamily([ParentType.Mother]);

                const member2 = await new MemberFactory({
                    user,
                    details: MemberDetails.create({
                        firstName: 'Jane',
                        lastName: 'Doe',
                    }),
                }).create();

                const arr: Body = new PatchableArray();
                const parentsPatch = new PatchableArray() as PatchableArrayAutoEncoder<Parent>;
                parentsPatch.addPut(
                    Parent.create({
                        firstName: 'Linda',
                        lastName: 'Doe',
                        email: 'linda@example.com',
                        phone: '+32412345678',
                        type: ParentType.Stepmother,
                        updatedAt: new Date(),
                    }),
                );
                arr.addPatch(
                    MemberWithRegistrationsBlob.patch({
                        id: member2.id,
                        details: MemberDetails.patch({ parents: parentsPatch }),
                    }),
                );

                const token = await SessionService.createSession(user);
                const request = Request.buildJson('PATCH', baseUrl, undefined, arr);
                request.headers.authorization = 'Bearer ' + token.accessToken;
                const response = await testServer.test(endpoint, request);
                expect(response.status).toBe(200);

                const parents = await getParents([members[0], member2]);

                // Merged into the same parent, with a type per member
                expect(parents.map((p) => p.id)).toEqual([parent.id, parent.id]);
                expect(parents.map((p) => p.type)).toEqual([
                    ParentType.Mother,
                    ParentType.Stepmother,
                ]);
            });
        });

        test("Updating isMemberTaxDependent for another parent doesn't change it for the whole family", async () => {
            const user = await new UserFactory({}).create();
            const token = await SessionService.createSession(user);
            const d = new Date();

            const parent1 = Parent.create({
                firstName: 'Linda',
                lastName: 'Doe',
                email: 'linda@example.com',
                alternativeEmails: ['linda@work.com'],
                phone: '+32412345678',
                address: Address.create({
                    street: 'Main street 1',
                    postalCode: '1000',
                    city: 'Brussels',
                    country: Country.Belgium,
                }),
                nationalRegisterNumber: '93042012345',
                updatedAt: new Date(0),
                type: ParentType.Mother,
            });
            const parent2 = Parent.create({
                firstName: 'John',
                lastName: 'Doe',
                email: 'john@example.com',
                alternativeEmails: ['john@work.com'],
                phone: '+32487654321',
                address: Address.create({
                    street: 'Main street 1',
                    postalCode: '1000',
                    city: 'Brussels',
                    country: Country.Belgium,
                }),
                nationalRegisterNumber: '93042017297',
                updatedAt: new Date(10),
                type: ParentType.Father,
            });

            const member1 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'John',
                    lastName: 'Doe',
                    parents: [parent1, parent2],
                }),
            }).create();

            const member2 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'Jane',
                    lastName: 'Doe',
                    parents: [parent1, parent2],
                }),
            }).create();

            let arr: Body = new PatchableArray();
            let parentsPatch = new PatchableArray() as PatchableArrayAutoEncoder<Parent>;
            parentsPatch.addPatch(
                Parent.patch({
                    id: parent1.id,
                    updatedAt: d,
                    isMemberTaxDependent: true,
                }),
            );

            let patch = MemberWithRegistrationsBlob.patch({
                id: member1.id,
                details: MemberDetails.patch({
                    parents: parentsPatch,
                }),
            });
            arr.addPatch(patch);

            let request = Request.buildJson('PATCH', baseUrl, undefined, arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            let response = await testServer.test(endpoint, request);

            // Check returned
            expect(response.status).toBe(200);
            expect(response.body.members.length).toBe(2);

            // Load parents again
            await member1.refresh();
            await member2.refresh();

            // Check all parents equal
            const expectedParent = (
                parent: Parent,
                isMemberTaxDependent: boolean | null = null,
                updatedAt: Date | null = null,
            ) =>
                Parent.create({
                    ...parent,
                    isMemberTaxDependent,
                    updatedAt: updatedAt ? updatedAt : parent.updatedAt,
                });

            expect(member1.details.parents).toHaveLength(2);
            expect(member1.details.parents).toEqual([
                expectedParent(parent1, true, d),
                expectedParent(parent2),
            ]);

            expect(member2.details.parents).toHaveLength(2);
            expect(member2.details.parents).toEqual([
                expectedParent(parent1, null, d),
                expectedParent(parent2),
            ]);

            // Now change isMemberTaxDependent for member2 with parent2
            arr = new PatchableArray();
            parentsPatch = new PatchableArray() as PatchableArrayAutoEncoder<Parent>;
            parentsPatch.addPatch(
                Parent.patch({
                    id: parent2.id,
                    updatedAt: d,
                    isMemberTaxDependent: true,
                }),
            );

            patch = MemberWithRegistrationsBlob.patch({
                id: member2.id,
                details: MemberDetails.patch({
                    parents: parentsPatch,
                }),
            });
            arr.addPatch(patch);

            request = Request.buildJson('PATCH', baseUrl, undefined, arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            response = await testServer.test(endpoint, request);

            // Check returned
            expect(response.status).toBe(200);
            expect(response.body.members.length).toBe(2);

            await member1.refresh();
            await member2.refresh();

            expect(member1.details.parents).toHaveLength(2);
            expect(member1.details.parents).toEqual([
                expectedParent(parent1, true, d),
                expectedParent(parent2, null, d),
            ]);

            expect(member2.details.parents).toHaveLength(2);
            expect(member2.details.parents).toEqual([
                expectedParent(parent1, null, d),
                expectedParent(parent2, true, d),
            ]);
        });

        test.each([
            [true, true],
            [true, false],
            [true, null],
            [false, true],
            [false, false],
            [false, null],
            [null, true],
            [null, false],
            [null, null],
        ])(
            "Adding member to family doesn't copy isMemberTaxDependent (%s : %s)",
            async (isOriginalTaxDependent, isNewTaxDependent) => {
                const user = await new UserFactory({}).create();
                const token = await SessionService.createSession(user);

                const parent1 = Parent.create({
                    firstName: 'Linda',
                    lastName: 'Doe',
                    email: 'linda@example.com',
                    alternativeEmails: ['linda@work.com'],
                    isMemberTaxDependent: isOriginalTaxDependent,
                    phone: '+32412345678',
                    address: Address.create({
                        street: 'Main street 1',
                        postalCode: '1000',
                        city: 'Brussels',
                        country: Country.Belgium,
                    }),
                    nationalRegisterNumber: '93042012345',
                    updatedAt: new Date(0),
                    type: ParentType.Mother,
                });

                const member1 = await new MemberFactory({
                    user,
                    details: MemberDetails.create({
                        firstName: 'John',
                        lastName: 'Doe',
                        parents: [parent1],
                    }),
                }).create();

                const member2 = await new MemberFactory({
                    user,
                    details: MemberDetails.create({
                        firstName: 'Jane',
                        lastName: 'Doe',
                    }),
                }).create();

                const arr: Body = new PatchableArray();
                const parentsPatch = new PatchableArray() as PatchableArrayAutoEncoder<Parent>;
                const createdParent = Parent.create({
                    firstName: 'Linda',
                    lastName: 'Doe',
                    updatedAt: new Date(0),
                    email: 'linda@example.com',
                    phone: '+32412345678',
                    isMemberTaxDependent: isNewTaxDependent,
                });
                parentsPatch.addPut(createdParent);

                const patch = MemberWithRegistrationsBlob.patch({
                    id: member2.id,
                    details: MemberDetails.patch({
                        parents: parentsPatch,
                    }),
                });
                arr.addPatch(patch);

                const request = Request.buildJson('PATCH', baseUrl, undefined, arr);
                request.headers.authorization = 'Bearer ' + token.accessToken;
                const response = await testServer.test(endpoint, request);

                // Check returned
                expect(response.status).toBe(200);
                expect(response.body.members.length).toBe(2);

                // Load parents again
                await member1.refresh();
                await member2.refresh();

                // Check all parents equal
                const expectedParent = (
                    parent: Parent,
                    isMemberTaxDependent: boolean | null = null,
                ) =>
                    Parent.create({
                        ...parent,
                        isMemberTaxDependent,
                    });

                expect(member1.details.parents).toHaveLength(1);
                expect(member1.details.parents).toEqual([
                    expectedParent(parent1, isOriginalTaxDependent),
                ]);

                expect(member2.details.parents).toHaveLength(1);
                expect(member2.details.parents).toEqual([
                    expectedParent(parent1, isNewTaxDependent),
                ]);
            },
        );

        test.each([
            [true, true],
            [true, false],
            [true, null],
            [false, true],
            [false, false],
            [false, null],
            [null, true],
            [null, false],
            [null, null],
        ])(
            'Merging families keeps original isMemberTaxDependent (%s : %s)',
            async (parent1TaxDependent, parent2TaxDepentent) => {
                const user = await new UserFactory({}).create();

                const parent1 = Parent.create({
                    firstName: 'Linda',
                    lastName: 'Doe',
                    email: 'linda@example.com',
                    phone: '+32412345678',
                    isMemberTaxDependent: parent1TaxDependent,
                    createdAt: new Date(0),
                });
                const parent2 = Parent.create({
                    firstName: 'Linda',
                    lastName: 'Doe',
                    email: 'peter@example.com',
                    phone: '+32412345678',
                    isMemberTaxDependent: parent2TaxDepentent,
                    createdAt: new Date(1000),
                });

                const member1 = await new MemberFactory({
                    user,
                    details: MemberDetails.create({
                        firstName: 'John',
                        lastName: 'Doe',
                        parents: [parent1],
                        reviewTimes: ReviewTimes.create({
                            times: [
                                ReviewTime.create({
                                    name: 'parents',
                                    reviewedAt: new Date(0),
                                }),
                            ],
                        }),
                    }),
                }).create();

                const member2 = await new MemberFactory({
                    user,
                    details: MemberDetails.create({
                        firstName: 'Jane',
                        lastName: 'Doe',
                        parents: [parent2],
                        reviewTimes: ReviewTimes.create({
                            times: [
                                ReviewTime.create({
                                    name: 'parents',
                                    reviewedAt: new Date(1000),
                                }),
                            ],
                        }),
                    }),
                }).create();

                const token = await SessionService.createSession(user);

                const arr: Body = new PatchableArray();
                const d = new Date();
                const parentsPatch = new PatchableArray() as PatchableArrayAutoEncoder<Parent>;
                parentsPatch.addPatch(
                    Parent.patch({
                        id: parent2.id,
                        email: 'linda@example.com',
                        updatedAt: d,
                    }),
                );

                const patch = MemberWithRegistrationsBlob.patch({
                    id: member2.id,
                    details: MemberDetails.patch({
                        parents: parentsPatch,
                    }),
                });
                arr.addPatch(patch);

                const request = Request.buildJson('PATCH', baseUrl, undefined, arr);
                request.headers.authorization = 'Bearer ' + token.accessToken;
                const response = await testServer.test(endpoint, request);

                // Check returned
                expect(response.status).toBe(200);
                expect(response.body.members.length).toBe(2);

                // Load parents again
                await member1.refresh();
                await member2.refresh();

                // Check all parents equal
                const expectedParent = (isMemberTaxDependent: boolean | null = null) =>
                    Parent.create({
                        ...parent1,
                        id: parent1.id,
                        isMemberTaxDependent,
                        updatedAt: d,
                    });

                expect(member1.details.parents).toEqual([expectedParent(parent1TaxDependent)]);
                expect(member2.details.parents).toEqual([expectedParent(parent2TaxDepentent)]);
            },
        );

        test.each([
            [2, false],
            [3, true],
        ])(
            'Marking %s parents as isMemberTaxDependent throws: %s',
            async (taxDependentCount, shouldThrow) => {
                const user = await new UserFactory({}).create();
                const token = await SessionService.createSession(user);

                const parents = ['Linda', 'John', 'Ann'].map((firstName) =>
                    Parent.create({
                        firstName,
                        lastName: 'Doe',
                        email: firstName.toLowerCase() + '@example.com',
                        updatedAt: new Date(0),
                    }),
                );

                const member = await new MemberFactory({
                    user,
                    details: MemberDetails.create({
                        firstName: 'Child',
                        lastName: 'Doe',
                        parents,
                    }),
                }).create();

                const parentsPatch = new PatchableArray() as PatchableArrayAutoEncoder<Parent>;
                for (const parent of parents.slice(0, taxDependentCount)) {
                    parentsPatch.addPatch(
                        Parent.patch({
                            id: parent.id,
                            isMemberTaxDependent: true,
                        }),
                    );
                }

                const arr: Body = new PatchableArray();
                arr.addPatch(
                    MemberWithRegistrationsBlob.patch({
                        id: member.id,
                        details: MemberDetails.patch({ parents: parentsPatch }),
                    }),
                );

                const request = Request.buildJson('PATCH', baseUrl, undefined, arr);
                request.headers.authorization = 'Bearer ' + token.accessToken;

                if (shouldThrow) {
                    await expect(testServer.test(endpoint, request)).rejects.toThrow(
                        STExpect.simpleError({
                            code: 'invalid_field',
                            field: 'parents',
                        }),
                    );

                    await member.refresh();
                    expect(
                        member.details.parents.filter((p) => p.isMemberTaxDependent === true),
                    ).toHaveLength(0);
                    return;
                }

                const response = await testServer.test(endpoint, request);
                expect(response.status).toBe(200);

                await member.refresh();
                expect(
                    member.details.parents.filter((p) => p.isMemberTaxDependent === true),
                ).toHaveLength(taxDependentCount);
            },
        );
    });
});
