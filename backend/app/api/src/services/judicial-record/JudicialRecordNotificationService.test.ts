import type { Organization } from '@stamhoofd/models';
import {
    JudicialRecord,
    MemberFactory,
    MemberResponsibilityRecordFactory,
    OrganizationFactory,
    Platform,
    PlatformResponsibilityFactory,
    RegistrationFactory,
    GroupFactory,
    UserFactory,
} from '@stamhoofd/models';
import { Notification } from '@stamhoofd/models/models/Notification.js';
import { NotificationRecipient } from '@stamhoofd/models/models/NotificationRecipient.js';
import type { MemberResponsibility } from '@stamhoofd/structures';
import {
    judicialRecordFeatureFlag,
    JudicialRecordStatus,
    PermissionRoleDetailed,
    Permissions,
} from '@stamhoofd/structures';
import { NotificationType } from '@stamhoofd/structures/notifications/NotificationType.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { NotificationService } from '../NotificationService.js';
import { JudicialRecordService } from './JudicialRecordService.js';

const checkJudicialRecordMock = vi.hoisted(() => vi.fn());

vi.mock('@stamhoofd/judicial-record-check', () => ({
    checkJudicialRecord: checkJudicialRecordMock,
}));

vi.mock('./JudicialRecordFileStore.js', () => ({
    JudicialRecordFileStore: {
        store: vi.fn().mockResolvedValue('reference'),
        remove: vi.fn().mockResolvedValue(undefined),
    },
}));

describe('JudicialRecordNotificationService', () => {
    const reviewerRole = PermissionRoleDetailed.create({
        name: 'Strafregister',
        accessRights: [AccessRight.MemberReviewJudicialRecord],
    });
    let responsibility: MemberResponsibility;

    beforeAll(async () => {
        const platform = await Platform.getForEditing();
        platform.config.featureFlags = [judicialRecordFeatureFlag];
        platform.privateConfig.roles = [reviewerRole];
        await platform.save();
        responsibility = await new PlatformResponsibilityFactory({
            name: 'Judicial record needed',
            judicialRecordMinimumAge: 18,
        }).create();
        await Platform.clearCache();
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        await Notification.delete();
    });

    async function createMember(organization: Organization) {
        const user = await new UserFactory({
            organization: STAMHOOFD.userMode === 'organization' ? organization : undefined,
        }).create();
        const member = await new MemberFactory({
            organization,
            user,
            birthDay: { year: 1990, month: 1, day: 1 },
        }).create();
        const group = await new GroupFactory({ organization }).create();
        await new RegistrationFactory({ member, group }).create();
        await new MemberResponsibilityRecordFactory({
            member,
            organizationId: organization.id,
            responsibility,
            startDate: new Date(2020, 0, 1),
        }).create();
        return { member, user };
    }

    async function deliver(organization: Organization, { isPassed = false } = {}) {
        const { member } = await createMember(organization);
        return await deliverFor(member, { isPassed });
    }

    async function deliverFor(
        member: Awaited<ReturnType<typeof createMember>>['member'],
        { isPassed = false } = {},
    ) {
        checkJudicialRecordMock.mockResolvedValue({ report: { isPassed }, certificatePath: null });
        return await JudicialRecordService.deliver(member, new Uint8Array([1]));
    }

    async function getNotifications() {
        const notifications = await Notification.select()
            .where('type', NotificationType.JudicialRecordReviewRequested)
            .fetch();
        const recipients = await NotificationRecipient.select().fetch();
        return notifications.map((notification) => ({
            notification,
            recipients: recipients.filter((r) => r.notificationId === notification.id),
        }));
    }

    describe('userMode platform', () => {
        beforeEach(() => {
            TestUtils.setEnvironment('userMode', 'platform');
        });

        test('only platform reviewers are notified, in one notification for all deliveries of the day', async () => {
            const organization = await new OrganizationFactory({ roles: [reviewerRole] }).create();
            const otherOrganization = await new OrganizationFactory({}).create();

            const reviewer = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            // Reads every member, but may not review
            await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Read }),
            }).create();
            // The review right of an organization doesn't count in platform mode
            await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.Full,
                    roles: [reviewerRole],
                }),
            }).create();

            expect(await deliver(organization)).toBe(JudicialRecordStatus.UnderReview);
            await deliver(organization);
            await deliver(otherOrganization);

            const notifications = await getNotifications();
            expect(notifications).toHaveLength(1);
            expect(notifications[0].recipients.map((r) => r.userId)).toEqual([reviewer.id]);

            // Nothing in the notification says whose extract it is
            expect(notifications[0].notification).toMatchObject({
                organizationId: null,
                subjectType: null,
                subjectId: null,
                payload: {},
                groupResourceCount: 3,
                groupResources: [],
            });
        });
    });

    describe('userMode organization', () => {
        beforeEach(() => {
            TestUtils.setEnvironment('userMode', 'organization');
        });

        async function init() {
            const organization = await new OrganizationFactory({ roles: [reviewerRole] }).create();
            const admin = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            return { organization, admin };
        }

        test('the reviewers of the organization are notified, separately for every organization', async () => {
            const { organization, admin } = await init();
            const { organization: otherOrganization, admin: otherAdmin } = await init();
            await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Write }),
            }).create();

            await deliver(organization);
            await deliver(organization);
            await deliver(otherOrganization);

            const summary = (await getNotifications()).map((n) => ({
                organizationId: n.notification.organizationId,
                count: n.notification.groupResourceCount,
                userIds: n.recipients.map((r) => r.userId),
            }));
            expect(summary).toHaveLength(2);
            expect(summary).toEqual(
                expect.arrayContaining([
                    { organizationId: organization.id, count: 2, userIds: [admin.id] },
                    { organizationId: otherOrganization.id, count: 1, userIds: [otherAdmin.id] },
                ]),
            );
        });

        test('an extract that was approved automatically notifies nobody', async () => {
            const { organization } = await init();

            expect(await deliver(organization, { isPassed: true })).toBe(JudicialRecordStatus.Ok);
            expect(await getNotifications()).toEqual([]);
        });

        test('a reviewer is not notified about their own extract', async () => {
            const { organization, admin } = await init();
            const { member, user } = await createMember(organization);
            user.permissions = admin.permissions;
            await user.save();

            await deliverFor(member);

            const notifications = await getNotifications();
            expect(notifications).toHaveLength(1);
            expect(notifications[0].recipients.map((r) => r.userId)).toEqual([admin.id]);
        });

        test('the delivery still succeeds when notifying fails', async () => {
            const { organization } = await init();
            const { member } = await createMember(organization);
            vi.spyOn(console, 'error').mockImplementation(() => {});
            const send = vi
                .spyOn(NotificationService, 'send')
                .mockRejectedValue(new Error('Database is gone'));

            expect(await deliverFor(member)).toBe(JudicialRecordStatus.UnderReview);
            expect(send).toHaveBeenCalledTimes(1);
            expect(await JudicialRecord.select().where('memberId', member.id).fetch()).toHaveLength(
                1,
            );
        });
    });
});
