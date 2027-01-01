import type { AutoEncoderPatchType, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import type { Group, Organization, Token } from '@stamhoofd/models';
import {
    GroupFactory,
    Member,
    MemberFactory,
    MemberTemporaryAccess,
    OrganizationFactory,
    RegistrationFactory,
    UserFactory,
} from '@stamhoofd/models';
import { Request } from '@stamhoofd/node-endpoints';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import {
    BooleanStatus,
    LimitedFilteredRequest,
    MemberDetails,
    MemberWithRegistrationsBlob,
    OrganizationMetaData,
    OrganizationRecordsConfiguration,
    Parent,
    Permissions,
    RecordCategory,
    RecordSettings,
    RecordTextAnswer,
    RecordType,
    ResourcePermissions,
    Version,
} from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../services/SessionService.js';
import { GetMembersEndpoint } from './GetMembersEndpoint.js';
import { PatchOrganizationMembersEndpoint } from './PatchOrganizationMembersEndpoint.js';

const NRN = '93042000120';

/**
 * An admin temporarily gets full access to a member they created. That should not give access to data of existing
 * members.
 */
describe('Endpoint.PatchOrganizationMembers.temporaryAccess', () => {
    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    const createOrganization = async () => {
        const record = RecordSettings.create({ type: RecordType.Text });
        const organization = await new OrganizationFactory({
            meta: OrganizationMetaData.create({
                recordsConfiguration: OrganizationRecordsConfiguration.create({
                    recordCategories: [RecordCategory.create({ records: [record] })],
                }),
            }),
        }).create();
        const group = await new GroupFactory({ organization }).create();
        return { organization, group, record };
    };

    /** Can write the members of a group, without access to records, financial data or national register numbers */
    const createLimitedAdmin = async (organization: Organization, group: Group, email?: string) => {
        const user = await new UserFactory({
            organization,
            email,
            permissions: Permissions.create({
                level: PermissionLevel.None,
                resources: new Map([
                    [
                        PermissionsResourceType.Groups,
                        new Map([
                            [
                                group.id,
                                ResourcePermissions.create({ level: PermissionLevel.Write }),
                            ],
                        ]),
                    ],
                ]),
            }),
        }).create();
        return { user, token: await SessionService.createSession(user) };
    };

    /** A member of A and/or B with sensitive data */
    const init = async (details: Partial<MemberDetails> = {}) => {
        const a = await createOrganization();
        const b = await createOrganization();
        const member = await new MemberFactory({
            firstName: 'Existing',
            lastName: 'Member ' + a.group.id,
            birthDay: { year: 1993, month: 4, day: 20 },
            generateData: false,
            details: MemberDetails.create({
                ...details,
                nationalRegisterNumber: NRN,
                requiresFinancialSupport: BooleanStatus.create({ value: true }),
            }),
        }).create();
        for (const record of [a.record, b.record]) {
            member.details.recordAnswers.set(
                record.id,
                RecordTextAnswer.create({ settings: record, value: 'Secret' }),
            );
        }
        await member.save();
        return { a, b, member };
    };

    const send = async (
        organization: Organization,
        token: Token,
        body: PatchableArrayAutoEncoder<MemberWithRegistrationsBlob>,
    ) => {
        const request = Request.buildJson(
            'PATCH',
            `/v${Version}/organization/members`,
            organization.getApiHost(),
            body,
        );
        request.headers.authorization = 'Bearer ' + token.accessToken;
        const response = await testServer.test(new PatchOrganizationMembersEndpoint(), request);
        return response.body.members[0];
    };

    const putMember = async (
        organization: Organization,
        token: Token,
        details: Partial<MemberDetails>,
    ) => {
        const body: PatchableArrayAutoEncoder<MemberWithRegistrationsBlob> = new PatchableArray();
        body.addPut(MemberWithRegistrationsBlob.create({ details: MemberDetails.create(details) }));
        return await send(organization, token, body);
    };

    const patchMember = async (
        organization: Organization,
        token: Token,
        id: string,
        details: AutoEncoderPatchType<MemberDetails>,
    ) => {
        const body: PatchableArrayAutoEncoder<MemberWithRegistrationsBlob> = new PatchableArray();
        body.addPatch(MemberWithRegistrationsBlob.patch({ id, details }));
        return await send(organization, token, body);
    };

    const getDetails = async (
        organization: Organization | null,
        token: Token,
        group: Group,
        memberId: string,
    ) => {
        const filter: StamhoofdFilter = {
            id: memberId,
            registrations: { $elemMatch: { groupId: group.id } },
        };
        const response = await testServer.test(
            new GetMembersEndpoint(),
            Request.get({
                path: '/members',
                host: organization?.getApiHost() ?? '',
                query: new LimitedFilteredRequest({ filter, limit: 10 }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            }),
        );
        expect(response.body.results.members).toHaveLength(1);
        return response.body.results.members[0].details;
    };

    const getSensitiveData = async (...args: Parameters<typeof getDetails>) => {
        const details = await getDetails(...args);
        return {
            answers: [...details.recordAnswers.keys()],
            nationalRegisterNumber: details.nationalRegisterNumber,
            requiresFinancialSupport: details.requiresFinancialSupport?.value ?? null,
        };
    };

    const nothing = {
        answers: [],
        nationalRegisterNumber: null,
        requiresFinancialSupport: null,
    };

    const getName = (member: Member) => ({
        firstName: member.details.firstName,
        lastName: member.details.lastName,
        birthDay: member.details.birthDay,
    });

    test('Creating a member that already exists does not give access to more data of that member', async () => {
        const { a, b, member } = await init();
        await new RegistrationFactory({ member, group: a.group }).create();
        await new RegistrationFactory({ member, group: b.group }).create();
        const { user, token } = await createLimitedAdmin(a.organization, a.group);
        expect(await getSensitiveData(a.organization, token, a.group, member.id)).toEqual(nothing);
        expect(await getSensitiveData(null, token, a.group, member.id)).toEqual(nothing);

        const result = await putMember(a.organization, token, getName(member));
        expect(result.id).toBe(member.id);

        expect(await getSensitiveData(null, token, a.group, member.id)).toEqual(nothing);
        expect(await getSensitiveData(a.organization, token, a.group, member.id)).toEqual(nothing);
        expect(await MemberTemporaryAccess.getActiveForUser(user.id)).not.toContainEqual(
            expect.objectContaining({ memberId: member.id }),
        );
    });

    test('An admin can complete and register a new member, until the temporary access ends', async () => {
        const { organization, group, record } = await createOrganization();
        const { user, token } = await createLimitedAdmin(organization, group);
        const created = await putMember(organization, token, {
            firstName: 'New',
            lastName: 'Member ' + group.id,
            birthDay: new Date(1993, 3, 20),
        });

        const recordAnswers = MemberDetails.patch({}).recordAnswers;
        recordAnswers.set(
            record.id,
            RecordTextAnswer.create({ settings: record, value: 'Completed' }),
        );
        const patched = await patchMember(
            organization,
            token,
            created.id,
            MemberDetails.patch({
                recordAnswers,
                nationalRegisterNumber: NRN,
                requiresFinancialSupport: BooleanStatus.create({ value: true }),
            }),
        );
        const expected = {
            answers: [record.id],
            nationalRegisterNumber: NRN,
            requiresFinancialSupport: true,
        };
        expect([...patched.details.recordAnswers.keys()]).toEqual(expected.answers);

        const member = (await Member.getWithRegistrations(created.id))!;
        await new RegistrationFactory({ member, group }).create();
        expect(await getSensitiveData(organization, token, group, created.id)).toEqual(expected);

        vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 1000 * 60 * 60 * 25 });
        try {
            expect(await MemberTemporaryAccess.getActiveForUser(user.id)).not.toContainEqual(
                expect.objectContaining({ memberId: created.id }),
            );
        } finally {
            vi.useRealTimers();
        }
    });

    test('An admin can still add their own child that is known in another organization', async () => {
        const email = 'parent-' + Math.random().toString(36).slice(2) + '@example.com';
        const { a, b, member } = await init({
            parents: [Parent.create({ firstName: 'Parent', lastName: 'Member', email })],
            parentsHaveAccess: BooleanStatus.create({ value: true }),
        });
        await new RegistrationFactory({ member, group: b.group }).create();
        const { user, token } = await createLimitedAdmin(a.organization, a.group, email);

        const result = await putMember(a.organization, token, getName(member));
        expect(result.id).toBe(member.id);
        expect(await MemberTemporaryAccess.getActiveForUser(user.id)).not.toContainEqual(
            expect.objectContaining({ memberId: member.id }),
        );

        // Write access is needed to register the member
        const patched = await patchMember(
            a.organization,
            token,
            member.id,
            MemberDetails.patch({ phone: '+32 470 12 34 56' }),
        );
        expect(patched.details.phone).toBe('+32 470 12 34 56');
    });
});
