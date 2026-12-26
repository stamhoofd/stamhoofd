import type { AutoEncoderPatchType, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import type { Organization, User } from '@stamhoofd/models';
import {
    AuditLog,
    EmailTemplateFactory,
    GroupFactory,
    Member,
    MemberFactory,
    MemberResponsibilityRecordFactory,
    OrganizationFactory,
    RegistrationFactory,
    UserFactory,
} from '@stamhoofd/models';
import { Request } from '@stamhoofd/node-endpoints';
import {
    AuditLogPatchItemType,
    AuditLogType,
    EmailTemplateType,
    LimitedFilteredRequest,
    MemberDetails,
    MemberResponsibility,
    MemberWithRegistrationsBlob,
    Parent,
    PermissionRoleForResponsibility,
    Permissions,
    SecurityCodeSendMethod,
    SendMemberSecurityCodeRequest,
} from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { testServer } from '../../tests/helpers/TestServer.js';
import { GetAuditLogsEndpoint } from '../endpoints/global/audit-logs/GetAuditLogsEndpoint.js';
import { GetMembersEndpoint } from '../endpoints/global/members/GetMembersEndpoint.js';
import { PatchOrganizationMembersEndpoint } from '../endpoints/global/members/PatchOrganizationMembersEndpoint.js';
import { SendMemberSecurityCodeEndpoint } from '../endpoints/global/members/SendMemberSecurityCodeEndpoint.js';
import { PatchUserMembersEndpoint } from '../endpoints/global/registration/PatchUserMembersEndpoint.js';
import { mergeTwoMembers } from '../helpers/MemberMerger.js';
import { AuditLogService } from '../services/AuditLogService.js';
import { SessionService } from '../services/SessionService.js';
import './init.js';

describe('MemberLogger', () => {
    beforeAll(() => {
        AuditLogService.listen();
    });

    test('does not write an audit log when only lastExternalSync changes', async () => {
        const member = await AuditLogService.disable(
            async () => await new MemberFactory({}).create(),
        );

        member.details.lastExternalSync = new Date();
        await member.save();

        const logs = await AuditLog.select().where('objectId', member.id).fetch();

        expect(logs).toHaveLength(0);
    });

    test('Logs the old and new value of ordinary changes', async () => {
        const member = await AuditLogService.disable(
            async () => await new MemberFactory({ firstName: 'John' }).create(),
        );

        member.details.firstName = 'Jane';
        await member.save();

        const logs = await AuditLog.select().where('objectId', member.id).fetch();
        expect(logs).toHaveLength(1);
        expect(logs[0].type).toBe(AuditLogType.MemberEdited);

        const item = logs[0].patchList.find((i) => i.key.toKey() === 'details.firstName');
        expect(item?.type).toBe(AuditLogPatchItemType.Changed);
        expect(item?.oldValue?.value).toBe('John');
        expect(item?.value?.value).toBe('Jane');
    });

    test('Does not log the identity hash when the name changes', async () => {
        const member = await AuditLogService.disable(
            async () => await new MemberFactory({ firstName: 'John' }).create(),
        );
        const oldHash = member.identityHash;

        member.details.firstName = 'Jane';
        await member.save();
        expect(member.identityHash).toBeTruthy();
        expect(member.identityHash).not.toBe(oldHash);

        const logs = await AuditLog.select().where('objectId', member.id).fetch();
        const keys = logs.flatMap((l) => l.patchList.map((i) => i.key.toKey()));
        expect(keys).toEqual(['details.firstName']);
    });

    test('Does not log the national register numbers of a member and its parents', async () => {
        const member = await AuditLogService.disable(
            async () =>
                await new MemberFactory({
                    details: MemberDetails.create({
                        firstName: 'John',
                        nationalRegisterNumber: '93.04.05-001.01',
                        parents: [Parent.create({ firstName: 'Jane' })],
                    }),
                }).create(),
        );

        member.details.nationalRegisterNumber = '93.04.05-002.02';
        member.details.parents[0].nationalRegisterNumber = '70.01.01-003.03';
        await member.save();

        const logs = await AuditLog.select().where('objectId', member.id).fetch();
        expect(logs).toHaveLength(1);
        expect(logs[0].patchList).toHaveLength(2);

        const [own, parent] = logs[0].patchList;
        expect(own.key.toKey()).toBe('details.nationalRegisterNumber');
        expect(own.type).toBe(AuditLogPatchItemType.Changed);
        expect(parent.key.toKey()).toMatch(/^details\.parents\.Jane .*\.nationalRegisterNumber$/);
        expect(parent.type).toBe(AuditLogPatchItemType.Added);
        for (const item of logs[0].patchList) {
            expect(item.oldValue).toBeUndefined();
            expect(item.value).toBeUndefined();
        }
    });

    describe('Security code', () => {
        beforeEach(() => {
            TestUtils.setEnvironment('userMode', 'platform');
        });

        async function createMember(
            organization: Organization,
            options: { securityCode?: string; user?: User } = {},
        ) {
            // Without a log for the creation, because quick changes afterwards are merged into it
            return await AuditLogService.disable(async () => {
                const member = await new MemberFactory({
                    user: options.user,
                    details: MemberDetails.create({
                        firstName: 'John',
                        lastName: 'Doe',
                        birthDay: new Date(Date.UTC(1993, 3, 5)),
                        email: 'john@example.com',
                        securityCode: options.securityCode ?? null,
                    }),
                }).create();
                const group = await new GroupFactory({ organization }).create();
                await new RegistrationFactory({ member, group }).create();
                return member;
            });
        }

        async function createFullAdmin(organization: Organization) {
            return await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
        }

        async function patchMembers(
            endpoint: PatchOrganizationMembersEndpoint | PatchUserMembersEndpoint,
            organization: Organization,
            user: User,
            body: PatchableArrayAutoEncoder<MemberWithRegistrationsBlob>,
        ) {
            const token = await SessionService.createSession(user);
            const path =
                endpoint instanceof PatchUserMembersEndpoint ? '/members' : '/organization/members';
            const request = Request.buildJson('PATCH', path, organization.getApiHost(), body);
            request.headers.authorization = 'Bearer ' + token.accessToken;
            return await testServer.test(endpoint, request);
        }

        function memberPatch(
            member: Member,
            details: AutoEncoderPatchType<MemberDetails>,
        ): PatchableArrayAutoEncoder<MemberWithRegistrationsBlob> {
            const body: PatchableArrayAutoEncoder<MemberWithRegistrationsBlob> =
                new PatchableArray();
            body.addPatch(MemberWithRegistrationsBlob.patch({ id: member.id, details }));
            return body;
        }

        async function getSecurityCode(memberId: string) {
            const code = (await Member.getByID(memberId))!.details.securityCode;
            expect(code).toHaveLength(16);
            return code!;
        }

        /**
         * The change itself is still logged, but no log of the member contains one of the codes.
         */
        async function expectLoggedWithoutCodes(memberId: string, codes: string[]) {
            const logs = await AuditLog.select().where('objectId', memberId).fetch();
            const stored = JSON.stringify(
                logs.map((l) => [l.description, [...l.replacements], [...l.meta], l.patchList]),
            );
            for (const code of codes) {
                expect(stored).not.toContain(code);
            }

            const items = logs
                .flatMap((l) => l.patchList)
                .filter((i) => i.key.toKey() === 'details.securityCode');

            expect(items.length).toBeGreaterThan(0);
            for (const item of items) {
                expect(item.oldValue).toBeUndefined();
                expect(item.value).toBeUndefined();
            }
            return items.map((i) => i.type);
        }

        test('An organization admin cannot read a hidden code in the audit logs', async () => {
            const organization = await new OrganizationFactory({}).create();
            const otherOrganization = await new OrganizationFactory({}).create();
            const admin = await createFullAdmin(organization);

            // The code is hidden for the admin, because the member has a responsibility elsewhere
            const member = await createMember(organization);
            await new MemberResponsibilityRecordFactory({
                member,
                responsibility: MemberResponsibility.create({
                    permissions: PermissionRoleForResponsibility.create({
                        level: PermissionLevel.Full,
                    }),
                    organizationBased: true,
                }),
                organizationId: otherOrganization.id,
            }).create();

            await patchMembers(
                new PatchOrganizationMembersEndpoint(),
                organization,
                admin,
                memberPatch(member, MemberDetails.patch({ firstName: 'Changed' })),
            );
            const code = await getSecurityCode(member.id);
            await expectLoggedWithoutCodes(member.id, [code]);

            const token = await SessionService.createSession(admin);
            const headers = { authorization: 'Bearer ' + token.accessToken };
            const members = await testServer.test(
                new GetMembersEndpoint(),
                Request.get({
                    path: '/members',
                    host: organization.getApiHost(),
                    query: new LimitedFilteredRequest({ filter: { id: member.id }, limit: 10 }),
                    headers,
                }),
            );
            expect(members.body.results.members[0].details.securityCode).toBeNull();

            const response = await testServer.test(
                new GetAuditLogsEndpoint(),
                Request.get({
                    path: '/audit-logs',
                    host: organization.getApiHost(),
                    query: new LimitedFilteredRequest({
                        filter: { objectId: member.id },
                        limit: 100,
                    }),
                    headers,
                }),
            );
            const keys = response.body.results.flatMap((l) =>
                l.patchList.map((i) => i.key.toKey()),
            );
            expect(keys).toContain('details.securityCode');
            expect(keys).toContain('details.firstName');
            expect(JSON.stringify(response.body.results)).not.toContain(code);
        });

        test('Is not logged when a user creates a member', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({}).create();

            const body: PatchableArrayAutoEncoder<MemberWithRegistrationsBlob> =
                new PatchableArray();
            body.addPut(
                MemberWithRegistrationsBlob.create({
                    details: MemberDetails.create({
                        firstName: 'New',
                        lastName: 'Member',
                        birthDay: new Date(Date.UTC(1994, 3, 5)),
                    }),
                }),
            );
            const response = await patchMembers(
                new PatchUserMembersEndpoint(),
                organization,
                user,
                body,
            );

            const memberId = response.body.members[0].id;
            await expectLoggedWithoutCodes(memberId, [await getSecurityCode(memberId)]);
        });

        test('Is not logged when it is generated after a change by a user', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({}).create();
            const member = await createMember(organization, { user });

            await patchMembers(
                new PatchUserMembersEndpoint(),
                organization,
                user,
                memberPatch(member, MemberDetails.patch({ phone: '+32 470 12 34 56' })),
            );

            await expectLoggedWithoutCodes(member.id, [await getSecurityCode(member.id)]);
        });

        test('Does not log the old or new code when an admin resets it', async () => {
            const organization = await new OrganizationFactory({}).create();
            const admin = await createFullAdmin(organization);
            const oldCode = 'ABCD1234WXYZ5678';
            const member = await createMember(organization, { securityCode: oldCode });

            await patchMembers(
                new PatchOrganizationMembersEndpoint(),
                organization,
                admin,
                memberPatch(member, MemberDetails.patch({ securityCode: null })),
            );

            const newCode = await getSecurityCode(member.id);
            expect(newCode).not.toBe(oldCode);
            // The log still tells that the old code was removed and a new one was added
            const types = await expectLoggedWithoutCodes(member.id, [oldCode, newCode]);
            expect(types).toHaveLength(2);
            expect(types).toContain(AuditLogPatchItemType.Removed);
            expect(types).toContain(AuditLogPatchItemType.Added);
        });

        test('Is not logged when it is generated to send it to the member', async () => {
            TestUtils.setEnvironment('userMode', 'organization');
            const organization = await new OrganizationFactory({}).create();
            await new EmailTemplateFactory({
                type: EmailTemplateType.MemberSecurityCode,
            }).create();
            const user = await new UserFactory({ organization }).create();
            const member = await new MemberFactory({
                organization,
                details: MemberDetails.create({
                    firstName: 'John',
                    lastName: 'Doe',
                    birthDay: new Date(Date.UTC(1993, 3, 5)),
                    email: 'john@example.com',
                }),
            }).create();

            const token = await SessionService.createSession(user);
            const request = Request.buildJson(
                'POST',
                '/members/security-code',
                organization.getApiHost(),
                SendMemberSecurityCodeRequest.create({
                    memberId: member.id,
                    firstName: member.details.firstName,
                    lastName: member.details.lastName,
                    birthDay: member.details.birthDay,
                    method: SecurityCodeSendMethod.Email,
                }),
            );
            request.headers.authorization = 'Bearer ' + token.accessToken;
            await testServer.test(new SendMemberSecurityCodeEndpoint(), request);

            await expectLoggedWithoutCodes(member.id, [await getSecurityCode(member.id)]);
        });

        test('Is not logged when duplicate members are merged', async () => {
            const organization = await new OrganizationFactory({}).create();
            const base = await createMember(organization);
            const otherCode = 'EFGH1234WXYZ5678';
            const other = await createMember(organization, { securityCode: otherCode });

            await mergeTwoMembers(base, other);

            await expectLoggedWithoutCodes(base.id, [await getSecurityCode(base.id), otherCode]);
        });
    });
});
