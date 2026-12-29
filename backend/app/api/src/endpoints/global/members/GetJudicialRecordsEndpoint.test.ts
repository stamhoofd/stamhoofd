import { Request } from '@stamhoofd/node-endpoints';
import type { Organization } from '@stamhoofd/models';
import {
    GroupFactory,
    JudicialRecord,
    MemberFactory,
    OrganizationFactory,
    RegistrationFactory,
    UserFactory,
} from '@stamhoofd/models';
import {
    CountFilteredRequest,
    JudicialRecordReviewDecision,
    LimitedFilteredRequest,
    MemberDetails,
    PermissionRoleDetailed,
    Permissions,
    ResourcePermissions,
    SortItemDirection,
} from '@stamhoofd/structures';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../services/SessionService.js';
import { GetJudicialRecordsCountEndpoint } from './GetJudicialRecordsCountEndpoint.js';
import { GetJudicialRecordsEndpoint } from './GetJudicialRecordsEndpoint.js';

const endpoint = new GetJudicialRecordsEndpoint();
const countEndpoint = new GetJudicialRecordsCountEndpoint();

describe('Endpoint.GetJudicialRecords', () => {
    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'organization');
    });

    async function createMember(
        organization: Organization,
        lastName: string,
        reviewDecision: JudicialRecordReviewDecision | null,
        { registered = true } = {},
    ) {
        const member = await new MemberFactory({
            organization,
            details: MemberDetails.create({
                firstName: 'Jan',
                lastName,
                birthDay: new Date(Date.UTC(1990, 3, 5)),
            }),
        }).create();
        if (registered) {
            await new RegistrationFactory({ member, organization }).create();
        }

        if (reviewDecision !== null) {
            const record = new JudicialRecord();
            record.memberId = member.id;
            record.reviewDecision = reviewDecision;
            record.identityHash = member.identityHash!;
            record.reviewedAt =
                reviewDecision === JudicialRecordReviewDecision.UnderReview ? null : new Date();
            await record.save();
        }

        return member;
    }

    async function createToken(organization: Organization, level = PermissionLevel.Full) {
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level }),
        }).create();

        return (await SessionService.createSession(user)).accessToken;
    }

    async function list(
        organization: Organization,
        token: string,
        query: Partial<{
            filter: StamhoofdFilter;
            search: string;
            sort: { key: string; order: SortItemDirection }[];
            limit: number;
        }> = {},
    ) {
        let request: LimitedFilteredRequest | undefined = new LimitedFilteredRequest({
            filter: query.filter ?? null,
            search: query.search ?? null,
            sort: query.sort ?? [{ key: 'member.lastName', order: SortItemDirection.ASC }],
            limit: query.limit ?? 100,
        });
        const names: string[] = [];

        while (request) {
            const r = Request.get({
                path: '/judicial-records',
                host: organization.getApiHost(),
                query: request,
                headers: { authorization: 'Bearer ' + token },
            });

            const response = await testServer.test(endpoint, r);
            names.push(...response.body.results.members.map((member) => member.details.lastName));
            request = response.body.next;
        }

        return names;
    }

    test('lists the records of the members of the organization, and of nobody else', async () => {
        const organization = await new OrganizationFactory({}).create();
        const other = await new OrganizationFactory({}).create();

        await createMember(organization, 'Adams', JudicialRecordReviewDecision.UnderReview);
        await createMember(organization, 'Baert', JudicialRecordReviewDecision.Ok);
        await createMember(organization, 'Claes', null);
        await createMember(other, 'Devos', JudicialRecordReviewDecision.UnderReview);

        const token = await createToken(organization);

        expect(await list(organization, token)).toEqual(['Adams', 'Baert']);
    });

    /** A function outlives the last registration for a while, and still asks for an extract then. */
    test('lists the record of a member without a registration, unless the administrator only reads some groups', async () => {
        const organization = await new OrganizationFactory({}).create();
        const other = await new OrganizationFactory({}).create();
        const waiting = JudicialRecordReviewDecision.UnderReview;

        await createMember(organization, 'Adams', waiting, { registered: false });
        await createMember(other, 'Baert', waiting, { registered: false });

        expect(await list(organization, await createToken(organization))).toEqual(['Adams']);

        const group = await new GroupFactory({ organization }).create();
        const role = PermissionRoleDetailed.create({
            name: 'Reviewer of one group',
            accessRights: [AccessRight.MemberReviewJudicialRecord],
            resources: new Map([
                [
                    PermissionsResourceType.Groups,
                    new Map([
                        [group.id, ResourcePermissions.create({ level: PermissionLevel.Read })],
                    ]),
                ],
            ]),
        });
        organization.privateMeta.roles.push(role);
        await organization.save();
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.None, roles: [role] }),
        }).create();
        const token = (await SessionService.createSession(user)).accessToken;

        expect(await list(organization, token)).toEqual([]);
    });

    test('filters on the decision and searches on the name of the member', async () => {
        const organization = await new OrganizationFactory({}).create();

        await createMember(organization, 'Adams', JudicialRecordReviewDecision.UnderReview);
        await createMember(organization, 'Baert', JudicialRecordReviewDecision.Ok);
        await createMember(organization, 'Claes', JudicialRecordReviewDecision.UnderReview);

        const token = await createToken(organization);
        const waiting = { reviewDecision: JudicialRecordReviewDecision.UnderReview };

        expect(await list(organization, token, { filter: waiting })).toEqual(['Adams', 'Claes']);
        expect(await list(organization, token, { search: 'Jan Baert' })).toEqual(['Baert']);

        const request = Request.get({
            path: '/judicial-records/count',
            host: organization.getApiHost(),
            query: new CountFilteredRequest({ filter: waiting }),
            headers: { authorization: 'Bearer ' + token },
        });

        expect((await testServer.test(countEndpoint, request)).body.count).toBe(2);
    });

    test('walks every record once when it is paged on the name of the member', async () => {
        const organization = await new OrganizationFactory({}).create();

        await createMember(organization, 'Claes', JudicialRecordReviewDecision.Ok);
        await createMember(organization, 'Adams', JudicialRecordReviewDecision.UnderReview);
        await createMember(organization, 'Baert', JudicialRecordReviewDecision.TemporarilyRejected);

        const token = await createToken(organization);

        expect(await list(organization, token, { limit: 1 })).toEqual(['Adams', 'Baert', 'Claes']);
        expect(
            await list(organization, token, {
                limit: 2,
                sort: [{ key: 'reviewedAt', order: SortItemDirection.DESC }],
            }),
        ).toHaveLength(3);
    });

    /** The extract says nothing about who the member is now, so to a reviewer there is nothing delivered. */
    test('leaves out a record delivered under a former name', async () => {
        const organization = await new OrganizationFactory({}).create();
        const member = await createMember(
            organization,
            'Adams',
            JudicialRecordReviewDecision.UnderReview,
        );

        const record = (await JudicialRecord.select().where('memberId', member.id).fetch())[0];
        record.identityHash = 'the hash of a name the member no longer has';
        await record.save();

        expect(await list(organization, await createToken(organization))).toEqual([]);
    });

    test('refuses an administrator who may not review', async () => {
        const organization = await new OrganizationFactory({}).create();
        await createMember(organization, 'Adams', JudicialRecordReviewDecision.UnderReview);

        const token = await createToken(organization, PermissionLevel.Write);

        await expect(list(organization, token)).rejects.toThrow(
            STExpect.simpleError({ code: 'permission_denied' }),
        );
    });

    test('refuses a full administrator of an organization in platform mode', async () => {
        TestUtils.setEnvironment('userMode', 'platform');

        const organization = await new OrganizationFactory({}).create();
        await createMember(organization, 'Adams', JudicialRecordReviewDecision.UnderReview);

        const token = await createToken(organization);

        await expect(list(organization, token)).rejects.toThrow(
            STExpect.simpleError({ code: 'permission_denied' }),
        );
    });
});
