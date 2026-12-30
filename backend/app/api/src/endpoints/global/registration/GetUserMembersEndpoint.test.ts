import { Request } from '@stamhoofd/node-endpoints';
import {
    JudicialRecord,
    MemberFactory,
    MemberResponsibilityRecordFactory,
    OrganizationFactory,
    RegistrationFactory,
    UserFactory,
} from '@stamhoofd/models';
import {
    judicialRecordFeatureFlag,
    JudicialRecordReviewDecision,
    JudicialRecordReviewDetails,
    MemberResponsibility,
} from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';

import { testServer } from '../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../services/SessionService.js';
import { GetUserMembersEndpoint } from './GetUserMembersEndpoint.js';

const endpoint = new GetUserMembersEndpoint();

const comment = 'Dit is het verkeerde model.';

async function setup() {
    const organization = await new OrganizationFactory({}).create();
    const user = await new UserFactory({ organization }).create();
    const member = await new MemberFactory({ organization, user }).create();
    await new RegistrationFactory({ member, organization }).create();

    const record = new JudicialRecord();
    record.memberId = member.id;
    record.identityHash = member.identityHash!;
    record.reviewDecision = JudicialRecordReviewDecision.TemporarilyRejected;
    record.reviewedAt = new Date();
    record.reviewDetails = JudicialRecordReviewDetails.create({
        name: 'Mieke Janssens',
        email: 'mieke@example.com',
        comment,
    });
    await record.save();

    return { organization, user, member };
}

async function fetchMembers(organization: { getApiHost: () => string }, user: { id: string }) {
    const token = await SessionService.createSession(user as any);
    const request = Request.buildJson('GET', '/user/members', organization.getApiHost());
    request.headers.authorization = 'Bearer ' + token.accessToken;

    const response = await testServer.test(endpoint, request);
    expect(response.status).toBe(200);
    return response.body.members;
}

describe('Endpoint.GetUserMembersEndpoint', () => {
    test('the member reads the comment a reviewer wrote about their own record', async () => {
        const { organization, user, member } = await setup();

        const members = await fetchMembers(organization, user);
        const blob = members.find((m) => m.id === member.id);

        expect(blob?.judicialRecord?.reviewDecision).toBe(
            JudicialRecordReviewDecision.TemporarilyRejected,
        );
        expect(blob?.judicialRecord?.comment).toBe(comment);
    });

    describe('Judicial record age of a responsibility the organization defines itself', () => {
        async function fetchAge({ featureFlags }: { featureFlags: string[] }) {
            const responsibility = MemberResponsibility.create({
                name: 'Leiding',
                judicialRecordMinimumAge: 18,
            });
            const organization = await new OrganizationFactory({}).create();
            organization.privateMeta.responsibilities = [responsibility];
            organization.privateMeta.featureFlags = featureFlags;
            await organization.save();

            const user = await new UserFactory({ organization }).create();
            const member = await new MemberFactory({ organization, user }).create();
            await new MemberResponsibilityRecordFactory({
                member,
                organizationId: organization.id,
                responsibility,
                startDate: new Date(2020, 0, 1),
            }).create();

            const members = await fetchMembers(organization, user);
            return members[0].responsibilities[0].judicialRecordMinimumAge;
        }

        test('is sent to the member of an individual organization that turned the feature on', async () => {
            TestUtils.setEnvironment('userMode', 'organization');
            expect(await fetchAge({ featureFlags: [judicialRecordFeatureFlag] })).toBe(18);
        });

        test('is not sent while the feature is off', async () => {
            TestUtils.setEnvironment('userMode', 'organization');
            expect(await fetchAge({ featureFlags: [] })).toBeNull();
        });

        test('is not sent on a platform', async () => {
            TestUtils.setEnvironment('userMode', 'platform');
            expect(await fetchAge({ featureFlags: [judicialRecordFeatureFlag] })).toBeNull();
        });
    });
});
