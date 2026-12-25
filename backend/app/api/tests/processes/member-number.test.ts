import { PatchableArray } from '@stamhoofd/common-encoding';
import {
    GroupFactory,
    Member,
    MemberFactory,
    OrganizationFactory,
    Platform,
    RegistrationFactory,
    RegistrationPeriodFactory,
    SequenceCounter,
    UserFactory,
} from '@stamhoofd/models';
import { Database } from '@stamhoofd/node-database';
import { Request } from '@stamhoofd/node-endpoints';
import {
    MemberDetails,
    MemberPlatformMembership,
    MemberWithRegistrationsBlob,
    Permissions,
    PlatformMembershipType,
    PlatformMembershipTypeBehaviour,
    PlatformMembershipTypeConfig,
} from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { MemberNumberAlgorithm } from '@stamhoofd/types/MemberNumberAlgorithm';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { SessionService } from '../../src/services/SessionService.js';
import { UniqueMemberNumberService } from '../../src/services/UniqueMemberNumberService.js';
import { startPair } from './pair.js';

async function setup(algorithm: MemberNumberAlgorithm, uri: string) {
    // Each scenario starts a fresh series, including the numbers used to seed it.
    await Member.delete();
    await SequenceCounter.delete();
    TestUtils.setEnvironment('userMode', 'platform');
    TestUtils.setEnvironment('MEMBER_NUMBER_ALGORITHM', algorithm);
    if (algorithm === MemberNumberAlgorithm.Incremental) {
        TestUtils.setEnvironment('MEMBER_NUMBER_ALGORITHM_LENGTH', 10);
    }
    await UniqueMemberNumberService.check();
    const [indexes] = await Database.select(
        "SHOW INDEX FROM `members` WHERE Key_name = 'memberNumber' AND Non_unique = 0",
    );
    expect(indexes).toHaveLength(1);

    const year = new Date().getFullYear() + 1;
    const period = await new RegistrationPeriodFactory({
        startDate: new Date(year, 0, 1),
        endDate: new Date(year, 11, 31),
    }).create();
    const organization = await new OrganizationFactory({
        period,
        uri,
    }).create();
    const group = await new GroupFactory({ organization, period }).create();
    const dates = { startDate: period.startDate, endDate: period.endDate };
    const type = PlatformMembershipType.create({
        name: 'Membership',
        behaviour: PlatformMembershipTypeBehaviour.Days,
        periods: new Map([[period.id, PlatformMembershipTypeConfig.create(dates)]]),
    });
    const platform = await Platform.getForEditing();
    platform.periodId = period.id;
    platform.config.membershipTypes = [type];
    await platform.save();
    const user = await new UserFactory({
        organization,
        permissions: Permissions.create({ level: PermissionLevel.Full }),
    }).create();
    const token = await SessionService.createSession(user);

    async function fixture(firstName: string) {
        const member = await new MemberFactory({
            organization,
            firstName,
            details: MemberDetails.create({ birthDay: new Date('2012-10-10T12:00:00Z') }),
        }).create();
        await new RegistrationFactory({ member, group }).create();
        function request(month = 0) {
            const day = new Date(year, month, 15, 12);
            const patch = MemberWithRegistrationsBlob.patch({ id: member.id });
            patch.platformMemberships.addPut(
                MemberPlatformMembership.create({
                    memberId: member.id,
                    organizationId: organization.id,
                    membershipTypeId: type.id,
                    periodId: period.id,
                    startDate: day,
                    endDate: day,
                }),
            );
            const body = new PatchableArray();
            body.addPatch(patch);
            return Request.buildJson(
                'PATCH',
                '/organization/members',
                organization.getApiHost(),
                body,
            );
        }
        return {
            request,
            number: async () => (await Member.getByID(member.id))?.details.memberNumber,
        };
    }

    return { fixture, token, organization };
}

test('KSA numbering continues above the largest existing suffix even with gaps', async () => {
    const { fixture, token, organization } = await setup(MemberNumberAlgorithm.KSA, '5304');
    const existing = await new MemberFactory({ organization }).create();
    existing.details.memberNumber = '5304-101012-12';
    await existing.save();
    const member = await fixture('Anna');
    const { a } = await startPair();
    expect(await a.request(member.request(), token)).toMatchObject({ status: 200 });
    expect(await member.number()).toBe('5304-101012-13');
}, 30_000);

test('incremental numbering starts above existing numbers and never reuses a deleted number', async () => {
    const { fixture, token, organization } = await setup(MemberNumberAlgorithm.Incremental, '5305');
    const existing = await new MemberFactory({ organization }).create();
    existing.details.memberNumber = '0000000040';
    await existing.save();
    const first = await fixture('Anna');
    const second = await fixture('Ben');
    const { a, b } = await startPair();
    expect(await a.request(first.request(), token)).toMatchObject({ status: 200 });
    expect(await first.number()).toBe('0000000041');

    const { affectedRows } = await Member.delete().where('memberNumber', '0000000041').delete();
    expect(affectedRows).toBe(1);
    expect(await b.request(second.request(), token)).toMatchObject({ status: 200 });
    expect(await second.number()).toBe('0000000042');
}, 30_000);

test.each([MemberNumberAlgorithm.Incremental, MemberNumberAlgorithm.KSA])(
    '%s numbers survive competing and alternating membership requests',
    async (algorithm) => {
        const { fixture, token, organization } = await setup(
            algorithm,
            algorithm === MemberNumberAlgorithm.KSA ? '5301' : '5302',
        );
        const first = await fixture('Anna');
        const second = await fixture('Ben');
        const third = await fixture('Clara');
        const fourth = await fixture('David');
        const prefix =
            algorithm === MemberNumberAlgorithm.KSA ? `${organization.uri}-101012-` : '000000000';
        const { a, b } = await startPair(new URL('./member-number.ts', import.meta.url));
        const pending = a.request(first.request(), token);
        const hit = await a.waitFor('number selected');
        expect(hit.data).toBe(prefix + '1');
        const competing = b.request(second.request(), token);
        const allocating = await b.waitFor('allocating');
        allocating.release();
        hit.release();
        expect(await pending).toMatchObject({ status: 200 });
        expect(await competing).toMatchObject({ status: 200 });
        expect(await second.number()).toBe(prefix + '2');
        expect(await b.request(third.request(), token)).toMatchObject({ status: 200 });
        expect(await a.request(fourth.request(), token)).toMatchObject({ status: 200 });
        expect([await first.number(), await third.number(), await fourth.number()]).toEqual([
            prefix + '1',
            prefix + '3',
            prefix + '4',
        ]);
    },
    30_000,
);

test('a second membership keeps the number assigned while its member was stale', async () => {
    const { fixture, token } = await setup(MemberNumberAlgorithm.KSA, '5303');
    const member = await fixture('Eva');
    const { a, b } = await startPair(new URL('./member-number-stale.ts', import.meta.url));
    const pending = a.request(member.request(0), token);
    const hit = await a.waitFor('before assignment');
    const request = member.request(1);
    expect(await b.request(request, token)).toMatchObject({ status: 200 });
    expect(await member.number()).toBe('5303-101012-1');
    hit.release();
    expect(await pending).toMatchObject({ status: 200 });
    expect(await member.number()).toBe('5303-101012-1');
}, 30_000);
