import { logs } from '@opentelemetry/api';
import type { LogRecord } from '@opentelemetry/api';
import { Column, Database } from '@stamhoofd/node-database';
import type { PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray, PatchMap } from '@stamhoofd/common-encoding';
import type { Endpoint } from '@stamhoofd/node-endpoints';
import { Request } from '@stamhoofd/node-endpoints';
import type { Organization, Token } from '@stamhoofd/models';
import {
    Group,
    GroupFactory,
    Member,
    MemberFactory,
    MemberPlatformMembership,
    MemberResponsibilityRecord,
    MemberResponsibilityRecordFactory,
    MemberTemporaryAccess,
    OrganizationFactory,
    OrganizationTagFactory,
    Platform,
    Registration,
    RegistrationFactory,
    RegistrationPeriodFactory,
    User,
    UserFactory,
} from '@stamhoofd/models';
import { SQL } from '@stamhoofd/node-sql';
import { QueueHandler } from '@stamhoofd/queues';
import type { PatchAnswers } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import {
    Address,
    EmergencyContact,
    MemberDetails,
    MemberPlatformMembership as MemberPlatformMembershipStruct,
    MemberResponsibility,
    MemberResponsibilityRecord as MemberResponsibilityRecordStruct,
    MemberWithRegistrationsBlob,
    OrganizationMetaData,
    OrganizationRecordsConfiguration,
    Parent,
    ParentType,
    PermissionRoleForResponsibility,
    Permissions,
    PermissionsResourceKey,
    PlatformMembershipType,
    PlatformMembershipTypeConfig,
    RecordCategory,
    RecordSettings,
    RecordTextAnswer,
    ResourcePermissions,
    ReviewTime,
    ReviewTimes,
    TranslatedString,
    UitpasNumberDetails,
    UitpasSocialTariff,
    UitpasSocialTariffStatus,
    Version,
} from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { Country } from '@stamhoofd/types/Country';
import { Language } from '@stamhoofd/types/Language';
import { vi } from 'vitest';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { initUitpasApi } from '../../../../tests/init/index.js';
import { GroupService } from '../../../services/GroupService.js';
import { RegistrationService } from '../../../services/RegistrationService.js';
import { UniqueMemberNumberService } from '../../../services/UniqueMemberNumberService.js';
import { PatchOrganizationMembersEndpoint } from './PatchOrganizationMembersEndpoint.js';
import { SessionService } from '../../../services/SessionService.js';
import { MemberUserSyncer } from '../../../helpers/MemberUserSyncer.js';

const emit = vi.fn<(record: LogRecord) => void>();

beforeAll(() => {
    logs.setGlobalLoggerProvider({ getLogger: () => ({ emit, enabled: () => true }) });
});

beforeEach(() => {
    emit.mockClear();
});

afterAll(() => {
    logs.disable();
});

const baseUrl = '/organization/members';
const endpoint = new PatchOrganizationMembersEndpoint();
type EndpointType = typeof endpoint;
type Body = EndpointType extends Endpoint<any, any, infer B, any> ? B : never;

const firstName = 'John';
const lastName = 'Doe';
const birthDay = { year: 1993, month: 4, day: 5 };

describe('Endpoint.PatchOrganizationMembersEndpoint', () => {
    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    afterEach(async () => {
        // Delete all members (so the duplicate checks work as expected)
        await Database.delete('DELETE FROM `members`');
        await UniqueMemberNumberService.check();
    });

    describe('Duplicate members', () => {
        test('The security code should be a requirement in userMode platform', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Full }),
                organization, // since we are in platform mode, this will only set the permissions for this organization
            }).create();

            const existingMember = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: true,
                generateSensitiveData: true,
            }).create();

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

        test('Should throw if duplicate member without rights in userMode organization - put', async () => {
            TestUtils.setEnvironment('userMode', 'organization');
            const organization = await new OrganizationFactory({}).create();

            const resources = new Map();

            // Give read permission to the group
            resources.set(
                PermissionsResourceType.Groups,
                new Map([
                    [
                        'id-does-not-matter',
                        ResourcePermissions.create({
                            level: PermissionLevel.Write,
                        }),
                    ],
                ]),
            );

            const user = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.None, resources }),
                organization, // since we are in platform mode, this will only set the permissions for this organization
            }).create();

            const existingMember = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: true,
                generateSensitiveData: true,
                // should be member of the same organization
                organization,
            }).create();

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

        test('Should throw if duplicate member without rights in userMode organization - patch', async () => {
            TestUtils.setEnvironment('userMode', 'organization');
            const organization = await new OrganizationFactory({}).create();

            const resources = new Map();

            const group = await new GroupFactory({
                organization,
            }).create();

            // Give read permission to the group
            resources.set(
                PermissionsResourceType.Groups,
                new Map([
                    [
                        group.id,
                        ResourcePermissions.create({
                            level: PermissionLevel.Write,
                        }),
                    ],
                ]),
            );

            const user = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.None, resources }),
                organization, // since we are in platform mode, this will only set the permissions for this organization
            }).create();

            // existing member
            await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: true,
                generateSensitiveData: true,
                // should be member of the same organization
                organization,
            }).create();

            const memberToPatch = await new MemberFactory({
                // A typo of the existing member's first name, so correcting it (below) is allowed
                // and still triggers the duplicate detection
                firstName: firstName + 'n',
                lastName,
                birthDay,
                generateData: true,
                generateSensitiveData: true,
                // should be member of the same organization
                organization,
            }).create();

            // Register this member
            await new RegistrationFactory({
                member: memberToPatch,
                group,
            }).create();

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();

            // create a patch that sets the firstName to the same as the existing member
            const patch = MemberWithRegistrationsBlob.patch({
                id: memberToPatch.id,
                details: MemberDetails.patch({
                    firstName,
                }),
            });

            arr.addPatch(patch);

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.errorWithCode('known_member_missing_rights'),
            );
        });

        test('Should be able to create duplicate from another organization in userMode organization', async () => {
            TestUtils.setEnvironment('userMode', 'organization');
            const organization = await new OrganizationFactory({}).create();
            const otherOrganization = await new OrganizationFactory({}).create();

            const resources = new Map();

            // Give read permission to the group
            resources.set(
                PermissionsResourceType.Groups,
                new Map([
                    [
                        'id-does-not-matter',
                        ResourcePermissions.create({
                            level: PermissionLevel.Write,
                        }),
                    ],
                ]),
            );

            const user = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.None, resources }),
                organization, // since we are in platform mode, this will only set the permissions for this organization
            }).create();

            const existingMember = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: true,
                generateSensitiveData: true,
                // member of other organization
                organization: otherOrganization,
                details: MemberDetails.create({
                    email: 'existing@test.be',
                }),
            }).create();

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            const newBirthDay = new Date(existingMember.details.birthDay!.getTime() + 1);
            const put = MemberWithRegistrationsBlob.create({
                details: MemberDetails.create({
                    firstName,
                    lastName,
                    birthDay: newBirthDay,
                    email: 'anewemail@example.com',
                }),
            });
            arr.addPut(put);

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);

            // Check id of the returned memeber does not match the existing member (should not merge)
            expect(response.body.members.length).toBe(1);
            expect(response.body.members[0].id).not.toBe(existingMember.id);

            // Check data matches the original data + changes from the put
            const member = response.body.members[0];
            expect(member.details.firstName).toBe(firstName);
            expect(member.details.lastName).toBe(lastName);
            expect(member.details.birthDay).toEqual(newBirthDay);
            expect(member.details.email).toBe('anewemail@example.com'); // this has been merged
            expect(member.details.alternativeEmails).toHaveLength(0);
        });

        test("A security code is required when user it's email is not listed on an existing member", async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Full }),
                organization,
                email: 'attacker@example.com',
            }).create();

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
            const user = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Full }),
                organization,
                email: 'owner@example.com',
            }).create();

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
            const user = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Full }),
                organization,
                email: 'responsible-owner@example.com',
            }).create();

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

        test('A duplicate member with existing registrations returns those registrations after a merge', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Full }),
                organization, // since we are in platform mode, this will only set the permissions for this organization
            }).create();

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
                        createdAt: new Date(500),
                    }),
                ],
            });

            console.error(details.parents);
            Column.setJSONVersion(Version);

            const existingMember = await new MemberFactory({
                birthDay,
                details,
            }).create();
            console.error(existingMember.details.parents);
            console.error(existingMember.details.parents[0].encode({ version: Version }));
            console.error(
                MemberDetails.decodeField(existingMember.details.encode({ version: Version }), {
                    version: Version,
                }),
            );

            console.error();

            const rawData = await SQL.select()
                .from('members')
                .where('id', existingMember.id)
                .fetch();
            console.error(rawData);

            await existingMember.refresh();
            console.error(existingMember.details.parents);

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
        });

        test.skip('Creating a member with duplicate member number throws invalid_field', async () => {
            TestUtils.setEnvironment('userMode', 'platform');
            await UniqueMemberNumberService.check();

            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Full }),
                organization,
            }).create();

            const existingMember = await new MemberFactory({
                firstName: 'Existing',
                lastName: 'Member',
                birthDay,
                generateData: false,
            }).create();
            existingMember.details.memberNumber = 'LID-100';
            // should have same organization id as new member with same member number
            existingMember.organizationId = organization.id;
            await existingMember.save();

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            const put = MemberWithRegistrationsBlob.create({
                details: MemberDetails.create({
                    firstName: 'New',
                    lastName: 'Member',
                    birthDay: new Date('2015-01-01'),
                    memberNumber: 'LID-100',
                }),
            });
            arr.addPut(put);

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;

            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.errorWithCode('invalid_field'),
            );
        });

        test('Creating a member with duplicate member number does not invalid_field in organization mode', async () => {
            TestUtils.setEnvironment('userMode', 'organization');
            await UniqueMemberNumberService.check();

            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Full }),
                organization,
            }).create();

            const existingMember = await new MemberFactory({
                firstName: 'Existing',
                lastName: 'Member',
                birthDay,
                generateData: false,
            }).create();
            existingMember.details.memberNumber = 'LID-100';
            // should have same organization id as new member with same member number
            existingMember.organizationId = organization.id;
            await existingMember.save();

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            const put = MemberWithRegistrationsBlob.create({
                details: MemberDetails.create({
                    firstName: 'New',
                    lastName: 'Member',
                    birthDay: new Date('2015-01-01'),
                    memberNumber: 'LID-100',
                }),
            });
            arr.addPut(put);

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;

            const response = await testServer.test(endpoint, request);
            expect(response.body.members[0].details.memberNumber).toEqual('LID-100');
        });
    });

    describe('Member number', () => {
        const patchMemberNumberAsLinkedAdmin = async () => {
            const organization = await new OrganizationFactory({}).create();
            const admin = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Full }),
                organization,
            }).create();

            // The admin is also a user manager of this member
            const member = await new MemberFactory({
                organization,
                firstName,
                lastName,
                birthDay,
                generateData: false,
                user: admin,
            }).create();
            await new RegistrationFactory({ member, organization }).create();

            const token = await SessionService.createSession(admin);

            const arr: Body = new PatchableArray();
            arr.addPatch(
                MemberWithRegistrationsBlob.patch({
                    id: member.id,
                    details: MemberDetails.patch({ memberNumber: 'LID-200' }),
                }),
            );

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            await testServer.test(endpoint, request);

            return (await Member.getByID(member.id))!;
        };

        test('An admin who is also a user manager of the member can set the member number in organization mode', async () => {
            TestUtils.setEnvironment('userMode', 'organization');
            await UniqueMemberNumberService.check();

            const member = await patchMemberNumberAsLinkedAdmin();
            expect(member.details.memberNumber).toBe('LID-200');
        });

        test('The member number cannot be set in platform mode', async () => {
            const member = await patchMemberNumberAsLinkedAdmin();
            expect(member.details.memberNumber).toBeNull();
        });
    });

    describe('Language', () => {
        test('Changing the language of a member also changes the language of its users', async () => {
            const organization = await new OrganizationFactory({}).create();
            const admin = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Full }),
                organization,
            }).create();

            const memberUser = await new UserFactory({ organization }).create();
            memberUser.language = Language.Dutch;
            await memberUser.save();

            const member = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
                user: memberUser,
            }).create();
            await new RegistrationFactory({ member, organization }).create();

            const token = await SessionService.createSession(admin);
            const arr: Body = new PatchableArray();
            arr.addPatch(
                MemberWithRegistrationsBlob.patch({
                    id: member.id,
                    details: MemberDetails.patch({ language: Language.French }),
                }),
            );

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);
            expect(response.body.members[0].details.language).toBe(Language.French);

            const updatedUser = await User.getByID(memberUser.id);
            expect(updatedUser!.language).toBe(Language.French);

            // Admin is not a user of the member, so it keeps its own language
            const updatedAdmin = await User.getByID(admin.id);
            expect(updatedAdmin!.language).toBeNull();
        });

        test('Patching other details does not change the language of users', async () => {
            const organization = await new OrganizationFactory({}).create();
            const admin = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Full }),
                organization,
            }).create();

            const memberUser = await new UserFactory({ organization }).create();
            memberUser.language = Language.English;
            await memberUser.save();

            const member = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
                user: memberUser,
            }).create();
            await new RegistrationFactory({ member, organization }).create();

            const token = await SessionService.createSession(admin);
            const arr: Body = new PatchableArray();
            arr.addPatch(
                MemberWithRegistrationsBlob.patch({
                    id: member.id,
                    details: MemberDetails.patch({ firstName: 'Changed' }),
                }),
            );

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            await testServer.test(endpoint, request);

            const updatedUser = await User.getByID(memberUser.id);
            expect(updatedUser!.language).toBe(Language.English);
        });
    });

    describe('Permission checking', () => {
        test('An admin cannot edit members of a different organization', async () => {
            const organization = await new OrganizationFactory({}).create();
            const otherOrganization = await new OrganizationFactory({}).create();

            const user = await new UserFactory({
                permissions: Permissions.create({
                    level: PermissionLevel.Full,
                }),
                organization, // since we are in platform mode, this will only set the permissions for this organization
            }).create();

            const member = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
            }).create();

            // Register this member
            await new RegistrationFactory({
                member,
                organization: otherOrganization,
            }).create();

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            const patch = MemberWithRegistrationsBlob.patch({
                id: member.id,
                details: MemberDetails.patch({
                    firstName: 'Changed',
                }),
            });
            arr.addPatch(patch);

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.errorWithCode('not_found'),
            );
        });

        test('An admin can edit members registered in its own organization', async () => {
            const organization = await new OrganizationFactory({}).create();

            const user = await new UserFactory({
                permissions: Permissions.create({
                    level: PermissionLevel.Full,
                }),
                organization, // since we are in platform mode, this will only set the permissions for this organization
            }).create();

            const member = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
            }).create();

            // Register this member
            await new RegistrationFactory({
                member,
                organization,
            }).create();

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            const patch = MemberWithRegistrationsBlob.patch({
                id: member.id,
                details: MemberDetails.patch({
                    firstName: 'Changed',
                }),
            });
            arr.addPatch(patch);

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);

            // Check returned
            expect(response.status).toBe(200);
            expect(response.body.members.length).toBe(1);
            const memberStruct = response.body.members[0];
            expect(memberStruct.details).toMatchObject({
                firstName: 'Changed',
            });
        });

        test('A registration grants permission to a member', async () => {
            // Member had a deactivated registration with a group that should give the admin acecss to the member, but since it is deactivated -> no access
            const organization = await new OrganizationFactory({}).create();
            const resources = new Map();

            const group = await new GroupFactory({
                organization,
            }).create();

            // Give read permission to the group
            resources.set(
                PermissionsResourceType.Groups,
                new Map([
                    [
                        group.id,
                        ResourcePermissions.create({
                            level: PermissionLevel.Write,
                        }),
                    ],
                ]),
            );

            const user = await new UserFactory({
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    resources,
                }),
                organization, // since we are in platform mode, this will only set the permissions for this organization
            }).create();

            const member = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
            }).create();

            // Register this member
            await new RegistrationFactory({
                member,
                group,
            }).create();

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            const patch = MemberWithRegistrationsBlob.patch({
                id: member.id,
                details: MemberDetails.patch({
                    // Changing the last name is always allowed; it proves the registration grants write access
                    lastName: 'Changed',
                }),
            });
            arr.addPatch(patch);

            // Try to request all members at organization
            const request = Request.patch({
                path: baseUrl,
                host: organization.getApiHost(),
                body: arr,
                headers: {
                    authorization: 'Bearer ' + token.accessToken,
                },
            });
            const response = await testServer.test(endpoint, request);

            // Check returned
            expect(response.status).toBe(200);
            expect(response.body.members.length).toBe(1);
            const memberStruct = response.body.members[0];
            expect(memberStruct.details).toMatchObject({
                lastName: 'Changed',
            });
        });

        test('[REGRESSION] A deactivated registration does not grant permission to a member', async () => {
            // Member had a deactivated registration with a group that should give the admin acecss to the member, but since it is deactivated -> no access
            const organization = await new OrganizationFactory({}).create();
            const resources = new Map();

            const group = await new GroupFactory({
                organization,
            }).create();

            // Give read permission to the group
            resources.set(
                PermissionsResourceType.Groups,
                new Map([
                    [
                        group.id,
                        ResourcePermissions.create({
                            level: PermissionLevel.Write,
                        }),
                    ],
                ]),
            );

            const user = await new UserFactory({
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    resources,
                }),
                organization, // since we are in platform mode, this will only set the permissions for this organization
            }).create();

            const member = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
            }).create();

            // Register this member
            await new RegistrationFactory({
                member,
                group,
                deactivatedAt: new Date(),
            }).create();

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            const patch = MemberWithRegistrationsBlob.patch({
                id: member.id,
                details: MemberDetails.patch({
                    firstName: 'Changed',
                }),
            });
            arr.addPatch(patch);

            // Try to request all members at organization
            const request = Request.patch({
                path: baseUrl,
                host: organization.getApiHost(),
                body: arr,
                headers: {
                    authorization: 'Bearer ' + token.accessToken,
                },
            });
            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.simpleError({
                    code: 'not_found',
                }),
            );

            await member.refresh();

            // Not changed
            expect(member.details.firstName).toEqual(firstName);
        });

        test('[REGRESSION] A failed PUT with the id of an existing member does not grant temporary access to that member', async () => {
            const organization = await new OrganizationFactory({}).create();
            const resources = new Map();

            const group = await new GroupFactory({
                organization,
            }).create();

            const otherGroup = await new GroupFactory({
                organization,
            }).create();

            resources.set(
                PermissionsResourceType.Groups,
                new Map([
                    [
                        group.id,
                        ResourcePermissions.create({
                            level: PermissionLevel.Write,
                        }),
                    ],
                ]),
            );

            const user = await new UserFactory({
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    resources,
                }),
                organization, // since we are in platform mode, this will only set the permissions for this organization
            }).create();

            const victim = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: true,
                generateSensitiveData: true,
            }).create();

            await new RegistrationFactory({
                member: victim,
                group: otherGroup,
            }).create();

            const token = await SessionService.createSession(user);

            // No birthday, so the duplicate check is skipped
            const arr: Body = new PatchableArray();
            arr.addPut(
                MemberWithRegistrationsBlob.create({
                    id: victim.id,
                    details: MemberDetails.create({
                        firstName: 'x',
                        lastName: 'y',
                    }),
                }),
            );

            const putRequest = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            putRequest.headers.authorization = 'Bearer ' + token.accessToken;
            const putError = await testServer.test(endpoint, putRequest).then(
                () => null,
                (e: unknown) => e,
            );
            expect(putError).not.toBeNull();

            // The access assertions below guard the vulnerability, whatever error the PUT produced
            expect(await MemberTemporaryAccess.getActiveForUser(user.id)).not.toContainEqual(
                expect.objectContaining({ memberId: victim.id }),
            );

            const patchArr: Body = new PatchableArray();
            patchArr.addPatch(
                MemberWithRegistrationsBlob.patch({
                    id: victim.id,
                    details: MemberDetails.patch({
                        email: 'attacker@example.com',
                    }),
                }),
            );

            const patchRequest = Request.buildJson(
                'PATCH',
                baseUrl,
                organization.getApiHost(),
                patchArr,
            );
            patchRequest.headers.authorization = 'Bearer ' + token.accessToken;
            await expect(testServer.test(endpoint, patchRequest)).rejects.toThrow(
                STExpect.errorWithCode('not_found'),
            );

            await victim.refresh();
            expect(victim.details.firstName).toEqual(firstName);
            expect(victim.details.email).not.toEqual('attacker@example.com');

            expect(putError).toEqual(STExpect.errorWithCode('invalid_field'));
        });

        test('A limited admin can patch a member it created in an earlier request', async () => {
            const organization = await new OrganizationFactory({}).create();
            const resources = new Map();

            const group = await new GroupFactory({
                organization,
            }).create();

            resources.set(
                PermissionsResourceType.Groups,
                new Map([
                    [
                        group.id,
                        ResourcePermissions.create({
                            level: PermissionLevel.Write,
                        }),
                    ],
                ]),
            );

            const user = await new UserFactory({
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    resources,
                }),
                organization, // since we are in platform mode, this will only set the permissions for this organization
            }).create();

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            const put = MemberWithRegistrationsBlob.create({
                details: MemberDetails.create({
                    firstName,
                    lastName,
                    birthDay: new Date(1993, 3, 5),
                }),
            });
            arr.addPut(put);

            const putRequest = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            putRequest.headers.authorization = 'Bearer ' + token.accessToken;
            const putResponse = await testServer.test(endpoint, putRequest);
            expect(putResponse.body.members.length).toBe(1);
            const memberId = putResponse.body.members[0].id;

            // The member has no registrations yet, so only the temporary access can grant this
            const patchArr: Body = new PatchableArray();
            patchArr.addPatch(
                MemberWithRegistrationsBlob.patch({
                    id: memberId,
                    details: MemberDetails.patch({
                        firstName: 'Changed',
                    }),
                }),
            );

            const patchRequest = Request.buildJson(
                'PATCH',
                baseUrl,
                organization.getApiHost(),
                patchArr,
            );
            patchRequest.headers.authorization = 'Bearer ' + token.accessToken;
            const patchResponse = await testServer.test(endpoint, patchRequest);
            expect(patchResponse.body.members[0].details.firstName).toBe('Changed');
        });

        test('A full platform admin can edit members without registrations', async () => {
            const organization = await new OrganizationFactory({}).create();

            const user = await new UserFactory({
                globalPermissions: Permissions.create({
                    level: PermissionLevel.Full,
                }),
            }).create();

            const member = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
            }).create();

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            const patch = MemberWithRegistrationsBlob.patch({
                id: member.id,
                details: MemberDetails.patch({
                    firstName: 'Changed',
                }),
            });
            arr.addPatch(patch);

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);

            // Check returned
            expect(response.status).toBe(200);
            expect(response.body.members.length).toBe(1);
            const memberStruct = response.body.members[0];
            expect(memberStruct.details).toMatchObject({
                firstName: 'Changed',
            });
        });

        test('[Regression] A platform admin with all tag access can edit members without registrations', async () => {
            const organization = await new OrganizationFactory({}).create();

            const user = await new UserFactory({
                globalPermissions: Permissions.create({
                    level: PermissionLevel.None,
                    resources: new Map([
                        // All Tags
                        [
                            PermissionsResourceType.OrganizationTags,
                            new Map([
                                [
                                    PermissionsResourceKey.All,
                                    ResourcePermissions.create({ level: PermissionLevel.Full }),
                                ],
                            ]),
                        ],
                    ]),
                }),
            }).create();

            const member = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
            }).create();

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            const patch = MemberWithRegistrationsBlob.patch({
                id: member.id,
                details: MemberDetails.patch({
                    firstName: 'Changed',
                }),
            });
            arr.addPatch(patch);

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);

            // Check returned
            expect(response.status).toBe(200);
            expect(response.body.members.length).toBe(1);
            const memberStruct = response.body.members[0];
            expect(memberStruct.details).toMatchObject({
                firstName: 'Changed',
            });
        });
    });

    describe('Name and birth date changes', () => {
        test('A non-full admin cannot drastically change the first name of a member', async () => {
            const organization = await new OrganizationFactory({}).create();

            const group = await new GroupFactory({ organization }).create();
            const resources = new Map();
            resources.set(
                PermissionsResourceType.Groups,
                new Map([[group.id, ResourcePermissions.create({ level: PermissionLevel.Write })]]),
            );

            const user = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.None, resources }),
                organization,
            }).create();

            const member = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
            }).create();
            await new RegistrationFactory({ member, group }).create();

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            arr.addPatch(
                MemberWithRegistrationsBlob.patch({
                    id: member.id,
                    details: MemberDetails.patch({ firstName: 'Michael' }),
                }),
            );

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.errorWithCode('not_allowed'),
            );
        });

        test('A full admin can drastically change the name and birth date of a member', async () => {
            const organization = await new OrganizationFactory({}).create();

            const user = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Full }),
                organization,
            }).create();

            const member = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
            }).create();
            await new RegistrationFactory({ member, organization }).create();

            const token = await SessionService.createSession(user);

            const base = member.details.birthDay!;
            const newBirthDay = new Date(
                base.getFullYear() + 5,
                base.getMonth() + 4,
                base.getDate() + 6,
            );

            const arr: Body = new PatchableArray();
            arr.addPatch(
                MemberWithRegistrationsBlob.patch({
                    id: member.id,
                    details: MemberDetails.patch({ firstName: 'Michael', birthDay: newBirthDay }),
                }),
            );

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);

            expect(response.status).toBe(200);
            expect(response.body.members[0].details.firstName).toBe('Michael');
            expect(response.body.members[0].details.birthDay?.getFullYear()).toBe(
                base.getFullYear() + 5,
            );
        });
    });

    describe('Email changes', () => {
        const addResponsibility = async (
            member: Member,
            level: PermissionLevel,
            organizationId: string | undefined = undefined,
        ) => {
            await new MemberResponsibilityRecordFactory({
                member,
                responsibility: MemberResponsibility.create({
                    permissions: PermissionRoleForResponsibility.create({
                        level,
                    }),
                    organizationBased: !!organizationId,
                }),
                organizationId,
            }).create();

            await MemberUserSyncer.onChangeMember(member);
        };

        test('A non-full admin cannot change the email of a member with a function', async () => {
            const organization = await new OrganizationFactory({}).create();

            const group = await new GroupFactory({ organization }).create();
            const resources = new Map();
            resources.set(
                PermissionsResourceType.Groups,
                new Map([[group.id, ResourcePermissions.create({ level: PermissionLevel.None })]]),
            );

            const user = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Write, resources }),
                organization,
            }).create();

            const memberUser = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Full, resources }),
                organization,
            }).create();

            const member = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
                user: memberUser,
            }).create();
            await new RegistrationFactory({ member, group }).create();
            await addResponsibility(member, PermissionLevel.Full, organization.id);

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            arr.addPatch(
                MemberWithRegistrationsBlob.patch({
                    id: member.id,
                    details: MemberDetails.patch({ email: 'test@stamhoofd.be' }),
                }),
            );

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.simpleError({
                    code: 'permission_denied',
                    statusCode: 403,
                }),
            );
        });

        test('A non-full admin cannot change the phone number of a member with a function', async () => {
            // The security code can be sent by SMS, so a new number gives access to the member
            const organization = await new OrganizationFactory({}).create();
            const group = await new GroupFactory({ organization }).create();

            const user = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Write }),
                organization,
            }).create();

            const member = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
            }).create();
            await new RegistrationFactory({ member, group }).create();
            await addResponsibility(member, PermissionLevel.Full, organization.id);

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            arr.addPatch(
                MemberWithRegistrationsBlob.patch({
                    id: member.id,
                    details: MemberDetails.patch({ phone: '+32412345678' }),
                }),
            );

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.simpleError({ code: 'permission_denied', statusCode: 403 }),
            );

            await member.refresh();
            expect(member.details.phone).toBeNull();
        });

        test('A non-full admin can re-save the existing phone number of a member with a function in another format', async () => {
            // The frontend reformats the number on every save
            const organization = await new OrganizationFactory({}).create();
            const group = await new GroupFactory({ organization }).create();

            const user = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Write }),
                organization,
            }).create();

            const member = await new MemberFactory({
                details: MemberDetails.create({
                    firstName,
                    lastName,
                    birthDay: new Date(1993, 3, 5),
                    phone: '+32412345678',
                }),
            }).create();
            await new RegistrationFactory({ member, group }).create();
            await addResponsibility(member, PermissionLevel.Full, organization.id);

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            arr.addPatch(
                MemberWithRegistrationsBlob.patch({
                    id: member.id,
                    details: MemberDetails.patch({ phone: '+32 412 34 56 78' }),
                }),
            );

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);
            expect(response.body.members[0].details.phone).toBe('+32 412 34 56 78');
        });

        test('A non-full admin can change the phone number of a member without a function', async () => {
            const organization = await new OrganizationFactory({}).create();
            const group = await new GroupFactory({ organization }).create();

            const user = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Write }),
                organization,
            }).create();

            const member = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
            }).create();
            await new RegistrationFactory({ member, group }).create();

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            arr.addPatch(
                MemberWithRegistrationsBlob.patch({
                    id: member.id,
                    details: MemberDetails.patch({ phone: '+32412345678' }),
                }),
            );

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);
            expect(response.body.members[0].details.phone).toBe('+32412345678');
        });

        test('A full admin can change the phone number of a member with a function', async () => {
            const organization = await new OrganizationFactory({}).create();
            const group = await new GroupFactory({ organization }).create();

            const user = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Full }),
                organization,
            }).create();

            const member = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
            }).create();
            await new RegistrationFactory({ member, group }).create();
            await addResponsibility(member, PermissionLevel.Full, organization.id);

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            arr.addPatch(
                MemberWithRegistrationsBlob.patch({
                    id: member.id,
                    details: MemberDetails.patch({ phone: '+32412345678' }),
                }),
            );

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);
            expect(response.body.members[0].details.phone).toBe('+32412345678');
        });

        test('A non-full admin cannot change email to empty string', async () => {
            const organization = await new OrganizationFactory({}).create();

            const group = await new GroupFactory({ organization }).create();
            const resources = new Map();
            resources.set(
                PermissionsResourceType.Groups,
                new Map([[group.id, ResourcePermissions.create({ level: PermissionLevel.None })]]),
            );

            const user = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Write, resources }),
                organization,
            }).create();

            const memberUser = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Full, resources }),
                organization,
            }).create();

            const member = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
                user: memberUser,
            }).create();
            await new RegistrationFactory({ member, group }).create();
            await addResponsibility(member, PermissionLevel.Full, organization.id);

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            arr.addPatch(
                MemberWithRegistrationsBlob.patch({
                    id: member.id,
                    details: MemberDetails.patch({ email: '' }),
                }),
            );

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.simpleError({
                    code: 'permission_denied',
                    statusCode: 403,
                }),
            );
        });

        test('A non-full platform admin cannot change the email of a member with with global permissions', async () => {
            const organization = await new OrganizationFactory({}).create();

            const user = await new UserFactory({
                globalPermissions: Permissions.create({
                    level: PermissionLevel.Write,
                }),
                organization,
            }).create();

            const memberUser = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
                organization,
            }).create();

            const member = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
                user: memberUser,
            }).create();
            await addResponsibility(member, PermissionLevel.Full, organization.id);

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            arr.addPatch(
                MemberWithRegistrationsBlob.patch({
                    id: member.id,
                    details: MemberDetails.patch({ email: 'test@stamhoofd.be' }),
                }),
            );

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.simpleError({
                    code: 'permission_denied',
                    statusCode: 403,
                }),
            );
        });

        test('A full admin can change the email of a member with a function', async () => {
            const organization = await new OrganizationFactory({}).create();

            const group = await new GroupFactory({ organization }).create();
            const resources = new Map();
            resources.set(
                PermissionsResourceType.Groups,
                new Map([[group.id, ResourcePermissions.create({ level: PermissionLevel.Write })]]),
            );

            const user = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Full }),
                organization,
            }).create();

            const memberUser = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Write, resources }),
                organization,
            }).create();

            const member = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
                user: memberUser,
            }).create();
            await new RegistrationFactory({ member, group }).create();
            await addResponsibility(member, PermissionLevel.Write, organization.id);

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            arr.addPatch(
                MemberWithRegistrationsBlob.patch({
                    id: member.id,
                    details: MemberDetails.patch({ email: 'test@stamhoofd.be' }),
                }),
            );

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);

            expect(response.status).toBe(200);
            expect(response.body.members[0].details.email).toBe('test@stamhoofd.be');
        });

        test('A full platform admin can change the email of a member with global permissions', async () => {
            const organization = await new OrganizationFactory({}).create();

            const group = await new GroupFactory({ organization }).create();
            const user = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
                organization,
            }).create();

            const memberUser = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Write }),
                organization,
            }).create();

            const member = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
                user: memberUser,
            }).create();
            await new RegistrationFactory({ member, group }).create();
            await addResponsibility(member, PermissionLevel.Write, organization.id);

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            arr.addPatch(
                MemberWithRegistrationsBlob.patch({
                    id: member.id,
                    details: MemberDetails.patch({ email: 'test@stamhoofd.be' }),
                }),
            );

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);

            expect(response.status).toBe(200);
            expect(response.body.members[0].details.email).toBe('test@stamhoofd.be');
        });
        test('A non-full admin allows alternativeEmails with empty patch', async () => {
            const organization = await new OrganizationFactory({}).create();

            const group = await new GroupFactory({ organization }).create();
            const resources = new Map();
            resources.set(
                PermissionsResourceType.Groups,
                new Map([[group.id, ResourcePermissions.create({ level: PermissionLevel.Write })]]),
            );

            const user = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Write, resources }),
                organization,
            }).create();

            const memberUser = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Full, resources }),
                organization,
            }).create();

            const member = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
                user: memberUser,
            }).create();
            await new RegistrationFactory({ member, group }).create();
            await addResponsibility(member, PermissionLevel.Full, organization.id);

            const token = await SessionService.createSession(user);

            const arr: Body = new PatchableArray();
            arr.addPatch(
                MemberWithRegistrationsBlob.patch({
                    id: member.id,
                    details: MemberDetails.patch({ alternativeEmails: new PatchableArray() }),
                }),
            );

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);
            expect(response.body.members[0].details.alternativeEmails.length).toBe(0);
        });

        test('Only an admin that can change the email addresses of a member with a function receives the security code', async () => {
            const organization = await new OrganizationFactory({}).create();
            const group = await new GroupFactory({ organization }).create();

            const writeAdmin = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Write }),
                organization,
            }).create();

            const fullAdmin = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Full }),
                organization,
            }).create();

            const member = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
            }).create();
            member.details.securityCode = 'ABCD1234WXYZ5678';
            await member.save();
            await new RegistrationFactory({ member, group }).create();
            await addResponsibility(member, PermissionLevel.Full, organization.id);

            const patchAddress = async (admin: User) => {
                const token = await SessionService.createSession(admin);
                const arr: Body = new PatchableArray();
                arr.addPatch(
                    MemberWithRegistrationsBlob.patch({
                        id: member.id,
                        details: MemberDetails.patch({
                            address: Address.create({
                                street: 'Kerkstraat',
                                number: '1',
                                postalCode: '9000',
                                city: 'Gent',
                                country: Country.Belgium,
                            }),
                        }),
                    }),
                );

                const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
                request.headers.authorization = 'Bearer ' + token.accessToken;
                return await testServer.test(endpoint, request);
            };

            const writeResponse = await patchAddress(writeAdmin);
            expect(writeResponse.body.members[0].details.securityCode).toBeNull();

            const fullResponse = await patchAddress(fullAdmin);
            expect(fullResponse.body.members[0].details.securityCode).toBe('ABCD1234WXYZ5678');
        });

        test('A non-full admin can remove, but not add unverified emails of a member with a function', async () => {
            const organization = await new OrganizationFactory({}).create();
            const group = await new GroupFactory({ organization }).create();

            const admin = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Write }),
                organization,
            }).create();

            const member = await new MemberFactory({
                details: MemberDetails.create({
                    firstName,
                    lastName,
                    unverifiedEmails: ['old@example.com'],
                }),
            }).create();
            await new RegistrationFactory({ member, group }).create();
            await addResponsibility(member, PermissionLevel.Full, organization.id);

            const patchUnverifiedEmails = async (
                unverifiedEmails: PatchableArray<string, string, string>,
            ) => {
                const token = await SessionService.createSession(admin);
                const arr: Body = new PatchableArray();
                arr.addPatch(
                    MemberWithRegistrationsBlob.patch({
                        id: member.id,
                        details: MemberDetails.patch({ unverifiedEmails }),
                    }),
                );

                const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
                request.headers.authorization = 'Bearer ' + token.accessToken;
                return await testServer.test(endpoint, request);
            };

            const add = new PatchableArray<string, string, string>();
            add.addPut('attacker@example.com');
            await expect(patchUnverifiedEmails(add)).rejects.toThrow(
                STExpect.simpleError({ code: 'permission_denied', statusCode: 403 }),
            );

            const remove = new PatchableArray<string, string, string>();
            remove.addDelete('old@example.com');
            const response = await patchUnverifiedEmails(remove);
            expect(response.body.members[0].details.unverifiedEmails).toEqual([]);
        });

        describe('Duplicate members', () => {
            let memberCount = 0;

            const setup = async () => {
                // A unique name per member avoids hitting the duplicate check rate limiter
                const lastName = `Duplicate${++memberCount}`;
                const organization = await new OrganizationFactory({}).create();
                const group = await new GroupFactory({ organization }).create();

                const admin = await new UserFactory({
                    permissions: Permissions.create({ level: PermissionLevel.Write }),
                    organization,
                }).create();

                const member = await new MemberFactory({
                    birthDay,
                    details: MemberDetails.create({
                        firstName,
                        lastName,
                        email: 'original@example.com',
                        securityCode: 'ABCD1234WXYZ5678',
                    }),
                }).create();
                await new RegistrationFactory({ member, group }).create();
                await addResponsibility(member, PermissionLevel.Full, organization.id);

                const createDuplicate = async (details: Partial<MemberDetails>) => {
                    const token = await SessionService.createSession(admin);
                    const arr: Body = new PatchableArray();
                    arr.addPut(
                        MemberWithRegistrationsBlob.create({
                            details: MemberDetails.create({
                                firstName,
                                lastName,
                                birthDay: member.details.birthDay,
                                ...details,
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
                    return await testServer.test(endpoint, request);
                };

                return { member, createDuplicate };
            };

            test.each([
                ['an email', { email: 'attacker@example.com' }],
                [
                    'a parent email',
                    {
                        parents: [
                            Parent.create({
                                firstName: 'Eve',
                                lastName: 'Doe',
                                email: 'attacker@example.com',
                            }),
                        ],
                    },
                ],
                ['an unverified email', { unverifiedEmails: ['attacker@example.com'] }],
                ['a phone number', { phone: '+32412345678' }],
                [
                    'a parent phone number',
                    {
                        parents: [
                            Parent.create({
                                firstName: 'Eve',
                                lastName: 'Doe',
                                phone: '+32412345678',
                            }),
                        ],
                    },
                ],
            ])(
                'A non-full admin cannot add %s to a member with a function by creating a duplicate',
                async (_, details) => {
                    const { member, createDuplicate } = await setup();

                    await expect(createDuplicate(details)).rejects.toThrow(
                        STExpect.simpleError({ code: 'permission_denied', statusCode: 403 }),
                    );

                    await member.refresh();
                    expect(member.details.email).toBe('original@example.com');
                    expect(member.details.alternativeEmails).toEqual([]);
                    expect(member.details.parents).toEqual([]);
                    expect(member.details.unverifiedEmails).toEqual([]);
                    expect(member.details.phone).toBeNull();
                },
            );

            test('A non-full admin can only keep a parent email without access of a member with a function when creating a duplicate', async () => {
                const { member, createDuplicate } = await setup();

                // Adult member, so parents do not have access by default
                member.details.parents = [
                    Parent.create({
                        firstName: 'Linda',
                        lastName: 'Doe',
                        email: 'parent@example.com',
                    }),
                ];
                await member.save();
                expect(member.details.calculatedParentsHaveAccess).toBe(false);

                await expect(createDuplicate({ email: 'parent@example.com' })).rejects.toThrow(
                    STExpect.simpleError({ code: 'permission_denied', statusCode: 403 }),
                );

                await member.refresh();
                expect(member.details.email).toBe('original@example.com');

                const sameParent = await createDuplicate({
                    parents: [
                        Parent.create({
                            firstName: 'Linda',
                            lastName: 'Doe',
                            email: 'parent@example.com',
                        }),
                    ],
                });
                expect(sameParent.body.members[0].id).toBe(member.id);
            });

            test('A non-full admin can create a duplicate of a member with a function without new contact details, or with its security code', async () => {
                const { member, createDuplicate } = await setup();

                const address = Address.create({
                    street: 'Kerkstraat',
                    number: '1',
                    postalCode: '9000',
                    city: 'Gent',
                    country: Country.Belgium,
                });
                const withoutNewContactDetails = await createDuplicate({
                    email: 'original@example.com',
                    address,
                });
                expect(withoutNewContactDetails.body.members[0].id).toBe(member.id);
                expect(withoutNewContactDetails.body.members[0].details.address?.street).toBe(
                    'Kerkstraat',
                );

                const withSecurityCode = await createDuplicate({
                    email: 'new@example.com',
                    securityCode: 'ABCD1234WXYZ5678',
                });
                expect(withSecurityCode.body.members[0].id).toBe(member.id);
                expect(withSecurityCode.body.members[0].details.email).toBe('new@example.com');
            });
        });

        describe('Parent email addresses', () => {
            const setup = async () => {
                const organization = await new OrganizationFactory({}).create();
                const group = await new GroupFactory({ organization }).create();

                const admin = await new UserFactory({
                    permissions: Permissions.create({ level: PermissionLevel.Write }),
                    organization,
                }).create();

                const parent = Parent.create({
                    firstName: 'Linda',
                    lastName: 'Doe',
                    email: 'linda@example.com',
                });
                const member = await new MemberFactory({
                    details: MemberDetails.create({ firstName, lastName, parents: [parent] }),
                }).create();
                await new RegistrationFactory({ member, group }).create();
                await addResponsibility(member, PermissionLevel.Full, organization.id);

                const patchParents = async (parents: PatchableArrayAutoEncoder<Parent>) => {
                    const token = await SessionService.createSession(admin);
                    const arr: Body = new PatchableArray();
                    arr.addPatch(
                        MemberWithRegistrationsBlob.patch({
                            id: member.id,
                            details: MemberDetails.patch({ parents }),
                        }),
                    );

                    const request = Request.buildJson(
                        'PATCH',
                        baseUrl,
                        organization.getApiHost(),
                        arr,
                    );
                    request.headers.authorization = 'Bearer ' + token.accessToken;
                    return await testServer.test(endpoint, request);
                };

                return { member, parent, patchParents };
            };

            test.each([
                [
                    'changing the email of a parent',
                    (parent: Parent) =>
                        Parent.patch({ id: parent.id, email: 'attacker@example.com' }),
                ],
                [
                    'adding an alternative email to a parent',
                    (parent: Parent) =>
                        Parent.patch({
                            id: parent.id,
                            alternativeEmails: ['attacker@example.com'] as any,
                        }),
                ],
                [
                    'adding a parent with an email',
                    () =>
                        Parent.create({
                            firstName: 'Eve',
                            lastName: 'Doe',
                            email: 'attacker@example.com',
                        }),
                ],
                [
                    'changing the phone of a parent',
                    (parent: Parent) => Parent.patch({ id: parent.id, phone: '+32412345678' }),
                ],
                [
                    'adding a parent with a phone',
                    () =>
                        Parent.create({ firstName: 'Eve', lastName: 'Doe', phone: '+32412345678' }),
                ],
            ])(
                'A non-full admin cannot change parent contact details of a member with a function: %s',
                async (_, change) => {
                    const { member, parent, patchParents } = await setup();

                    const parents = new PatchableArray() as PatchableArrayAutoEncoder<Parent>;
                    const parentChange = change(parent);
                    if (parentChange instanceof Parent) {
                        parents.addPut(parentChange);
                    } else {
                        parents.addPatch(parentChange);
                    }

                    await expect(patchParents(parents)).rejects.toThrow(
                        STExpect.simpleError({ code: 'permission_denied' }),
                    );

                    await member.refresh();
                    expect(member.details.getParentEmails()).toEqual(['linda@example.com']);
                    expect(member.details.getPhoneNumbersForVerification()).toEqual([]);
                },
            );

            test('A non-full admin can change other parent data of a member with a function', async () => {
                const { member, parent, patchParents } = await setup();

                const parents = new PatchableArray() as PatchableArrayAutoEncoder<Parent>;
                parents.addPatch(Parent.patch({ id: parent.id, firstName: 'Lynda' }));

                const response = await patchParents(parents);
                expect(response.status).toBe(200);

                await member.refresh();
                expect(member.details.parents[0].firstName).toBe('Lynda');
            });

            test('A parent email change by a non-full admin does not reach a family member with a function', async () => {
                const organization = await new OrganizationFactory({}).create();
                const group = await new GroupFactory({ organization }).create();

                const admin = await new UserFactory({
                    permissions: Permissions.create({ level: PermissionLevel.Write }),
                    organization,
                }).create();

                const familyUser = await new UserFactory({}).create();
                const parent = Parent.create({
                    firstName: 'Linda',
                    lastName: 'Doe',
                    email: 'linda@example.com',
                });

                const member = await new MemberFactory({
                    user: familyUser,
                    details: MemberDetails.create({
                        firstName: 'John',
                        lastName: 'Doe',
                        parents: [parent],
                    }),
                }).create();
                await new RegistrationFactory({ member, group }).create();

                const memberWithFunction = await new MemberFactory({
                    user: familyUser,
                    details: MemberDetails.create({
                        firstName: 'Jane',
                        lastName: 'Doe',
                        parents: [parent.clone()],
                    }),
                }).create();
                await new RegistrationFactory({ member: memberWithFunction, group }).create();
                await addResponsibility(memberWithFunction, PermissionLevel.Full, organization.id);

                const token = await SessionService.createSession(admin);
                const parents = new PatchableArray() as PatchableArrayAutoEncoder<Parent>;
                parents.addPatch(
                    Parent.patch({
                        id: parent.id,
                        email: 'attacker@example.com',
                        phone: '+32412345678',
                    }),
                );

                const arr: Body = new PatchableArray();
                arr.addPatch(
                    MemberWithRegistrationsBlob.patch({
                        id: member.id,
                        details: MemberDetails.patch({ parents }),
                    }),
                );

                const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
                request.headers.authorization = 'Bearer ' + token.accessToken;
                const response = await testServer.test(endpoint, request);
                expect(response.status).toBe(200);

                await member.refresh();
                expect(member.details.getParentEmails()).toEqual(['attacker@example.com']);

                await memberWithFunction.refresh();
                expect(memberWithFunction.details.getParentEmails()).toEqual(['linda@example.com']);
                expect(memberWithFunction.details.parents[0].phone).toBe(null);
            });

            test('A parent phone change by a non-full admin does not reach a family member with a function', async () => {
                const organization = await new OrganizationFactory({}).create();
                const group = await new GroupFactory({ organization }).create();

                const admin = await new UserFactory({
                    permissions: Permissions.create({ level: PermissionLevel.Write }),
                    organization,
                }).create();

                const familyUser = await new UserFactory({}).create();
                const parent = Parent.create({
                    firstName: 'Linda',
                    lastName: 'Doe',
                    email: 'linda@example.com',
                    phone: '+32470000000',
                });

                const member = await new MemberFactory({
                    user: familyUser,
                    details: MemberDetails.create({
                        firstName: 'John',
                        lastName: 'Doe',
                        parents: [parent],
                    }),
                }).create();
                await new RegistrationFactory({ member, group }).create();

                const memberWithFunction = await new MemberFactory({
                    user: familyUser,
                    details: MemberDetails.create({
                        firstName: 'Jane',
                        lastName: 'Doe',
                        parents: [parent.clone()],
                    }),
                }).create();
                await new RegistrationFactory({ member: memberWithFunction, group }).create();
                await addResponsibility(memberWithFunction, PermissionLevel.Full, organization.id);

                const token = await SessionService.createSession(admin);
                const parents = new PatchableArray() as PatchableArrayAutoEncoder<Parent>;
                parents.addPatch(Parent.patch({ id: parent.id, phone: '+32412345678' }));

                const arr: Body = new PatchableArray();
                arr.addPatch(
                    MemberWithRegistrationsBlob.patch({
                        id: member.id,
                        details: MemberDetails.patch({ parents }),
                    }),
                );

                const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
                request.headers.authorization = 'Bearer ' + token.accessToken;
                const response = await testServer.test(endpoint, request);
                expect(response.status).toBe(200);

                await member.refresh();
                expect(member.details.parents[0].phone).toBe('+32412345678');

                await memberWithFunction.refresh();
                expect(memberWithFunction.details.parents[0].phone).toBe('+32470000000');
                expect(memberWithFunction.details.getPhoneNumbersForVerification()).toEqual([
                    '+32470000000',
                ]);
            });
        });
    });

    describe('Record answers', () => {
        test('An admin can set records of its own organization', async () => {
            const commentsRecord = RecordSettings.create({
                name: TranslatedString.create('Opmerkingen'),
                externalPermissionLevel: PermissionLevel.Read, // this should be ignored since we are an admin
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

            const user = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Full }),
                organization, // since we are in platform mode, this will only set the permissions for this organization
            }).create();

            const member = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
            }).create();

            // Register this member
            await new RegistrationFactory({
                member,
                organization,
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
                id: member.id,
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
            const struct = response.body.members[0];
            expect(struct.details.recordAnswers.get(commentsRecord.id)).toMatchObject({
                value: 'Some comments',
            });
        });

        test('A platform admin without organization scope can only set records of the organization of the member in userMode organization', async () => {
            TestUtils.setEnvironment('userMode', 'organization');

            const createOrganization = async () => {
                const record = RecordSettings.create({
                    name: TranslatedString.create('Opmerkingen'),
                });
                const organization = await new OrganizationFactory({
                    meta: OrganizationMetaData.create({
                        recordsConfiguration: OrganizationRecordsConfiguration.create({
                            recordCategories: [
                                RecordCategory.create({
                                    name: TranslatedString.create('Medische fiche'),
                                    records: [record],
                                }),
                            ],
                        }),
                    }),
                }).create();
                return { organization, record };
            };
            const { organization, record } = await createOrganization();
            const { record: otherRecord } = await createOrganization();
            const member = await new MemberFactory({ organization }).create();

            const user = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);

            const setAnswer = async (settings: RecordSettings) => {
                const recordAnswers = new PatchMap() as PatchAnswers;
                recordAnswers.set(
                    settings.id,
                    RecordTextAnswer.create({ settings, value: 'Some comments' }),
                );
                const arr: Body = new PatchableArray();
                arr.addPatch(
                    MemberWithRegistrationsBlob.patch({
                        id: member.id,
                        details: MemberDetails.patch({ recordAnswers }),
                    }),
                );
                const request = Request.buildJson('PATCH', baseUrl, undefined, arr);
                request.headers.authorization = 'Bearer ' + token.accessToken;
                return await testServer.test(endpoint, request);
            };

            const response = await setAnswer(record);
            expect(response.status).toBe(200);
            expect(response.body.members[0].details.recordAnswers.get(record.id)).toMatchObject({
                value: 'Some comments',
            });

            await expect(setAnswer(otherRecord)).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );
        });

        test('It is not possible to set a different settings id for a given record', async () => {
            const commentsRecord = RecordSettings.create({
                name: TranslatedString.create('Opmerkingen'),
                externalPermissionLevel: PermissionLevel.Read, // this should be ignored since we are an admin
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

            const user = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Full }),
                organization, // since we are in platform mode, this will only set the permissions for this organization
            }).create();

            const member = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
            }).create();

            // Register this member
            await new RegistrationFactory({
                member,
                organization,
            }).create();

            const token = await SessionService.createSession(user);

            const recordAnswers = new PatchMap() as PatchAnswers;

            recordAnswers.set(
                commentsRecord.id,
                RecordTextAnswer.create({
                    settings: RecordSettings.create({
                        id: 'malicious',
                        name: TranslatedString.create('Opmerkingen'),
                    }),
                    value: 'Some comments',
                }),
            );

            const arr: Body = new PatchableArray();
            const patch = MemberWithRegistrationsBlob.patch({
                id: member.id,
                details: MemberDetails.patch({
                    recordAnswers,
                }),
            });
            arr.addPatch(patch);

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.simpleError({
                    code: 'invalid_field',
                    field:
                        'changes.0.patch.details.recordAnswers.' +
                        commentsRecord.id +
                        '.settings.id',
                    message: 'Expected record settings id to match map key',
                }),
            );
        });

        test('Cannot change settings via a patch', async () => {
            // We block this because this coould cause mismatches between the record answer value and record answer settings type

            const commentsRecord = RecordSettings.create({
                name: TranslatedString.create('Opmerkingen'),
                externalPermissionLevel: PermissionLevel.Read, // this should be ignored since we are an admin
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

            const user = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Full }),
                organization, // since we are in platform mode, this will only set the permissions for this organization
            }).create();

            const member = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
            }).create();

            // Register this member
            await new RegistrationFactory({
                member,
                organization,
            }).create();

            const token = await SessionService.createSession(user);

            const recordAnswers = new PatchMap() as PatchAnswers;

            recordAnswers.set(
                commentsRecord.id,
                RecordTextAnswer.patch({
                    value: 'Some comments',
                }),
            );

            const arr: Body = new PatchableArray();
            const patch = MemberWithRegistrationsBlob.patch({
                id: member.id,
                details: MemberDetails.patch({
                    recordAnswers,
                }),
            });
            arr.addPatch(patch);

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.simpleError({
                    code: 'missing_field',
                    field: 'changes.0.patch.details.recordAnswers.changes.' + commentsRecord.id,
                }),
            );
        });

        test('An admin with read only record category permission cannot set the records in that category', async () => {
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

            const group = await new GroupFactory({ organization }).create();

            const user = await new UserFactory({
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    resources: new Map([
                        [
                            PermissionsResourceType.RecordCategories,
                            new Map([
                                [
                                    recordCategory.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Read }),
                                ],
                            ]),
                        ],
                        [
                            PermissionsResourceType.Groups,
                            new Map([
                                [
                                    group.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Full }),
                                ],
                            ]),
                        ],
                    ]),
                }),
                organization, // since we are in platform mode, this will only set the permissions for this organization
            }).create();

            const member = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
            }).create();

            // Register this member
            await new RegistrationFactory({
                member,
                group,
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
                id: member.id,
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

        test('An admin without record category permission cannot set the records in that category', async () => {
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

            const group = await new GroupFactory({ organization }).create();

            const user = await new UserFactory({
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    resources: new Map([
                        [
                            PermissionsResourceType.Groups,
                            new Map([
                                [
                                    group.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Full }),
                                ],
                            ]),
                        ],
                    ]),
                }),
                organization, // since we are in platform mode, this will only set the permissions for this organization
            }).create();

            const member = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
            }).create();

            // Register this member
            await new RegistrationFactory({
                member,
                group,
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
                id: member.id,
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

        test('An admin can set records of the platform', async () => {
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
            const group = await new GroupFactory({ organization }).create();

            const user = await new UserFactory({
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    resources: new Map([
                        [
                            PermissionsResourceType.RecordCategories,
                            new Map([
                                [
                                    recordCategory.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Write }),
                                ],
                            ]),
                        ],
                        [
                            PermissionsResourceType.Groups,
                            new Map([
                                [
                                    group.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Full }),
                                ],
                            ]),
                        ],
                    ]),
                }),
                organization, // since we are in platform mode, this will only set the permissions for this organization
            }).create();

            const member = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
            }).create();

            // Register this member
            await new RegistrationFactory({
                member,
                group,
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
                id: member.id,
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
            const struct = response.body.members[0];
            expect(struct.details.recordAnswers.get(commentsRecord.id)).toMatchObject({
                value: 'Some comments',
            });
        });

        test('[Regression] A platform admin with tag-access to an organization can change platform records', async () => {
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

            const tag = await new OrganizationTagFactory({}).create();
            const organization = await new OrganizationFactory({
                tags: [tag.id],
            }).create();
            const group = await new GroupFactory({ organization }).create();

            const user = await new UserFactory({
                globalPermissions: Permissions.create({
                    level: PermissionLevel.None,
                    resources: new Map([
                        [
                            PermissionsResourceType.OrganizationTags,
                            new Map([
                                [
                                    tag.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Full }),
                                ],
                            ]),
                        ],
                    ]),
                }),
                organization, // since we are in platform mode, this will only set the permissions for this organization
            }).create();

            const member = await new MemberFactory({
                firstName,
                lastName,
                birthDay,
                generateData: false,
            }).create();

            // Register this member
            await new RegistrationFactory({
                member,
                group,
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
                id: member.id,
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
            const struct = response.body.members[0];
            expect(struct.details.recordAnswers.get(commentsRecord.id)).toMatchObject({
                value: 'Some comments',
            });
        });
    });

    describe('Responsibilities', () => {
        test("Can't add the same responsibility more than once in the same request", async () => {
            const organization = await new OrganizationFactory({}).create();
            const responsibility = MemberResponsibility.create({ name: 'Bestuurslid' });
            organization.privateMeta.responsibilities.push(responsibility);
            await organization.save();

            const user = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Full }),
                organization,
            }).create();
            const token = await SessionService.createSession(user);
            const member = await new MemberFactory({}).create();
            await new RegistrationFactory({ member, organization }).create();

            const responsibilities: PatchableArrayAutoEncoder<MemberResponsibilityRecordStruct> =
                new PatchableArray();
            const put = MemberResponsibilityRecordStruct.create({
                memberId: member.id,
                organizationId: organization.id,
                responsibilityId: responsibility.id,
            });
            responsibilities.addPut(put);
            responsibilities.addPut(put.clone());

            const arr: Body = new PatchableArray();
            arr.addPatch(
                MemberWithRegistrationsBlob.patch({
                    id: member.id,
                    responsibilities,
                }),
            );

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);

            expect(response.body.members[0].responsibilities).toHaveLength(1);
            expect(await MemberResponsibilityRecord.where({ memberId: member.id })).toHaveLength(1);
        });

        test("Can't add an already existing responsibility", async () => {
            const organization = await new OrganizationFactory({}).create();
            const responsibility = MemberResponsibility.create({ name: 'Bestuurslid' });
            organization.privateMeta.responsibilities.push(responsibility);
            await organization.save();

            const user = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Full }),
                organization,
            }).create();
            const token = await SessionService.createSession(user);
            const member = await new MemberFactory({}).create();
            await new RegistrationFactory({ member, organization }).create();

            const existingResponsibility = new MemberResponsibilityRecord();
            existingResponsibility.memberId = member.id;
            existingResponsibility.organizationId = organization.id;
            existingResponsibility.responsibilityId = responsibility.id;
            await existingResponsibility.save();

            const responsibilities: PatchableArrayAutoEncoder<MemberResponsibilityRecordStruct> =
                new PatchableArray();
            responsibilities.addPut(
                MemberResponsibilityRecordStruct.create({
                    memberId: member.id,
                    organizationId: organization.id,
                    responsibilityId: responsibility.id,
                }),
            );

            const arr: Body = new PatchableArray();
            arr.addPatch(
                MemberWithRegistrationsBlob.patch({
                    id: member.id,
                    responsibilities,
                }),
            );

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);

            expect(response.body.members[0].responsibilities).toHaveLength(1);
            expect(await MemberResponsibilityRecord.where({ memberId: member.id })).toHaveLength(1);
        });
    });

    describe('Parents', () => {
        test('Setting updatedAt for one parent, changes it for the whole family', async () => {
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

            // Now simulate a change to member1's parents, and check if all parents are updated to the same id and details
            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);

            const arr: Body = new PatchableArray();
            const d = new Date();
            const parentsPatch = new PatchableArray() as PatchableArrayAutoEncoder<Parent>;
            parentsPatch.addPatch(
                Parent.patch({
                    id: parent1.id,
                    updatedAt: d,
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
            expect(response.body.members.length).toBe(1);

            // Load parents again
            await member1.refresh();
            await member2.refresh();
            await member3.refresh();

            // Check all parents equal
            const expectedParent = Parent.create({
                ...parent1,
                updatedAt: d,
            });

            expect(member1.details.parents).toEqual([expectedParent]);
            expect(member2.details.parents).toEqual([expectedParent]);
            expect(member3.details.parents).toEqual([expectedParent]);
        });

        test('Patches without updatedAt are handled correctly and applied to the most recent parent', async () => {
            const user = await new UserFactory({}).create();

            const mostRecentParent = Parent.create({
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
                nationalRegisterNumber: '93042012347',
                updatedAt: new Date(10_000),
                createdAt: new Date(0),
            });

            const outOfDateParent = Parent.create({
                id: mostRecentParent.id,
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
                createdAt: new Date(200),
            });

            const member1 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'John',
                    lastName: 'Doe',
                    parents: [outOfDateParent],
                }),
            }).create();

            const member2 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'Jane',
                    lastName: 'Doe',
                    parents: [outOfDateParent],
                }),
            }).create();

            // Parent3 was reviewed last, so has priority
            const member3 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'Bob',
                    lastName: 'Doe',
                    parents: [mostRecentParent],
                }),
            }).create();

            // Now simulate a change to member1's parents, and check if all parents are updated to the same id and details
            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);

            const arr: Body = new PatchableArray();
            const parentsPatch = new PatchableArray() as PatchableArrayAutoEncoder<Parent>;
            parentsPatch.addPatch(
                Parent.patch({
                    id: outOfDateParent.id,
                    email: 'changed@example.com',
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
            expect(response.body.members.length).toBe(1);

            // Load parents again
            await member1.refresh();
            await member2.refresh();
            await member3.refresh();

            // Check all parents equal
            const expectedParent = Parent.create({
                ...mostRecentParent,
                email: 'changed@example.com',
            });

            expect(member1.details.parents).toEqual([expectedParent]);
            expect(member2.details.parents).toEqual([expectedParent]);
            expect(member3.details.parents).toEqual([expectedParent]);
        });

        test('Patches without updatedAt are handled correctly and applied to the most recent parent when merging', async () => {
            const user = await new UserFactory({}).create();

            const mostRecentParent = Parent.create({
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
                nationalRegisterNumber: '93042012347',
                updatedAt: new Date(10_000),
            });

            const outOfDateParent = Parent.create({
                firstName: 'Linda',
                lastName: 'Doe',
                email: 'linda@example.com',
                alternativeEmails: ['linda+oldest@work.com'],
                phone: '+32412345678',
                address: Address.create({
                    street: 'Main street 1',
                    postalCode: '1000',
                    city: 'Brussels',
                    country: Country.Belgium,
                }),
                nationalRegisterNumber: '93042012345',
                updatedAt: new Date(0),
                createdAt: new Date(0),
            });

            const outOfDateParent2 = Parent.create({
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
                updatedAt: new Date(1000),
            });

            const member1 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'John',
                    lastName: 'Doe',
                    parents: [outOfDateParent],
                }),
            }).create();

            const member2 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'Jane',
                    lastName: 'Doe',
                    parents: [outOfDateParent2],
                }),
            }).create();

            // Parent3 was reviewed last, so has priority
            const member3 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'Bob',
                    lastName: 'Doe',
                    parents: [mostRecentParent],
                }),
            }).create();

            // Now simulate a change to member1's parents, and check if all parents are updated to the same id and details
            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);

            const arr: Body = new PatchableArray();
            const parentsPatch = new PatchableArray() as PatchableArrayAutoEncoder<Parent>;
            parentsPatch.addPatch(
                Parent.patch({
                    id: outOfDateParent.id,
                    email: 'changed@example.com',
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
            expect(response.body.members.length).toBe(1);

            // Load parents again
            await member1.refresh();
            await member2.refresh();
            await member3.refresh();

            // Check all parents equal
            const expectedParent = Parent.create({
                ...mostRecentParent,
                id: outOfDateParent.id, // the oldest parent id is use
                createdAt: outOfDateParent.createdAt,
                email: 'changed@example.com',
                alternativeEmails: ['linda@work.com', 'linda+oldest@work.com'],
            });

            expect(member1.details.parents).toEqual([expectedParent]);
            expect(member2.details.parents).toEqual([expectedParent]);
            expect(member3.details.parents).toEqual([expectedParent]);
        });

        test('Puts without updatedAt are handled correctly and applied to the most recent parent when merging', async () => {
            const user = await new UserFactory({}).create();

            const mostRecentParent = Parent.create({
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
                nationalRegisterNumber: '93042012347',
                updatedAt: new Date(10_000),
            });

            const outOfDateParent = Parent.create({
                firstName: 'Linda',
                lastName: 'Doe',
                email: 'linda@example.com',
                alternativeEmails: ['linda+oldest@work.com'],
                phone: '+32412345678',
                address: Address.create({
                    street: 'Main street 1',
                    postalCode: '1000',
                    city: 'Brussels',
                    country: Country.Belgium,
                }),
                nationalRegisterNumber: '93042012345',
                updatedAt: new Date(1000),
                createdAt: new Date(0),
            });

            const member1 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'John',
                    lastName: 'Doe',
                    parents: [outOfDateParent],
                }),
            }).create();

            const member2 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'Jane',
                    lastName: 'Doe',
                    parents: [],
                }),
            }).create();

            // Parent3 was reviewed last, so has priority
            const member3 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'Bob',
                    lastName: 'Doe',
                    parents: [mostRecentParent],
                }),
            }).create();

            // Now simulate a change to member1's parents, and check if all parents are updated to the same id and details
            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);

            const arr: Body = new PatchableArray();
            const parentsPatch = new PatchableArray() as PatchableArrayAutoEncoder<Parent>;
            const createdParent = Parent.create({
                firstName: 'Linda',
                lastName: 'Doe',
                updatedAt: new Date(0),
                email: 'changed@example.com',
                phone: '+3241111111',
                alternativeEmails: ['another-alternative-email@example.com'],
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
            expect(response.body.members.length).toBe(1);

            // Load parents again
            await member1.refresh();
            await member2.refresh();
            await member3.refresh();

            // Check all parents equal
            const expectedParent = Parent.create({
                ...mostRecentParent,
                id: outOfDateParent.id, // the oldest parent id is use
                createdAt: outOfDateParent.createdAt,
                email: 'changed@example.com',
                phone: '+3241111111',
                alternativeEmails: [
                    'linda@work.com',
                    'linda+oldest@work.com',
                    'another-alternative-email@example.com',
                ],
            });

            expect(member1.details.parents).toEqual([expectedParent]);
            expect(member2.details.parents).toEqual([expectedParent]);
            expect(member3.details.parents).toEqual([expectedParent]);
        });

        test('Duplicate parents are merged in a family', async () => {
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
                createdAt: new Date(0),
            });

            // Create two clones of this parent with a different ID
            const parent2 = Parent.create({
                firstName: 'Linda',
                lastName: 'Doe',
                createdAt: new Date(1000),
            });

            const parent3 = Parent.create({
                firstName: 'Linda',
                lastName: 'Doe',
                email: 'linda@example.com',
                alternativeEmails: ['linda@work2.com'],
                phone: '+32412345679',
                address: Address.create({
                    street: 'Main street 2',
                    postalCode: '1000',
                    city: 'Brussels',
                    country: Country.Belgium,
                }),
                nationalRegisterNumber: '93042012348',
                createdAt: new Date(2000),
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

            // Parent3 was reviewed last, so has priority
            const member3 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'Bob',
                    lastName: 'Doe',
                    parents: [parent3],
                    reviewTimes: ReviewTimes.create({
                        times: [
                            ReviewTime.create({
                                name: 'parents',
                                reviewedAt: new Date(2000),
                            }),
                        ],
                    }),
                }),
            }).create();

            // Now simulate a change to member1's parents, and check if all parents are updated to the same id and details
            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);

            const nonEmtpyArray = new PatchableArray() as PatchableArrayAutoEncoder<Parent>;
            nonEmtpyArray.addPatch(
                Parent.patch({
                    id: parent1.id,
                    // no changes
                }),
            );

            const arr: Body = new PatchableArray();
            const patch = MemberWithRegistrationsBlob.patch({
                id: member1.id,
                details: MemberDetails.patch({
                    parents: nonEmtpyArray,
                }),
            });
            arr.addPatch(patch);

            const request = Request.buildJson('PATCH', baseUrl, undefined, arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);

            // Check returned
            expect(response.status).toBe(200);
            expect(response.body.members.length).toBe(1);

            // Load parents again
            await member1.refresh();
            await member2.refresh();
            await member3.refresh();

            // Check all parents equal
            const expectedParent = Parent.create({
                ...parent3,
                id: parent1.id, // the oldest parent id is use
                createdAt: parent1.createdAt,
                alternativeEmails: ['linda@work2.com', 'linda@work.com'],
            });

            expect(member1.details.parents).toEqual([expectedParent]);
            expect(member2.details.parents).toEqual([expectedParent]);
            expect(member3.details.parents).toEqual([expectedParent]);
        });

        test('Deleting a parent alternative email address is possible in a family if all parents have the same ID', async () => {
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
            });

            // Create two clones of this parent with a different ID
            const parent2 = Parent.create({
                id: parent1.id,
                firstName: 'Linda',
                lastName: 'Doe',
            });

            const parent3 = Parent.create({
                id: parent1.id,
                firstName: 'Linda',
                lastName: 'Doe',
                email: 'linda@example.com',
                alternativeEmails: ['linda@work2.com'],
                phone: '+32412345679',
                address: Address.create({
                    street: 'Main street 2',
                    postalCode: '1000',
                    city: 'Brussels',
                    country: Country.Belgium,
                }),
                nationalRegisterNumber: '93042012348',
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

            // Parent3 was reviewed last, so has priority
            const member3 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'Bob',
                    lastName: 'Doe',
                    parents: [parent3],
                    reviewTimes: ReviewTimes.create({
                        times: [
                            ReviewTime.create({
                                name: 'parents',
                                reviewedAt: new Date(2000),
                            }),
                        ],
                    }),
                }),
            }).create();

            // Now simulate a change to member1's parents, and check if all parents are updated to the same id and details
            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);
            const nonEmtpyArray = new PatchableArray() as PatchableArrayAutoEncoder<Parent>;
            nonEmtpyArray.addPatch(
                Parent.patch({
                    id: parent1.id,
                    // no changes
                }),
            );
            const arr: Body = new PatchableArray();
            const patch = MemberWithRegistrationsBlob.patch({
                id: member1.id,
                details: MemberDetails.patch({
                    parents: nonEmtpyArray,
                }),
            });
            arr.addPatch(patch);

            const request = Request.buildJson('PATCH', baseUrl, undefined, arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);

            // Check returned
            expect(response.status).toBe(200);
            expect(response.body.members.length).toBe(1);

            // Load parents again
            await member1.refresh();
            await member2.refresh();
            await member3.refresh();

            // Check all parents equal
            const expectedParent = parent3.patch({
                createdAt: parent1.createdAt, // parent1 created at can be 1ms smaller, and oldest will be used
            });

            expect(member1.details.parents).toEqual([expectedParent]);
            expect(member2.details.parents).toEqual([expectedParent]);
            expect(member3.details.parents).toEqual([expectedParent]);
        });

        test('Deleting a parent address, NRN, phone or email is possible in a family if all parents have the same ID', async () => {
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
                createdAt: new Date(0),
            });

            // Create two clones of this parent with a different ID
            const parent2 = Parent.create({
                id: parent1.id,
                firstName: 'Linda',
                lastName: 'Doe',
                createdAt: new Date(1000),
            });

            const parent3 = Parent.create({
                id: parent1.id,
                firstName: 'Linda',
                lastName: 'Doe',
                email: 'linda@example.com',
                alternativeEmails: ['linda@work2.com'],
                phone: '+32412345679',
                address: Address.create({
                    street: 'Main street 2',
                    postalCode: '1000',
                    city: 'Brussels',
                    country: Country.Belgium,
                }),
                nationalRegisterNumber: '93042012348',
                createdAt: new Date(3000),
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

            // Parent3 was reviewed last, so has priority
            const member3 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'Bob',
                    lastName: 'Doe',
                    parents: [parent3],
                    reviewTimes: ReviewTimes.create({
                        times: [
                            ReviewTime.create({
                                name: 'parents',
                                reviewedAt: new Date(2000),
                            }),
                        ],
                    }),
                }),
            }).create();

            // Now simulate a change to member1's parents, and check if all parents are updated to the same id and details
            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);
            const nonEmtpyArray = new PatchableArray() as PatchableArrayAutoEncoder<Parent>;
            nonEmtpyArray.addPatch(
                Parent.patch({
                    id: parent1.id,
                    // no changes
                }),
            );
            const arr: Body = new PatchableArray();
            const patch = MemberWithRegistrationsBlob.patch({
                id: member2.id,
                details: MemberDetails.patch({
                    parents: nonEmtpyArray,
                    // Mark these parents as reviewed last, so it overrides all the same parents
                    reviewTimes: ReviewTimes.patch({
                        times: [
                            ReviewTime.create({
                                name: 'parents',
                                reviewedAt: new Date(),
                            }),
                        ],
                    }),
                }),
            });
            arr.addPatch(patch);

            const request = Request.buildJson('PATCH', baseUrl, undefined, arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);

            // Check returned
            expect(response.status).toBe(200);
            expect(response.body.members.length).toBe(1);

            // Load parents again
            await member1.refresh();
            await member2.refresh();
            await member3.refresh();

            // Check all parents equal
            const expectedParent = Parent.create({
                ...parent2,
                createdAt: parent1.createdAt, // the oldest one is used
            });

            expect(member1.details.parents).toEqual([expectedParent]);
            expect(member2.details.parents).toEqual([expectedParent]);
            expect(member3.details.parents).toEqual([expectedParent]);
        });

        test('When adding a new parent that is and old copy, the most recent copy is added instead', async () => {
            const user = await new UserFactory({}).create();

            /**
             * This one is the oldest and has been reviewed the most recent
             */
            const latestParent = Parent.create({
                firstName: 'Linda',
                lastName: 'Doe',
                email: 'linda@example.com',
                alternativeEmails: ['linda@work2.com'],
                phone: '+32412345679',
                address: Address.create({
                    street: 'Main street 2',
                    postalCode: '1000',
                    city: 'Brussels',
                    country: Country.Belgium,
                }),
                nationalRegisterNumber: '93042012348',
                createdAt: new Date(3000),
                updatedAt: new Date(),
            });

            const oldestParent = Parent.create({
                id: latestParent.id,
                firstName: 'Linda',
                lastName: 'Doe',
                email: 'ignored@example.com',
                createdAt: new Date(3000),
                updatedAt: new Date(10_000),
            });

            const member1 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'John',
                    lastName: 'Doe',
                    parents: [latestParent],
                }),
            }).create();

            const member2 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'Jane',
                    lastName: 'Doe',
                    parents: [],
                }),
            }).create();

            // Now simulate a change to member1's contacts, and check if all contacts are updated to the same id and details
            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);
            const nonEmtpyArray = new PatchableArray() as PatchableArrayAutoEncoder<Parent>;
            nonEmtpyArray.addPut(oldestParent);

            const arr: Body = new PatchableArray();
            const patch = MemberWithRegistrationsBlob.patch({
                id: member2.id,
                details: MemberDetails.patch({
                    parents: nonEmtpyArray,
                }),
            });
            arr.addPatch(patch);

            const request = Request.buildJson('PATCH', baseUrl, undefined, arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);

            // Check returned
            expect(response.status).toBe(200);
            expect(response.body.members.length).toBe(1);

            // Load contacts again
            await member1.refresh();
            await member2.refresh();

            // The contact should be equal to contact1, and ignore other changes
            const expectedParent = Parent.create({
                ...latestParent,
            });

            expect(member1.details.parents).toEqual([expectedParent]);
            expect(member2.details.parents).toEqual([expectedParent]);
        });

        test('It is possible to change the name of a parent without setting updatedAt', async () => {
            const user = await new UserFactory({}).create();

            /**
             * This one is the oldest and has been reviewed the most recent
             */
            const latestParent = Parent.create({
                firstName: 'Linda',
                lastName: 'Doe',
                email: 'linda@example.com',
                alternativeEmails: ['linda@work2.com'],
                phone: '+32412345679',
                address: Address.create({
                    street: 'Main street 2',
                    postalCode: '1000',
                    city: 'Brussels',
                    country: Country.Belgium,
                }),
                nationalRegisterNumber: '93042012348',
                createdAt: new Date(3000),
                updatedAt: new Date(),
            });

            const oldestParent = Parent.create({
                id: latestParent.id,
                firstName: 'Linda',
                lastName: 'Doe',
                email: 'ignored@example.com',
                createdAt: new Date(3000),
                updatedAt: new Date(10_000),
            });

            const member1 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'John',
                    lastName: 'Doe',
                    parents: [latestParent],
                }),
            }).create();

            const member2 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'Jane',
                    lastName: 'Doe',
                    parents: [oldestParent],
                }),
            }).create();

            // Now simulate a change to member1's contacts, and check if all contacts are updated to the same id and details
            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);
            const nonEmtpyArray = new PatchableArray() as PatchableArrayAutoEncoder<Parent>;
            nonEmtpyArray.addPatch(
                Parent.patch({
                    id: latestParent.id,
                    firstName: 'Linda2',
                    lastName: 'Doe2',
                    // Note that 'by accident' the frontend did not pass the updatedAt value correctly - this should still work as expected
                }),
            );

            const arr: Body = new PatchableArray();
            const patch = MemberWithRegistrationsBlob.patch({
                id: member2.id,
                details: MemberDetails.patch({
                    parents: nonEmtpyArray,
                }),
            });
            arr.addPatch(patch);

            const request = Request.buildJson('PATCH', baseUrl, undefined, arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);

            // Check returned
            expect(response.status).toBe(200);
            expect(response.body.members.length).toBe(1);

            // Load contacts again
            await member1.refresh();
            await member2.refresh();

            // The contact should be equal to contact1, and ignore other changes
            const expectedParent = Parent.create({
                ...latestParent,
                firstName: 'Linda2',
                lastName: 'Doe2',
            });

            expect(member1.details.parents).toEqual([expectedParent]);
            expect(member2.details.parents).toEqual([expectedParent]);
        });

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

            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);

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
            expect(response.body.members.length).toBe(1);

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

        test("Updating the parent type for one member doesn't change it for the whole family", async () => {
            const user = await new UserFactory({}).create();

            const parent1 = Parent.create({
                firstName: 'Linda',
                lastName: 'Doe',
                email: 'linda@example.com',
                type: ParentType.Mother,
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

            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);

            const arr: Body = new PatchableArray();
            const d = new Date();
            const parentsPatch = new PatchableArray() as PatchableArrayAutoEncoder<Parent>;
            parentsPatch.addPatch(
                Parent.patch({
                    id: parent1.id,
                    updatedAt: d,
                    type: ParentType.Stepmother,
                    phone: '+32412345678',
                }),
            );

            arr.addPatch(
                MemberWithRegistrationsBlob.patch({
                    id: member1.id,
                    details: MemberDetails.patch({
                        parents: parentsPatch,
                    }),
                }),
            );

            const request = Request.buildJson('PATCH', baseUrl, undefined, arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);

            await member1.refresh();
            await member2.refresh();

            expect(member1.details.parents).toHaveLength(1);
            expect(member2.details.parents).toHaveLength(1);
            expect(member1.details.parents[0].type).toBe(ParentType.Stepmother);
            expect(member2.details.parents[0].type).toBe(ParentType.Mother);

            // Other changes are still shared with the family
            expect(member1.details.parents[0].phone).toBe('+32412345678');
            expect(member2.details.parents[0].phone).toBe('+32412345678');
        });

        // Choosing a debtor unmarks the other parents of that member with an explicit false
        test('Marking one parent as debtor and the other as not, leaves the tax dependency of a sibling untouched', async () => {
            const user = await new UserFactory({}).create();

            const mother = Parent.create({
                firstName: 'Linda',
                lastName: 'Doe',
                email: 'linda@example.com',
                nationalRegisterNumber: '93042012345',
                updatedAt: new Date(0),
            });
            const father = Parent.create({
                firstName: 'Jef',
                lastName: 'Doe',
                email: 'jef@example.com',
                nationalRegisterNumber: '93042017297',
                updatedAt: new Date(0),
            });

            const motherOfAnna = mother.clone();
            motherOfAnna.isMemberTaxDependent = true;

            const anna = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'Anna',
                    lastName: 'Doe',
                    parents: [motherOfAnna, father.clone()],
                }),
            }).create();

            const bram = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'Bram',
                    lastName: 'Doe',
                    parents: [mother.clone(), father.clone()],
                }),
            }).create();

            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);

            const parentsPatch = new PatchableArray() as PatchableArrayAutoEncoder<Parent>;
            parentsPatch.addPatch(Parent.patch({ id: mother.id, isMemberTaxDependent: false }));
            parentsPatch.addPatch(Parent.patch({ id: father.id, isMemberTaxDependent: true }));

            const arr: Body = new PatchableArray();
            arr.addPatch(
                MemberWithRegistrationsBlob.patch({
                    id: bram.id,
                    details: MemberDetails.patch({
                        parents: parentsPatch,
                    }),
                }),
            );

            const request = Request.buildJson('PATCH', baseUrl, undefined, arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);

            await anna.refresh();
            await bram.refresh();

            const taxDependency = (details: MemberDetails) =>
                details.parents.map((p) => [p.firstName, p.isMemberTaxDependent]);
            expect(taxDependency(bram.details)).toEqual([
                ['Linda', false],
                ['Jef', true],
            ]);
            expect(taxDependency(anna.details)).toEqual([
                ['Linda', true],
                ['Jef', null],
            ]);
        });

        // The dashboard flow: the debtor of the first child is chosen and saved, then the one of the sibling
        test('Choosing a debtor for each child in turn keeps both choices', async () => {
            const user = await new UserFactory({}).create();

            const mother = Parent.create({
                firstName: 'Linda',
                lastName: 'Doe',
                email: 'linda@example.com',
            });
            const father = Parent.create({
                firstName: 'Jef',
                lastName: 'Doe',
                email: 'jef@example.com',
            });

            const anna = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'Anna',
                    lastName: 'Doe',
                    parents: [mother.clone(), father.clone()],
                }),
            }).create();

            const bram = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'Bram',
                    lastName: 'Doe',
                    parents: [mother.clone(), father.clone()],
                }),
            }).create();

            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);

            const choose = async (
                member: Member,
                debtor: Parent,
                other: Parent,
                nationalRegisterNumber: string,
            ) => {
                const parentsPatch = new PatchableArray() as PatchableArrayAutoEncoder<Parent>;
                parentsPatch.addPatch(Parent.patch({ id: other.id, isMemberTaxDependent: false }));
                parentsPatch.addPatch(
                    Parent.patch({
                        id: debtor.id,
                        isMemberTaxDependent: true,
                        nationalRegisterNumber,
                    }),
                );

                const arr: Body = new PatchableArray();
                arr.addPatch(
                    MemberWithRegistrationsBlob.patch({
                        id: member.id,
                        details: MemberDetails.patch({
                            parents: parentsPatch,
                        }),
                    }),
                );

                const request = Request.buildJson('PATCH', baseUrl, undefined, arr);
                request.headers.authorization = 'Bearer ' + token.accessToken;
                const response = await testServer.test(endpoint, request);
                expect(response.status).toBe(200);
            };

            await choose(anna, mother, father, '93042012345');
            await choose(bram, father, mother, '93042017297');

            await anna.refresh();
            await bram.refresh();

            const taxDependency = (details: MemberDetails) =>
                details.parents.map((p) => [
                    p.firstName,
                    p.isMemberTaxDependent,
                    p.nationalRegisterNumber,
                ]);
            expect(taxDependency(anna.details)).toEqual([
                ['Linda', true, '93042012345'],
                ['Jef', false, '93042017297'],
            ]);
            expect(taxDependency(bram.details)).toEqual([
                ['Linda', false, '93042012345'],
                ['Jef', true, '93042017297'],
            ]);
        });

        test("Updating isMemberTaxDependent for another parent doesn't change it for the whole family", async () => {
            const user = await new UserFactory({}).create();
            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);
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
            expect(response.body.members.length).toBe(1);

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
            expect(response.body.members.length).toBe(1);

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
                const admin = await new UserFactory({
                    globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
                }).create();
                const token = await SessionService.createSession(admin);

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
                expect(response.body.members.length).toBe(1);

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

                const admin = await new UserFactory({
                    globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
                }).create();
                const token = await SessionService.createSession(admin);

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
                expect(response.body.members.length).toBe(1);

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
                const admin = await new UserFactory({
                    globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
                }).create();
                const token = await SessionService.createSession(admin);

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

        test('A member that already has too many isMemberTaxDependent parents can still be changed', async () => {
            const user = await new UserFactory({}).create();
            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);

            // Data that predates the limit
            const parents = ['Linda', 'John', 'Ann'].map((firstName) =>
                Parent.create({
                    firstName,
                    lastName: 'Doe',
                    email: firstName.toLowerCase() + '@example.com',
                    isMemberTaxDependent: true,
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

            const arr: Body = new PatchableArray();
            arr.addPatch(
                MemberWithRegistrationsBlob.patch({
                    id: member.id,
                    details: MemberDetails.patch({ phone: '+32412345678' }),
                }),
            );

            const request = Request.buildJson('PATCH', baseUrl, undefined, arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);
            expect(response.status).toBe(200);

            await member.refresh();
            expect(member.details.phone).toBe('+32412345678');
            expect(
                member.details.parents.filter((p) => p.isMemberTaxDependent === true),
            ).toHaveLength(3);
        });

        test('A member that already has too many isMemberTaxDependent parents cannot get another one', async () => {
            const user = await new UserFactory({}).create();
            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);

            const parents = ['Linda', 'John', 'Ann', 'Bob'].map((firstName) =>
                Parent.create({
                    firstName,
                    lastName: 'Doe',
                    email: firstName.toLowerCase() + '@example.com',
                    isMemberTaxDependent: firstName !== 'Bob',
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
            parentsPatch.addPatch(
                Parent.patch({
                    id: parents[3].id,
                    isMemberTaxDependent: true,
                }),
            );

            const arr: Body = new PatchableArray();
            arr.addPatch(
                MemberWithRegistrationsBlob.patch({
                    id: member.id,
                    details: MemberDetails.patch({ parents: parentsPatch }),
                }),
            );

            const request = Request.buildJson('PATCH', baseUrl, undefined, arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.simpleError({
                    code: 'invalid_field',
                    field: 'parents',
                }),
            );

            await member.refresh();
            expect(
                member.details.parents.filter((p) => p.isMemberTaxDependent === true),
            ).toHaveLength(3);
        });
    });

    describe('Emergency contacts', () => {
        test('Duplicate emergency contacts are merged in a family', async () => {
            const user = await new UserFactory({}).create();

            const contact1 = EmergencyContact.create({
                name: 'Linda Doe',
                title: 'Grandmother',
                phone: '+32412345678',
                createdAt: new Date(0),
            });

            // Create two clones of this contact with a different ID
            const contact2 = EmergencyContact.create({
                name: 'Linda Doe',
                createdAt: new Date(2000),
            });

            const contact3 = EmergencyContact.create({
                name: 'Linda Doe',
                title: 'Oma',
                phone: '+32412345679',
                createdAt: new Date(4000),
            });

            const member1 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'John',
                    lastName: 'Doe',
                    emergencyContacts: [contact1],
                    reviewTimes: ReviewTimes.create({
                        times: [
                            ReviewTime.create({
                                name: 'emergencyContacts',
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
                    emergencyContacts: [contact2],
                    reviewTimes: ReviewTimes.create({
                        times: [
                            ReviewTime.create({
                                name: 'emergencyContacts',
                                reviewedAt: new Date(1000),
                            }),
                        ],
                    }),
                }),
            }).create();

            // Parent3 was reviewed last, so has priority
            const member3 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'Bob',
                    lastName: 'Doe',
                    emergencyContacts: [contact3],
                    reviewTimes: ReviewTimes.create({
                        times: [
                            ReviewTime.create({
                                name: 'emergencyContacts',
                                reviewedAt: new Date(2000),
                            }),
                        ],
                    }),
                }),
            }).create();

            // Now simulate a change to member1's contacts, and check if all contacts are updated to the same id and details
            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);
            const nonEmtpyArray =
                new PatchableArray() as PatchableArrayAutoEncoder<EmergencyContact>;
            nonEmtpyArray.addPatch(
                EmergencyContact.patch({
                    id: contact1.id,
                    // no changes
                }),
            );
            const arr: Body = new PatchableArray();
            const patch = MemberWithRegistrationsBlob.patch({
                id: member1.id,
                details: MemberDetails.patch({
                    emergencyContacts: nonEmtpyArray,
                }),
            });
            arr.addPatch(patch);

            const request = Request.buildJson('PATCH', baseUrl, undefined, arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);

            // Check returned
            expect(response.status).toBe(200);
            expect(response.body.members.length).toBe(1);

            // Load contacts again
            await member1.refresh();
            await member2.refresh();
            await member3.refresh();

            // Check all contacts equal
            const expectedParent = EmergencyContact.create({
                ...contact3,
                id: contact1.id, // the oldest contact id is used
                createdAt: contact1.createdAt,
            });

            expect(member1.details.emergencyContacts).toEqual([expectedParent]);
            expect(member2.details.emergencyContacts).toEqual([expectedParent]);
            expect(member3.details.emergencyContacts).toEqual([expectedParent]);
        });

        test('Deleting a contact title and phone is possible in a family if all contacts have the same ID', async () => {
            const user = await new UserFactory({}).create();

            const contact1 = EmergencyContact.create({
                name: 'Linda Doe',
                title: 'Grandmother',
                phone: '+32412345678',
            });

            // Create two clones of this contact with a different ID
            const contact2 = EmergencyContact.create({
                id: contact1.id,
                name: 'Linda Doe',
            });

            const contact3 = EmergencyContact.create({
                id: contact1.id,
                name: 'Linda Doe',
                title: 'Oma',
                phone: '+32412345679',
            });

            const member1 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'John',
                    lastName: 'Doe',
                    emergencyContacts: [contact1],
                    reviewTimes: ReviewTimes.create({
                        times: [
                            ReviewTime.create({
                                name: 'emergencyContacts',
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
                    emergencyContacts: [contact2],
                    reviewTimes: ReviewTimes.create({
                        times: [
                            ReviewTime.create({
                                name: 'emergencyContacts',
                                reviewedAt: new Date(1000),
                            }),
                        ],
                    }),
                }),
            }).create();

            // Parent3 was reviewed last, so has priority
            const member3 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'Bob',
                    lastName: 'Doe',
                    emergencyContacts: [contact3],
                    reviewTimes: ReviewTimes.create({
                        times: [
                            ReviewTime.create({
                                name: 'emergencyContacts',
                                reviewedAt: new Date(2000),
                            }),
                        ],
                    }),
                }),
            }).create();

            // Now simulate a change to member1's contacts, and check if all contacts are updated to the same id and details
            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);
            const nonEmtpyArray =
                new PatchableArray() as PatchableArrayAutoEncoder<EmergencyContact>;
            nonEmtpyArray.addPatch(
                EmergencyContact.patch({
                    id: contact1.id,
                    // no changes
                }),
            );
            const arr: Body = new PatchableArray();
            const patch = MemberWithRegistrationsBlob.patch({
                id: member2.id,
                details: MemberDetails.patch({
                    emergencyContacts: nonEmtpyArray,
                    // Mark these contacts as reviewed last, so it overrides all the same contacts
                    reviewTimes: ReviewTimes.patch({
                        times: [
                            ReviewTime.create({
                                name: 'emergencyContacts',
                                reviewedAt: new Date(),
                            }),
                        ],
                    }),
                }),
            });
            arr.addPatch(patch);

            const request = Request.buildJson('PATCH', baseUrl, undefined, arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);

            // Check returned
            expect(response.status).toBe(200);
            expect(response.body.members.length).toBe(1);

            // Load contacts again
            await member1.refresh();
            await member2.refresh();
            await member3.refresh();

            // Check all contacts equal
            const expectedParent = contact2.patch({ createdAt: contact1.createdAt }); // the oldest one is used

            expect(member1.details.emergencyContacts).toEqual([expectedParent]);
            expect(member2.details.emergencyContacts).toEqual([expectedParent]);
            expect(member3.details.emergencyContacts).toEqual([expectedParent]);
        });

        test('When adding a new emergency contact it is automatically merged with existing contacts', async () => {
            const user = await new UserFactory({}).create();

            const contact1 = EmergencyContact.create({
                name: 'Linda Doe',
                title: 'Grandmother',
                phone: '+32412345678',
                createdAt: new Date(0),
            });

            const member1 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'John',
                    lastName: 'Doe',
                    emergencyContacts: [contact1],
                }),
            }).create();

            const member2 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'Jane',
                    lastName: 'Doe',
                    emergencyContacts: [],
                }),
            }).create();

            // Now simulate a change to member1's contacts, and check if all contacts are updated to the same id and details
            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);
            const nonEmtpyArray =
                new PatchableArray() as PatchableArrayAutoEncoder<EmergencyContact>;
            nonEmtpyArray.addPut(
                EmergencyContact.create({
                    name: 'Linda Doe',
                    title: 'Oma',
                }),
            );

            const arr: Body = new PatchableArray();
            const patch = MemberWithRegistrationsBlob.patch({
                id: member2.id,
                details: MemberDetails.patch({
                    emergencyContacts: nonEmtpyArray,
                }),
            });
            arr.addPatch(patch);

            const request = Request.buildJson('PATCH', baseUrl, undefined, arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);

            // Check returned
            expect(response.status).toBe(200);
            expect(response.body.members.length).toBe(1);

            // Load contacts again
            await member1.refresh();
            await member2.refresh();

            // Check all contacts equal
            const expectedParent = EmergencyContact.create({
                ...contact1,
                title: 'Oma',
            });

            expect(member1.details.emergencyContacts).toEqual([expectedParent]);
            expect(member2.details.emergencyContacts).toEqual([expectedParent]);
        });

        test('When adding a new emergency contact that is an old copy, the most recent copy is added instead', async () => {
            const user = await new UserFactory({}).create();

            /**
             * This one is the oldest and has been reviewed the most recent
             */
            const contact1 = EmergencyContact.create({
                name: 'Linda Doe',
                title: 'Grandmother',
                phone: '+32412345678',
                createdAt: new Date(0),
                updatedAt: new Date(),
            });

            // The frontend for some reason got and old version of this contact
            const oldVersionContact = EmergencyContact.create({
                id: contact1.id,
                name: 'Linda Doe',
                title: 'Oma',
                phone: '+32412345676',
                createdAt: new Date(0),
                updatedAt: new Date(10_000), // This one is older
            });

            const member1 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'John',
                    lastName: 'Doe',
                    emergencyContacts: [contact1],
                }),
            }).create();

            const member2 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'Jane',
                    lastName: 'Doe',
                    emergencyContacts: [],
                }),
            }).create();

            // Now simulate a change to member1's contacts, and check if all contacts are updated to the same id and details
            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);
            const nonEmtpyArray =
                new PatchableArray() as PatchableArrayAutoEncoder<EmergencyContact>;
            nonEmtpyArray.addPut(oldVersionContact);

            const arr: Body = new PatchableArray();
            const patch = MemberWithRegistrationsBlob.patch({
                id: member2.id,
                details: MemberDetails.patch({
                    emergencyContacts: nonEmtpyArray,
                }),
            });
            arr.addPatch(patch);

            const request = Request.buildJson('PATCH', baseUrl, undefined, arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);

            // Check returned
            expect(response.status).toBe(200);
            expect(response.body.members.length).toBe(1);

            // Load contacts again
            await member1.refresh();
            await member2.refresh();

            // The contact should be equal to contact1, and ignore other changes
            const expectedParent = EmergencyContact.create({
                ...contact1,
            });

            expect(member1.details.emergencyContacts).toEqual([expectedParent]);
            expect(member2.details.emergencyContacts).toEqual([expectedParent]);
        });

        test('It is possible to change the name of an emergency contact without setting updatedAt', async () => {
            const user = await new UserFactory({}).create();

            /**
             * This one is the oldest and has been reviewed the most recent
             */
            const contact1 = EmergencyContact.create({
                name: 'Linda Doe',
                title: 'Grandmother',
                phone: '+32412345678',
                createdAt: new Date(0),
                updatedAt: new Date(),
            });

            const member1 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'John',
                    lastName: 'Doe',
                    emergencyContacts: [contact1],
                }),
            }).create();

            const member2 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'Jane',
                    lastName: 'Doe',
                    emergencyContacts: [contact1],
                }),
            }).create();

            // Now simulate a change to member1's contacts, and check if all contacts are updated to the same id and details
            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);
            const nonEmtpyArray =
                new PatchableArray() as PatchableArrayAutoEncoder<EmergencyContact>;
            nonEmtpyArray.addPatch(
                EmergencyContact.patch({
                    id: contact1.id,
                    name: 'Linda2 Doe2',
                    // Note that 'by accident' the frontend did not pass the updatedAt value correctly - this should still work as expected
                }),
            );

            const arr: Body = new PatchableArray();
            const patch = MemberWithRegistrationsBlob.patch({
                id: member2.id,
                details: MemberDetails.patch({
                    emergencyContacts: nonEmtpyArray,
                }),
            });
            arr.addPatch(patch);

            const request = Request.buildJson('PATCH', baseUrl, undefined, arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);

            // Check returned
            expect(response.status).toBe(200);
            expect(response.body.members.length).toBe(1);

            // Load contacts again
            await member1.refresh();
            await member2.refresh();

            // The contact should be equal to contact1, and ignore other changes
            const expectedContact = EmergencyContact.create({
                ...contact1,
                name: 'Linda2 Doe2',
            });

            expect(member1.details.emergencyContacts).toEqual([expectedContact]);
            expect(member2.details.emergencyContacts).toEqual([expectedContact]);
        });

        test('It is possible to change the name of an emergency contact with setting updatedAt', async () => {
            const user = await new UserFactory({}).create();

            /**
             * This one is the oldest and has been reviewed the most recent
             */
            const contact1 = EmergencyContact.create({
                name: 'Linda Doe',
                title: 'Grandmother',
                phone: '+32412345678',
                createdAt: new Date(0),
                updatedAt: new Date(Date.now() - 5_000),
            });

            const member1 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'John',
                    lastName: 'Doe',
                    emergencyContacts: [contact1],
                }),
            }).create();

            const member2 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'Jane',
                    lastName: 'Doe',
                    emergencyContacts: [contact1],
                }),
            }).create();

            // Now simulate a change to member1's contacts, and check if all contacts are updated to the same id and details
            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);
            const nonEmtpyArray =
                new PatchableArray() as PatchableArrayAutoEncoder<EmergencyContact>;
            const d = new Date();
            nonEmtpyArray.addPatch(
                EmergencyContact.patch({
                    id: contact1.id,
                    name: 'Linda2 Doe2',
                    title: 'Changed',
                    updatedAt: d,
                }),
            );

            const arr: Body = new PatchableArray();
            const patch = MemberWithRegistrationsBlob.patch({
                id: member2.id,
                details: MemberDetails.patch({
                    emergencyContacts: nonEmtpyArray,
                }),
            });
            arr.addPatch(patch);

            const request = Request.buildJson('PATCH', baseUrl, undefined, arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);

            // Check returned
            expect(response.status).toBe(200);
            expect(response.body.members.length).toBe(1);

            // Load contacts again
            await member1.refresh();
            await member2.refresh();

            // The contact should be equal to contact1, and ignore other changes
            const expectedContact = EmergencyContact.create({
                ...contact1,
                name: 'Linda2 Doe2',
                title: 'Changed',
                updatedAt: d,
            });

            expect(member1.details.emergencyContacts).toEqual([expectedContact]);
            expect(member2.details.emergencyContacts).toEqual([expectedContact]);
        });

        test('Adding a completely new emergency contact works correctly', async () => {
            const user = await new UserFactory({}).create();

            const existing = EmergencyContact.create({
                name: 'Existing friend',
                title: 'Friend',
                phone: '+32412345111',
            });
            const member1 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'John',
                    lastName: 'Doe',
                    emergencyContacts: [existing],
                }),
            }).create();

            const newContact = EmergencyContact.create({
                name: 'New Contact',
                title: 'Friend',
                phone: '+32412345670',
            });

            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);
            const nonEmtpyArray =
                new PatchableArray() as PatchableArrayAutoEncoder<EmergencyContact>;
            nonEmtpyArray.addPut(newContact);

            const arr: Body = new PatchableArray();
            const patch = MemberWithRegistrationsBlob.patch({
                id: member1.id,
                details: MemberDetails.patch({
                    emergencyContacts: nonEmtpyArray,
                }),
            });
            arr.addPatch(patch);

            const request = Request.buildJson('PATCH', baseUrl, undefined, arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);

            // Check returned
            expect(response.status).toBe(200);
            expect(response.body.members.length).toBe(1);

            // Load contacts again
            await member1.refresh();

            // Check the new contact is added
            expect(member1.details.emergencyContacts).toEqual([existing, newContact]);
        });

        test("Updating an existing emergency contact's details works correctly", async () => {
            const user = await new UserFactory({}).create();

            const contact1 = EmergencyContact.create({
                name: 'Linda Doe',
                title: 'Grandmother',
                phone: '+32412345678',
                createdAt: new Date(0),
            });

            const member1 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'John',
                    lastName: 'Doe',
                    emergencyContacts: [contact1],
                }),
            }).create();

            const updatedContact = EmergencyContact.patch({
                id: contact1.id,
                phone: '+32412345679',
            });

            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);
            const nonEmtpyArray =
                new PatchableArray() as PatchableArrayAutoEncoder<EmergencyContact>;
            nonEmtpyArray.addPatch(updatedContact);

            const arr: Body = new PatchableArray();
            const patch = MemberWithRegistrationsBlob.patch({
                id: member1.id,
                details: MemberDetails.patch({
                    emergencyContacts: nonEmtpyArray,
                }),
            });
            arr.addPatch(patch);

            const request = Request.buildJson('PATCH', baseUrl, undefined, arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);

            // Check returned
            expect(response.status).toBe(200);
            expect(response.body.members.length).toBe(1);

            // Load contacts again
            await member1.refresh();

            // Check the contact is updated
            const expectedContact = EmergencyContact.create({
                ...contact1,
                phone: '+32412345679',
            });

            expect(member1.details.emergencyContacts).toEqual([expectedContact]);
        });

        test('Removing an emergency contact works correctly', async () => {
            const user = await new UserFactory({}).create();

            const contact1 = EmergencyContact.create({
                name: 'Linda Doe',
                title: 'Grandmother',
                phone: '+32412345678',
                createdAt: new Date(0),
            });

            const member1 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'John',
                    lastName: 'Doe',
                    emergencyContacts: [contact1],
                }),
            }).create();

            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);
            const nonEmtpyArray =
                new PatchableArray() as PatchableArrayAutoEncoder<EmergencyContact>;
            nonEmtpyArray.addDelete(contact1.id);

            const arr: Body = new PatchableArray();
            const patch = MemberWithRegistrationsBlob.patch({
                id: member1.id,
                details: MemberDetails.patch({
                    emergencyContacts: nonEmtpyArray,
                }),
            });
            arr.addPatch(patch);

            const request = Request.buildJson('PATCH', baseUrl, undefined, arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);

            // Check returned
            expect(response.status).toBe(200);
            expect(response.body.members.length).toBe(1);

            // Load contacts again
            await member1.refresh();

            // Check the contact is removed
            expect(member1.details.emergencyContacts).toEqual([]);
        });

        test('Handling multiple members with different emergency contacts works correctly', async () => {
            const user = await new UserFactory({}).create();

            const contact1 = EmergencyContact.create({
                name: 'Linda Doe',
                title: 'Grandmother',
                phone: '+32412345678',
                createdAt: new Date(0),
            });

            const contact2 = EmergencyContact.create({
                name: 'John Doe',
                title: 'Uncle',
                phone: '+32412345679',
                createdAt: new Date(1000),
            });

            const member1 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'John',
                    lastName: 'Doe',
                    emergencyContacts: [contact1],
                }),
            }).create();

            const member2 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'Jane',
                    lastName: 'Doe',
                    emergencyContacts: [contact2],
                }),
            }).create();

            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);
            const nonEmtpyArray1 =
                new PatchableArray() as PatchableArrayAutoEncoder<EmergencyContact>;
            nonEmtpyArray1.addPatch(
                EmergencyContact.patch({
                    id: contact1.id,
                    phone: '+32412345680',
                }),
            );

            const nonEmtpyArray2 =
                new PatchableArray() as PatchableArrayAutoEncoder<EmergencyContact>;
            nonEmtpyArray2.addPatch(
                EmergencyContact.patch({
                    id: contact2.id,
                    phone: '+32412345681',
                }),
            );

            const arr: Body = new PatchableArray();
            const patch1 = MemberWithRegistrationsBlob.patch({
                id: member1.id,
                details: MemberDetails.patch({
                    emergencyContacts: nonEmtpyArray1,
                }),
            });
            const patch2 = MemberWithRegistrationsBlob.patch({
                id: member2.id,
                details: MemberDetails.patch({
                    emergencyContacts: nonEmtpyArray2,
                }),
            });
            arr.addPatch(patch1);
            arr.addPatch(patch2);

            const request = Request.buildJson('PATCH', baseUrl, undefined, arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);

            // Check returned
            expect(response.status).toBe(200);
            expect(response.body.members.length).toBe(2);

            // Load contacts again
            await member1.refresh();
            await member2.refresh();

            // Check the contacts are updated independently
            const expectedContact1 = EmergencyContact.create({
                ...contact1,
                phone: '+32412345680',
            });

            const expectedContact2 = EmergencyContact.create({
                ...contact2,
                phone: '+32412345681',
            });

            expect(member1.details.emergencyContacts).toEqual([expectedContact1]);
            expect(member2.details.emergencyContacts).toEqual([expectedContact2]);
        });

        test('Handling emergency contacts with different IDs but same details works correctly', async () => {
            const user = await new UserFactory({}).create();

            const contact1 = EmergencyContact.create({
                name: 'Linda Doe',
                title: 'Grandmother',
                phone: '+32412345678',
                createdAt: new Date(0),
            });

            const contact2 = EmergencyContact.create({
                name: 'Linda Doe',
                title: 'Grandmother',
                phone: '+32412345678',
                createdAt: new Date(1000),
            });

            const member1 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'John',
                    lastName: 'Doe',
                    emergencyContacts: [contact1],
                }),
            }).create();

            const member2 = await new MemberFactory({
                user,
                details: MemberDetails.create({
                    firstName: 'Jane',
                    lastName: 'Doe',
                    emergencyContacts: [contact2],
                }),
            }).create();

            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);
            const nonEmtpyArray =
                new PatchableArray() as PatchableArrayAutoEncoder<EmergencyContact>;
            nonEmtpyArray.addPatch(
                EmergencyContact.patch({
                    id: contact1.id,
                    phone: '+32412345679',
                }),
            );

            const arr: Body = new PatchableArray();
            const patch = MemberWithRegistrationsBlob.patch({
                id: member1.id,
                details: MemberDetails.patch({
                    emergencyContacts: nonEmtpyArray,
                }),
            });
            arr.addPatch(patch);

            const request = Request.buildJson('PATCH', baseUrl, undefined, arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const response = await testServer.test(endpoint, request);

            // Check returned
            expect(response.status).toBe(200);
            expect(response.body.members.length).toBe(1);

            // Load contacts again
            await member1.refresh();
            await member2.refresh();

            // Check the contacts are updated correctly
            const expectedContact = EmergencyContact.create({
                ...contact1,
                phone: '+32412345679',
            });

            expect(member1.details.emergencyContacts).toEqual([expectedContact]);
            expect(member2.details.emergencyContacts).toEqual([expectedContact]);
        });
    });

    describe('Member', () => {
        describe('Uitpas number', () => {
            describe('PUT', () => {
                // todo: test to check social tariff is updated correctly

                test('Should not set socialTariff from request', async () => {
                    initUitpasApi();

                    const organization = await new OrganizationFactory({}).create();

                    const user = await new UserFactory({
                        permissions: Permissions.create({ level: PermissionLevel.Full }),
                        organization, // since we are in platform mode, this will only set the permissions for this organization
                    }).create();

                    const token = await SessionService.createSession(user);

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
                                    status: UitpasSocialTariffStatus.Active,
                                    endDate: new Date(2050, 0, 1),
                                    updatedAt: new Date(2040, 0, 1),
                                }),
                            }),
                        }),
                    });

                    arr.addPut(member);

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

                    const user = await new UserFactory({
                        permissions: Permissions.create({ level: PermissionLevel.Full }),
                        organization, // since we are in platform mode, this will only set the permissions for this organization
                    }).create();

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
                    ).toEqual('0900011354819');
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

                    const user = await new UserFactory({
                        permissions: Permissions.create({ level: PermissionLevel.Full }),
                        organization, // since we are in platform mode, this will only set the permissions for this organization
                    }).create();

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

                    const request = Request.buildJson(
                        'PATCH',
                        baseUrl,
                        organization.getApiHost(),
                        arr,
                    );
                    request.headers.authorization = 'Bearer ' + token.accessToken;

                    await expect(testServer.test(endpoint, request)).rejects.toThrow(
                        STExpect.errorWithCode('invalid_uitpas_number'),
                    );
                });

                describe('unknown uitpas number', () => {
                    test('Should throw if number changed', async () => {
                        initUitpasApi();

                        const organization = await new OrganizationFactory({}).create();

                        const user = await new UserFactory({
                            permissions: Permissions.create({ level: PermissionLevel.Full }),
                            organization, // since we are in platform mode, this will only set the permissions for this organization
                        }).create();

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
                            STExpect.errorWithCode(
                                'https://api.publiq.be/probs/uitpas/pass-not-found',
                            ),
                        );
                    });

                    test('Should throw and set status to unknown if number did not change', async () => {
                        initUitpasApi();

                        const organization = await new OrganizationFactory({}).create();

                        const user = await new UserFactory({
                            permissions: Permissions.create({ level: PermissionLevel.Full }),
                            organization, // since we are in platform mode, this will only set the permissions for this organization
                        }).create();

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
                            STExpect.errorWithCode(
                                'https://api.publiq.be/probs/uitpas/pass-not-found',
                            ),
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

                        const user = await new UserFactory({
                            permissions: Permissions.create({ level: PermissionLevel.Full }),
                            organization, // since we are in platform mode, this will only set the permissions for this organization
                        }).create();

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
                            result.body.members[0].details.uitpasNumberDetails?.socialTariff
                                ?.status,
                        ).toEqual(UitpasSocialTariffStatus.None);
                        expect(
                            result.body.members[0].details.uitpasNumberDetails?.socialTariff?.updatedAt.getTime(),
                        ).toEqual(new Date(2000, 0, 1).getTime());
                        expect(
                            result.body.members[0].details.uitpasNumberDetails?.socialTariff
                                ?.endDate,
                        ).toBeNull();
                    });

                    test('New uitpas number', async () => {
                        initUitpasApi();

                        const organization = await new OrganizationFactory({}).create();

                        const user = await new UserFactory({
                            permissions: Permissions.create({ level: PermissionLevel.Full }),
                            organization, // since we are in platform mode, this will only set the permissions for this organization
                        }).create();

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
                            result.body.members[0].details.uitpasNumberDetails?.socialTariff
                                ?.status,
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

                        const user = await new UserFactory({
                            permissions: Permissions.create({ level: PermissionLevel.Full }),
                            organization, // since we are in platform mode, this will only set the permissions for this organization
                        }).create();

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
                            result.body.members[0].details.uitpasNumberDetails?.socialTariff
                                ?.status,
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

                    const user = await new UserFactory({
                        permissions: Permissions.create({ level: PermissionLevel.Full }),
                        organization, // since we are in platform mode, this will only set the permissions for this organization
                    }).create();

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
                    ).toEqual('0900011354819');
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

                    const user = await new UserFactory({
                        permissions: Permissions.create({ level: PermissionLevel.Full }),
                        organization, // since we are in platform mode, this will only set the permissions for this organization
                    }).create();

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
                    expect(result.body.members[0].details.uitpasNumberDetails).toBeNull();
                });

                test('Should update social tariff if uitpas review changed', async () => {
                    initUitpasApi();
                    const organization = await new OrganizationFactory({}).create();

                    const user = await new UserFactory({
                        permissions: Permissions.create({ level: PermissionLevel.Full }),
                        organization, // since we are in platform mode, this will only set the permissions for this organization
                    }).create();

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

                    const user = await new UserFactory({
                        permissions: Permissions.create({ level: PermissionLevel.Full }),
                        organization, // since we are in platform mode, this will only set the permissions for this organization
                    }).create();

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
                    ).toEqual(UitpasSocialTariffStatus.Active);
                });
            });
        });
    });

    describe('Overlapping and incompatible platform memberships', () => {
        // Two non-overlapping halves of the same period (werkjaar).
        const firstHalf = {
            startDate: new Date(2024, 0, 1, 0, 0, 0, 0),
            endDate: new Date(2024, 5, 30, 23, 59, 59, 0),
        };
        const secondHalf = {
            startDate: new Date(2024, 6, 1, 0, 0, 0, 0),
            endDate: new Date(2024, 11, 31, 23, 59, 59, 0),
        };

        async function setup({
            incompatibleWithB = false,
            existingRange,
            putRange,
            existingLocked = false,
            existingGenerated = false,
        }: {
            incompatibleWithB?: boolean;
            existingRange?: { startDate: Date; endDate: Date };
            putRange?: { startDate: Date; endDate: Date };
            existingLocked?: boolean;
            existingGenerated?: boolean;
        }) {
            const period = await new RegistrationPeriodFactory({
                startDate: new Date(2024, 0, 1, 0, 0, 0, 0),
                endDate: new Date(2024, 11, 31, 23, 59, 59, 0),
            }).create();

            const organization = await new OrganizationFactory({ period }).create();

            const typeB = PlatformMembershipType.create({
                name: 'Type B',
                periods: new Map([
                    [
                        period.id,
                        PlatformMembershipTypeConfig.create({
                            startDate: period.startDate,
                            endDate: period.endDate,
                        }),
                    ],
                ]),
            });

            const typeA = PlatformMembershipType.create({
                name: 'Type A',
                incompatibleMembershipTypeIds: incompatibleWithB ? [typeB.id] : [],
                periods: new Map([
                    [
                        period.id,
                        PlatformMembershipTypeConfig.create({
                            startDate: period.startDate,
                            endDate: period.endDate,
                        }),
                    ],
                ]),
            });

            const platform = await Platform.getForEditing();
            platform.periodId = period.id;
            platform.config.membershipTypes = [typeA, typeB];
            await platform.save();

            const user = await new UserFactory({
                permissions: Permissions.create({ level: PermissionLevel.Full }),
                organization,
            }).create();
            const token = await SessionService.createSession(user);

            const member = await new MemberFactory({ organization }).create();
            const group = await new GroupFactory({ organization, period }).create();
            await new RegistrationFactory({ member, group }).create();

            // The member already has a membership of type B in this period
            const existing = new MemberPlatformMembership();
            existing.memberId = member.id;
            existing.membershipTypeId = typeB.id;
            existing.organizationId = organization.id;
            existing.periodId = period.id;
            existing.startDate = existingRange?.startDate ?? period.startDate;
            existing.endDate = existingRange?.endDate ?? period.endDate;
            existing.locked = existingLocked;
            existing.generated = existingGenerated;
            await existing.save();

            const arr: Body = new PatchableArray();
            const memberPatch = MemberWithRegistrationsBlob.patch({ id: member.id });
            memberPatch.platformMemberships.addPut(
                MemberPlatformMembershipStruct.create({
                    memberId: member.id,
                    membershipTypeId: typeA.id,
                    organizationId: organization.id,
                    periodId: period.id,
                    startDate: putRange?.startDate ?? period.startDate,
                    endDate: putRange?.endDate ?? period.endDate,
                }),
            );
            arr.addPatch(memberPatch);

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;

            return { period, organization, typeA, typeB, member, request };
        }

        async function getTypeAMemberships(memberId: string, membershipTypeId: string) {
            return await MemberPlatformMembership.select()
                .where('memberId', memberId)
                .where('membershipTypeId', membershipTypeId)
                .where('deletedAt', null)
                .fetch();
        }

        describe('Overlapping memberships of a different type are never allowed', () => {
            test('Blocks an overlapping membership of an incompatible type', async () => {
                const { typeA, member, request } = await setup({ incompatibleWithB: true });

                await expect(testServer.test(endpoint, request)).rejects.toThrow(
                    expect.objectContaining({
                        code: 'invalid_field',
                        field: 'membershipTypeId',
                        message: 'Overlapping membership type',
                    }),
                );

                // The overlapping membership was not created
                expect((await getTypeAMemberships(member.id, typeA.id)).length).toBe(0);
            });

            test('Blocks an overlapping membership even when the type is not marked incompatible', async () => {
                const { typeA, member, request } = await setup({ incompatibleWithB: false });

                await expect(testServer.test(endpoint, request)).rejects.toThrow(
                    expect.objectContaining({
                        code: 'invalid_field',
                        field: 'membershipTypeId',
                        message: 'Overlapping membership type',
                    }),
                );

                // The overlapping membership was not created
                expect((await getTypeAMemberships(member.id, typeA.id)).length).toBe(0);
            });
        });

        describe('Non-overlapping memberships in the same period', () => {
            test('Blocks an incompatible type even when the dates do not overlap', async () => {
                const { typeA, member, request } = await setup({
                    incompatibleWithB: true,
                    existingRange: firstHalf,
                    putRange: secondHalf,
                });

                await expect(testServer.test(endpoint, request)).rejects.toThrow(
                    expect.objectContaining({
                        code: 'invalid_field',
                        field: 'membershipTypeId',
                        message: 'Incompatible membership type',
                    }),
                );

                // The incompatible membership was not created
                expect((await getTypeAMemberships(member.id, typeA.id)).length).toBe(0);
            });

            test('Allows a compatible type when the dates do not overlap', async () => {
                const { typeA, member, request } = await setup({
                    incompatibleWithB: false,
                    existingRange: firstHalf,
                    putRange: secondHalf,
                });

                const result = await testServer.test(endpoint, request);
                expect(result.status).toBe(200);

                expect((await getTypeAMemberships(member.id, typeA.id)).length).toBe(1);
            });

            test('Reports a locked incompatible membership with a specific message', async () => {
                const { typeA, member, request } = await setup({
                    incompatibleWithB: true,
                    existingRange: firstHalf,
                    putRange: secondHalf,
                    existingLocked: true,
                });

                await expect(testServer.test(endpoint, request)).rejects.toThrow(
                    expect.objectContaining({
                        code: 'invalid_field',
                        field: 'membershipTypeId',
                        message: 'Incompatible locked membership type',
                    }),
                );

                expect((await getTypeAMemberships(member.id, typeA.id)).length).toBe(0);
            });

            test('Reports a generated incompatible membership with a specific message', async () => {
                const { typeA, member, request } = await setup({
                    incompatibleWithB: true,
                    existingRange: firstHalf,
                    putRange: secondHalf,
                    existingGenerated: true,
                });

                await expect(testServer.test(endpoint, request)).rejects.toThrow(
                    expect.objectContaining({
                        code: 'invalid_field',
                        field: 'membershipTypeId',
                        message: 'Incompatible generated membership type',
                    }),
                );

                expect((await getTypeAMemberships(member.id, typeA.id)).length).toBe(0);
            });
        });
    });

    describe('Delete', () => {
        async function initOrganization() {
            TestUtils.setEnvironment('userMode', 'organization');
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                permissions: Permissions.create({
                    level: PermissionLevel.Full,
                }),
                organization,
            }).create();
            const token = await SessionService.createSession(user);
            return { organization, token };
        }

        async function deleteMembers(members: Member[], organization: Organization, token: Token) {
            const arr: Body = new PatchableArray();
            for (const member of members) {
                arr.addDelete(member.id);
            }

            const request = Request.buildJson('PATCH', baseUrl, organization.getApiHost(), arr);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            return await testServer.test(endpoint, request);
        }

        test('[REGRESSION] Deleting a member frees the stock reservations of its registrations', async () => {
            const { organization, token } = await initOrganization();

            const group = await new GroupFactory({ organization }).create();
            const member = await new MemberFactory({ organization }).create();
            const registration = await new RegistrationFactory({ member, group }).create();
            await RegistrationService.scheduleStockUpdateAsync(registration.id);
            await GroupService.updateOccupancy(group.id);

            const groupBefore = await Group.getByID(group.id);
            expect(groupBefore?.stockReservations.length).toBe(1);
            expect(groupBefore?.settings.registeredMembers).toBe(1);

            await deleteMembers([member], organization, token);

            expect(await Member.getByID(member.id)).toBeUndefined();
            const groupAfter = await Group.getByID(group.id);
            expect(groupAfter?.stockReservations).toEqual([]);
            expect(groupAfter?.settings.registeredMembers).toBe(0);
        });

        test('Deleting a member only frees the stock of its own registrations', async () => {
            const { organization, token } = await initOrganization();

            const group = await new GroupFactory({ organization }).create();
            const otherGroup = await new GroupFactory({ organization }).create();
            const member = await new MemberFactory({ organization }).create();
            const otherMember = await new MemberFactory({ organization }).create();

            const registrations = [
                await new RegistrationFactory({ member, group }).create(),
                await new RegistrationFactory({ member, group: otherGroup }).create(),
                await new RegistrationFactory({ member: otherMember, group }).create(),
            ];
            for (const registration of registrations) {
                await RegistrationService.scheduleStockUpdateAsync(registration.id);
            }

            await deleteMembers([member], organization, token);

            expect(await Registration.getByID(registrations[0].id)).toBeUndefined();
            expect(await Registration.getByID(registrations[1].id)).toBeUndefined();

            expect(await Registration.getByID(registrations[2].id)).toBeDefined();

            const groupAfter = await Group.getByID(group.id);
            expect(groupAfter?.stockReservations).toHaveLength(1);
            expect(groupAfter?.stockReservations).toMatchObject([
                { objectType: 'GroupPrice', amount: 1 },
            ]);

            const otherGroupAfter = await Group.getByID(otherGroup.id);
            expect(otherGroupAfter?.stockReservations).toEqual([]);
        });

        test('Deleting a member frees the stock of a registration that is only reserved', async () => {
            const { organization, token } = await initOrganization();

            const group = await new GroupFactory({ organization }).create();
            const member = await new MemberFactory({ organization }).create();

            // Not registered yet, but keeps a place reserved (e.g. during an online payment)
            const registration = await new RegistrationFactory({ member, group }).create();
            registration.registeredAt = null;
            registration.reservedUntil = new Date(Date.now() + 60 * 60 * 1000);
            await registration.save();
            await RegistrationService.scheduleStockUpdateAsync(registration.id);

            const groupBefore = await Group.getByID(group.id);
            expect(groupBefore?.stockReservations.length).toBe(1);

            await deleteMembers([member], organization, token);

            const groupAfter = await Group.getByID(group.id);
            expect(groupAfter?.stockReservations).toEqual([]);
        });

        test('Deleting a member still frees the stock when a stock update is scheduled at the same time', async () => {
            const { organization, token } = await initOrganization();

            const group = await new GroupFactory({ organization }).create();
            const member = await new MemberFactory({ organization }).create();
            const registration = await new RegistrationFactory({ member, group }).create();
            await RegistrationService.scheduleStockUpdateAsync(registration.id);

            // Keep the stock queue of the registration busy, so the delete has to wait
            const queue = { queue: 'registration-stock-update', id: registration.id } as const;
            let release!: () => void;
            const busy = QueueHandler.schedule({
                ...queue,
                handler: () => new Promise<void>((resolve) => (release = resolve)),
            });

            const response = deleteMembers([member], organization, token);
            // Avoid an unhandled rejection if we fail before awaiting the response
            response.catch(() => {});

            let stockUpdate: Promise<void> | undefined;
            try {
                await vi.waitFor(() => expect(QueueHandler.getSize(queue)).toBe(2), {
                    timeout: 10_000,
                });

                // This cancels everything that is waiting in the queue
                stockUpdate = RegistrationService.scheduleStockUpdateAsync(registration.id);
            } finally {
                release();
            }

            await busy;
            await stockUpdate;
            await response;

            expect(await Member.getByID(member.id)).toBeUndefined();
            const groupAfter = await Group.getByID(group.id);
            expect(groupAfter?.stockReservations).toEqual([]);
        });

        test('Deleting a member does not fail when freeing the stock fails', async () => {
            const { organization, token } = await initOrganization();

            const group = await new GroupFactory({ organization }).create();
            const member = await new MemberFactory({ organization }).create();
            const registration = await new RegistrationFactory({ member, group }).create();
            await RegistrationService.scheduleStockUpdateAsync(registration.id);

            const freeStock = vi
                .spyOn(Group, 'freeStockReservations')
                .mockRejectedValueOnce(new Error('Failed to free stock'));

            try {
                await deleteMembers([member], organization, token);
                expect(freeStock).toHaveBeenCalledOnce();
                expect(emit).toHaveBeenCalledWith(
                    expect.objectContaining({
                        body: 'Failed to free the stock of deleted registration',
                    }),
                );
            } finally {
                freeStock.mockRestore();
            }

            expect(await Member.getByID(member.id)).toBeUndefined();
            expect(await Registration.getByID(registration.id)).toBeUndefined();
        });

        test('Does not delete any member when one of them cannot be deleted', async () => {
            const { organization, token } = await initOrganization();

            const group = await new GroupFactory({ organization }).create();
            const member = await new MemberFactory({ organization }).create();
            const registration = await new RegistrationFactory({ member, group }).create();
            await RegistrationService.scheduleStockUpdateAsync(registration.id);

            const otherOrganization = await new OrganizationFactory({}).create();
            const otherMember = await new MemberFactory({
                organization: otherOrganization,
            }).create();

            await expect(
                deleteMembers([member, otherMember], organization, token),
            ).rejects.toThrow();

            expect(await Member.getByID(member.id)).toBeDefined();
            expect(await Member.getByID(otherMember.id)).toBeDefined();
            expect(await Registration.getByID(registration.id)).toBeDefined();

            const groupAfter = await Group.getByID(group.id);
            expect(groupAfter?.stockReservations).toHaveLength(1);
        });
    });
});
