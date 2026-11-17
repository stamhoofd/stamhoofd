import { PatchableArray, PatchMap, patchObject } from '@stamhoofd/common-encoding';
import type { Endpoint } from '@stamhoofd/node-endpoints';
import { Request } from '@stamhoofd/node-endpoints';
import { EmailMocker } from '@stamhoofd/email';
import type { User } from '@stamhoofd/models';
import {
    AuditLog,
    EmailTemplateFactory,
    EventFactory,
    EventNotification,
    EventNotificationFactory,
    EventNotificationTypeFactory,
    Organization,
    OrganizationFactory,
    Platform,
    RecordAnswerFactory,
    RecordCategoryFactory,
    RegistrationPeriod,
    RegistrationPeriodFactory,
    Token,
    UserFactory,
} from '@stamhoofd/models';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import {
    AuditLogReplacementType,
    AuditLogType,
    BaseOrganization,
    EmailTemplateType,
    Event,
    EventNotification as EventNotificationStruct,
    EventNotificationStatus,
    PermissionRoleDetailed,
    Permissions,
    PermissionsResourceKey,
    RecordType,
    ResourcePermissions,
} from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import '../../../audit-logs/init.js';
import { AuditLogService } from '../../../services/AuditLogService.js';
import { PatchEventNotificationsEndpoint } from './PatchEventNotificationsEndpoint.js';
import { SessionService } from '../../../services/SessionService.js';

const baseUrl = '/event-notifications';
const endpoint = new PatchEventNotificationsEndpoint();
type EndpointType = typeof endpoint;
type Body = EndpointType extends Endpoint<any, any, infer B, any> ? B : never;

const minimumUserPermissions = Permissions.create({
    resources: new Map([
        [
            PermissionsResourceType.Groups,
            new Map([
                [
                    PermissionsResourceKey.CurrentPeriod,
                    ResourcePermissions.create({
                        accessRights: [AccessRight.EventWrite],
                    }),
                ],
            ]),
        ],
    ]),
});

const TestRequest = {
    async patch(options: { body?: any; user?: User; organization?: Organization }) {
        const request = Request.buildJson(
            'PATCH',
            baseUrl,
            options.organization?.getApiHost(),
            options.body,
        );
        if (options.user) {
            const token = await SessionService.createSession(options.user);
            request.headers.authorization = 'Bearer ' + token.accessToken;
        }
        return await testServer.test(endpoint, request);
    },
};

describe('Endpoint.PatchEventNotificationsEndpoint', () => {
    let admin: User;

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    beforeAll(async () => {
        AuditLogService.listen();
        TestUtils.setEnvironment('userMode', 'platform');
        await new EmailTemplateFactory({
            type: EmailTemplateType.EventNotificationAccepted,
        }).create();

        await new EmailTemplateFactory({
            type: EmailTemplateType.EventNotificationPartiallyAccepted,
        }).create();

        await new EmailTemplateFactory({
            type: EmailTemplateType.EventNotificationRejected,
        }).create();

        await new EmailTemplateFactory({
            type: EmailTemplateType.EventNotificationSubmittedCopy,
        }).create();

        await new EmailTemplateFactory({
            type: EmailTemplateType.EventNotificationSubmittedReviewer,
        }).create();

        // Create an admin that will receive the emails
        admin = await new UserFactory({
            email: 'event-notification-reviewer@example.com',
            globalPermissions: Permissions.create({
                resources: new Map([
                    [
                        PermissionsResourceType.OrganizationTags,
                        new Map([
                            [
                                PermissionsResourceKey.All,
                                ResourcePermissions.create({
                                    accessRights: [
                                        AccessRight.OrganizationEventNotificationReviewer,
                                    ],
                                }),
                            ],
                        ]),
                    ],
                ]),
            }),
        }).create();
    });

    test('A normal user can create new event notifications for an event', async () => {
        const startDate = new Date(2024, 8, 1, 0, 0, 0, 0);
        const endDate = new Date(2025, 7, 31, 0, 0, 0, 0);
        const registrationPeriod = await new RegistrationPeriodFactory({
            startDate,
            endDate,
        }).create();
        const organization = await new OrganizationFactory({}).create();
        registrationPeriod.organizationId = organization.id;
        await registrationPeriod.save();

        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();
        const event = await new EventFactory({ organization, startDate, endDate }).create();
        const recordCategories = await new RecordCategoryFactory({
            records: [
                {
                    type: RecordType.Checkbox,
                },
                {
                    type: RecordType.Text,
                    required: true,
                },
            ],
        }).createMultiple(2);
        const notificationType = await new EventNotificationTypeFactory({
            recordCategories,
        }).create();

        const body: Body = new PatchableArray();
        body.addPut(
            EventNotificationStruct.create({
                typeId: notificationType.id,
                events: [Event.create({ id: event.id })],
                organization: BaseOrganization.create({
                    id: organization.id,
                }),
                status: EventNotificationStatus.Draft,
            }),
        );

        const result = await TestRequest.patch({ body, user, organization });
        expect(result.status).toBe(200);

        expect(result.body).toHaveLength(1);
        expect(result.body[0]).toMatchObject({
            typeId: notificationType.id,
            events: [expect.objectContaining({ id: event.id })],
            organization: expect.objectContaining({ id: organization.id }),
            status: EventNotificationStatus.Draft,
            createdBy: expect.objectContaining({ id: user.id }),
            submittedBy: null,
        });

        const log = await AuditLog.select()
            .where('type', AuditLogType.EventNotificationAdded)
            .where('objectId', result.body[0].id)
            .first(true);

        expect(log.organizationId).toBe(organization.id);
        expect(log.userId).toBe(user.id);
        expect(log.replacements.get('n')).toMatchObject({
            id: result.body[0].id,
            value: notificationType.title,
            type: AuditLogReplacementType.EventNotification,
        });
    });

    test('It throws when trying to create an event notification for an invalid event notification type id', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();
        const event = await new EventFactory({ organization }).create();

        const body: Body = new PatchableArray();
        body.addPut(
            EventNotificationStruct.create({
                typeId: 'invalid',
                events: [Event.create({ id: event.id })],
                organization: BaseOrganization.create({
                    id: organization.id,
                }),
                status: EventNotificationStatus.Draft,
            }),
        );

        await expect(TestRequest.patch({ body, user, organization })).rejects.toThrow(
            STExpect.simpleError({ code: 'invalid_field', field: 'typeId' }),
        );
    });

    test('It throws when trying to create an event notification for an invalid event', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();
        const notificationType = await new EventNotificationTypeFactory({}).create();

        const body: Body = new PatchableArray();
        body.addPut(
            EventNotificationStruct.create({
                typeId: notificationType.id,
                events: [Event.create({ id: 'invalid' })],
                organization: BaseOrganization.create({
                    id: organization.id,
                }),
                status: EventNotificationStatus.Draft,
            }),
        );

        await expect(TestRequest.patch({ body, user, organization })).rejects.toThrow(
            STExpect.simpleError({ code: 'invalid_field', field: 'events' }),
        );
    });

    test('It throws when trying to create an event notification for a locked period', async () => {
        // Clear all periods and organizations (to make sure the right locked period is used)
        const platform = await Platform.getForEditing();
        await platform.delete();
        await Organization.delete();
        await RegistrationPeriod.delete();

        await new RegistrationPeriodFactory({
            startDate: new Date(2050, 0, 1),
            endDate: new Date(2051, 11, 31),
            locked: true,
        }).create();
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();
        const event = await new EventFactory({
            organization,
            startDate: new Date(2050, 10, 1),
            endDate: new Date(2051, 10, 15),
        }).create();
        const notificationType = await new EventNotificationTypeFactory({}).create();

        const body: Body = new PatchableArray();
        body.addPut(
            EventNotificationStruct.create({
                typeId: notificationType.id,
                events: [Event.create({ id: event.id })],
                organization: BaseOrganization.create({
                    id: organization.id,
                }),
                status: EventNotificationStatus.Draft,
            }),
        );
        await expect(TestRequest.patch({ body, user, organization })).rejects.toThrow(
            STExpect.simpleError({ code: 'invalid_period', field: 'startDate' }),
        );
    });

    test('It throws when trying to create an event notification for an event in a different organization', async () => {
        const organization = await new OrganizationFactory({}).create();
        const otherOrganization = await new OrganizationFactory({}).create();

        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();
        const event = await new EventFactory({ organization: otherOrganization }).create();
        const notificationType = await new EventNotificationTypeFactory({}).create();

        const body: Body = new PatchableArray();
        body.addPut(
            EventNotificationStruct.create({
                typeId: notificationType.id,
                events: [Event.create({ id: event.id })],
                organization: BaseOrganization.create({
                    id: organization.id,
                }),
                status: EventNotificationStatus.Draft,
            }),
        );

        await expect(TestRequest.patch({ body, user, organization })).rejects.toThrow(
            STExpect.simpleError({ code: 'invalid_field', field: 'events' }),
        );
    });

    test('A normal user can move the event notification to pending state from draft', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();
        const event = await new EventFactory({ organization }).create();
        const eventNotification = await new EventNotificationFactory({
            organization,
            events: [event],
        }).create();

        const body: Body = new PatchableArray();
        body.addPatch(
            EventNotificationStruct.patch({
                id: eventNotification.id,
                status: EventNotificationStatus.Pending,
            }),
        );

        const result = await TestRequest.patch({ body, user, organization });
        expect(result.status).toBe(200);

        expect(result.body).toHaveLength(1);
        expect(result.body[0]).toMatchObject({
            organization: expect.objectContaining({ id: organization.id }),
            status: EventNotificationStatus.Pending,
            submittedBy: expect.objectContaining({ id: user.id }),
        });

        expect(await EmailMocker.transactional.getSucceededEmails()).toIncludeSameMembers([
            expect.objectContaining({
                to: 'event-notification-reviewer@example.com',
                subject: EmailTemplateType.EventNotificationSubmittedReviewer,
                text: expect.stringContaining(event.name),
            }),

            expect.objectContaining({
                to: user.email,
                subject: EmailTemplateType.EventNotificationSubmittedCopy,
                text: expect.stringContaining(event.name),
            }),
        ]);

        const log = await AuditLog.select()
            .where('type', AuditLogType.EventNotificationEdited)
            .where('objectId', eventNotification.id)
            .first(true);

        expect(log.organizationId).toBe(organization.id);
        expect(log.userId).toBe(user.id);
        expect(log.replacements.get('n')?.type).toBe(AuditLogReplacementType.EventNotification);
        const statusPatch = log.patchList.find((item) => item.key.toKey() === 'status');
        expect(statusPatch?.oldValue).toMatchObject({
            id: 'EventNotificationStatus',
            value: EventNotificationStatus.Draft,
            type: AuditLogReplacementType.Enum,
        });
        expect(statusPatch?.value).toMatchObject({
            id: 'EventNotificationStatus',
            value: EventNotificationStatus.Pending,
            type: AuditLogReplacementType.Enum,
        });
    });

    describe('Reviewer emails for full platform admins', () => {
        // Users and the platform are not reset between tests, so the full admins and roles created here are removed again
        const createdAdmins: User[] = [];
        const createdRoleIds: string[] = [];

        afterEach(async () => {
            for (const user of createdAdmins) {
                await user.delete();
            }
            createdAdmins.length = 0;

            const platform = await Platform.getForEditing();
            platform.privateConfig.roles = platform.privateConfig.roles.filter(
                (r) => !createdRoleIds.includes(r.id),
            );
            platform.config.featureFlags = platform.config.featureFlags.filter(
                (f) => f !== 'event-notification-explicit-reviewers',
            );
            await platform.save();
            createdRoleIds.length = 0;
        });

        async function createPlatformRole(role: PermissionRoleDetailed) {
            const platform = await Platform.getForEditing();
            platform.privateConfig.roles.push(role);
            await platform.save();
            createdRoleIds.push(role.id);
            return role;
        }

        async function createFullAdmin(globalPermissions: Permissions) {
            const user = await new UserFactory({ globalPermissions }).create();
            createdAdmins.push(user);
            return user;
        }

        async function submitNotification() {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: minimumUserPermissions,
            }).create();
            const event = await new EventFactory({ organization }).create();
            const eventNotification = await new EventNotificationFactory({
                organization,
                events: [event],
            }).create();

            const body: Body = new PatchableArray();
            body.addPatch(
                EventNotificationStruct.patch({
                    id: eventNotification.id,
                    status: EventNotificationStatus.Pending,
                }),
            );

            const result = await TestRequest.patch({ body, user, organization });
            expect(result.status).toBe(200);
            return { user };
        }

        async function setExplicitReviewersFlag(enabled: boolean) {
            const platform = await Platform.getForEditing();
            platform.config.featureFlags = platform.config.featureFlags.filter(
                (f) => f !== 'event-notification-explicit-reviewers',
            );
            if (enabled) {
                platform.config.featureFlags.push('event-notification-explicit-reviewers');
            }
            await platform.save();
        }

        test('A full platform admin receives the reviewer email without the feature flag', async () => {
            await setExplicitReviewersFlag(false);
            const fullAdmin = await createFullAdmin(
                Permissions.create({ level: PermissionLevel.Full }),
            );

            const { user } = await submitNotification();

            expect(await EmailMocker.transactional.getSucceededEmails()).toIncludeSameMembers([
                expect.objectContaining({
                    to: 'event-notification-reviewer@example.com',
                    subject: EmailTemplateType.EventNotificationSubmittedReviewer,
                }),
                expect.objectContaining({
                    to: fullAdmin.email,
                    subject: EmailTemplateType.EventNotificationSubmittedReviewer,
                }),
                expect.objectContaining({
                    to: user.email,
                    subject: EmailTemplateType.EventNotificationSubmittedCopy,
                }),
            ]);
        });

        test('A full platform admin without the explicit reviewer right does not receive the reviewer email with the feature flag', async () => {
            await setExplicitReviewersFlag(true);
            await createFullAdmin(Permissions.create({ level: PermissionLevel.Full }));

            const { user } = await submitNotification();

            expect(await EmailMocker.transactional.getSucceededEmails()).toIncludeSameMembers([
                expect.objectContaining({
                    to: 'event-notification-reviewer@example.com',
                    subject: EmailTemplateType.EventNotificationSubmittedReviewer,
                }),
                expect.objectContaining({
                    to: user.email,
                    subject: EmailTemplateType.EventNotificationSubmittedCopy,
                }),
            ]);
        });

        test('A full platform admin with an explicit reviewer right for other organizations does not receive the reviewer email with the feature flag', async () => {
            await setExplicitReviewersFlag(true);
            await createFullAdmin(
                Permissions.create({
                    level: PermissionLevel.Full,
                    resources: new Map([
                        [
                            PermissionsResourceType.OrganizationTags,
                            new Map([
                                [
                                    'some-other-tag',
                                    ResourcePermissions.create({
                                        accessRights: [
                                            AccessRight.OrganizationEventNotificationReviewer,
                                        ],
                                    }),
                                ],
                            ]),
                        ],
                    ]),
                }),
            );

            const { user } = await submitNotification();

            expect(await EmailMocker.transactional.getSucceededEmails()).toIncludeSameMembers([
                expect.objectContaining({
                    to: 'event-notification-reviewer@example.com',
                    subject: EmailTemplateType.EventNotificationSubmittedReviewer,
                }),
                expect.objectContaining({
                    to: user.email,
                    subject: EmailTemplateType.EventNotificationSubmittedCopy,
                }),
            ]);
        });

        test('A full platform admin with an explicit reviewer right receives the reviewer email with the feature flag', async () => {
            await setExplicitReviewersFlag(true);
            const fullAdmin = await createFullAdmin(
                Permissions.create({
                    level: PermissionLevel.Full,
                    resources: new Map([
                        [
                            PermissionsResourceType.OrganizationTags,
                            new Map([
                                [
                                    PermissionsResourceKey.All,
                                    ResourcePermissions.create({
                                        accessRights: [
                                            AccessRight.OrganizationEventNotificationReviewer,
                                        ],
                                    }),
                                ],
                            ]),
                        ],
                    ]),
                }),
            );

            const { user } = await submitNotification();

            expect(await EmailMocker.transactional.getSucceededEmails()).toIncludeSameMembers([
                expect.objectContaining({
                    to: 'event-notification-reviewer@example.com',
                    subject: EmailTemplateType.EventNotificationSubmittedReviewer,
                }),
                expect.objectContaining({
                    to: fullAdmin.email,
                    subject: EmailTemplateType.EventNotificationSubmittedReviewer,
                }),
                expect.objectContaining({
                    to: user.email,
                    subject: EmailTemplateType.EventNotificationSubmittedCopy,
                }),
            ]);
        });

        test('A full platform admin with a platform role granting the reviewer right receives the reviewer email with the feature flag', async () => {
            await setExplicitReviewersFlag(true);
            const role = await createPlatformRole(
                PermissionRoleDetailed.create({
                    name: 'Event notification reviewer',
                    resources: new Map([
                        [
                            PermissionsResourceType.OrganizationTags,
                            new Map([
                                [
                                    PermissionsResourceKey.All,
                                    ResourcePermissions.create({
                                        accessRights: [
                                            AccessRight.OrganizationEventNotificationReviewer,
                                        ],
                                    }),
                                ],
                            ]),
                        ],
                    ]),
                }),
            );
            const fullAdmin = await createFullAdmin(
                Permissions.create({
                    level: PermissionLevel.Full,
                    roles: [role],
                }),
            );

            const { user } = await submitNotification();

            expect(await EmailMocker.transactional.getSucceededEmails()).toIncludeSameMembers([
                expect.objectContaining({
                    to: 'event-notification-reviewer@example.com',
                    subject: EmailTemplateType.EventNotificationSubmittedReviewer,
                }),
                expect.objectContaining({
                    to: fullAdmin.email,
                    subject: EmailTemplateType.EventNotificationSubmittedReviewer,
                }),
                expect.objectContaining({
                    to: user.email,
                    subject: EmailTemplateType.EventNotificationSubmittedCopy,
                }),
            ]);
        });
    });

    test('A normal user can move the event notification to pending state from rejected', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();
        const event = await new EventFactory({ organization }).create();
        const eventNotification = await new EventNotificationFactory({
            organization,
            events: [event],
            status: EventNotificationStatus.Rejected,
        }).create();

        const body: Body = new PatchableArray();
        body.addPatch(
            EventNotificationStruct.patch({
                id: eventNotification.id,
                status: EventNotificationStatus.Pending,
            }),
        );

        const result = await TestRequest.patch({ body, user, organization });
        expect(result.status).toBe(200);

        expect(result.body).toHaveLength(1);
        expect(result.body[0]).toMatchObject({
            organization: expect.objectContaining({ id: organization.id }),
            status: EventNotificationStatus.Pending,
            submittedBy: expect.objectContaining({ id: user.id }),
        });

        expect(await EmailMocker.transactional.getSucceededEmails()).toIncludeSameMembers([
            expect.objectContaining({
                to: 'event-notification-reviewer@example.com',
                subject: EmailTemplateType.EventNotificationSubmittedReviewer,
                text: expect.stringContaining(event.name),
            }),

            expect.objectContaining({
                to: user.email,
                subject: EmailTemplateType.EventNotificationSubmittedCopy,
                text: expect.stringContaining(event.name),
            }),
        ]);
    });

    test('A normal user can move the event notification to pending state from partially accepted', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();
        const event = await new EventFactory({ organization }).create();
        const eventNotification = await new EventNotificationFactory({
            organization,
            events: [event],
            status: EventNotificationStatus.PartiallyAccepted,
        }).create();

        const body: Body = new PatchableArray();
        body.addPatch(
            EventNotificationStruct.patch({
                id: eventNotification.id,
                status: EventNotificationStatus.Pending,
            }),
        );

        const result = await TestRequest.patch({ body, user, organization });
        expect(result.status).toBe(200);

        expect(result.body).toHaveLength(1);
        expect(result.body[0]).toMatchObject({
            organization: expect.objectContaining({ id: organization.id }),
            status: EventNotificationStatus.Pending,
            submittedBy: expect.objectContaining({ id: user.id }),
        });

        expect(await EmailMocker.transactional.getSucceededEmails()).toIncludeSameMembers([
            expect.objectContaining({
                to: 'event-notification-reviewer@example.com',
                subject: EmailTemplateType.EventNotificationSubmittedReviewer,
                text: expect.stringContaining(event.name),
            }),

            expect.objectContaining({
                to: user.email,
                subject: EmailTemplateType.EventNotificationSubmittedCopy,
                text: expect.stringContaining(event.name),
            }),
        ]);
    });

    test('A normal user cannot move the event notification to pending from accepted', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();
        const event = await new EventFactory({ organization }).create();
        const eventNotification = await new EventNotificationFactory({
            organization,
            events: [event],
            status: EventNotificationStatus.Accepted,
        }).create();

        const body: Body = new PatchableArray();
        body.addPatch(
            EventNotificationStruct.patch({
                id: eventNotification.id,
                status: EventNotificationStatus.Pending,
            }),
        );

        await expect(TestRequest.patch({ body, user, organization })).rejects.toThrow(
            STExpect.simpleError({ code: 'permission_denied' }),
        );
    });

    test('A normal user cannot move the event notification to accepted from pending', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();
        const event = await new EventFactory({ organization }).create();
        const eventNotification = await new EventNotificationFactory({
            organization,
            events: [event],
            status: EventNotificationStatus.Pending,
        }).create();

        const body: Body = new PatchableArray();
        body.addPatch(
            EventNotificationStruct.patch({
                id: eventNotification.id,
                status: EventNotificationStatus.Accepted,
            }),
        );

        await expect(TestRequest.patch({ body, user, organization })).rejects.toThrow(
            STExpect.simpleError({ code: 'permission_denied' }),
        );
    });

    test('A normal user cannot move the event notification to accepted from draft', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();
        const event = await new EventFactory({ organization }).create();
        const eventNotification = await new EventNotificationFactory({
            organization,
            events: [event],
            status: EventNotificationStatus.Draft,
        }).create();

        const body: Body = new PatchableArray();
        body.addPatch(
            EventNotificationStruct.patch({
                id: eventNotification.id,
                status: EventNotificationStatus.Accepted,
            }),
        );

        await expect(TestRequest.patch({ body, user, organization })).rejects.toThrow(
            STExpect.simpleError({ code: 'permission_denied' }),
        );
    });

    test('A normal user cannot move the event notification to partially accepted from draft', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();
        const event = await new EventFactory({ organization }).create();
        const eventNotification = await new EventNotificationFactory({
            organization,
            events: [event],
            status: EventNotificationStatus.Draft,
        }).create();

        const body: Body = new PatchableArray();
        body.addPatch(
            EventNotificationStruct.patch({
                id: eventNotification.id,
                status: EventNotificationStatus.PartiallyAccepted,
            }),
        );

        await expect(TestRequest.patch({ body, user, organization })).rejects.toThrow(
            STExpect.simpleError({ code: 'permission_denied' }),
        );
    });

    test('A normal user cannot edit an accepted event notification', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();
        const event = await new EventFactory({ organization }).create();
        const eventNotification = await new EventNotificationFactory({
            organization,
            events: [event],
            status: EventNotificationStatus.Accepted,
        }).create();

        const body: Body = new PatchableArray();
        body.addPatch(
            EventNotificationStruct.patch({
                id: eventNotification.id,
                recordAnswers: new PatchMap(),
            }),
        );

        await expect(TestRequest.patch({ body, user, organization })).rejects.toThrow(
            STExpect.simpleError({ code: 'permission_denied' }),
        );
    });

    test('A normal user can edit an partially accepted event notification', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();
        const event = await new EventFactory({ organization }).create();

        const recordCategories = await new RecordCategoryFactory({
            records: [
                {
                    type: RecordType.Checkbox,
                },
                {
                    type: RecordType.Text,
                    required: true,
                },
            ],
        }).createMultiple(2);

        const firstRecord = recordCategories[0].records[0];

        const notificationType = await new EventNotificationTypeFactory({
            recordCategories,
        }).create();
        const acceptedRecordAnswers = await new RecordAnswerFactory({ recordCategories }).create();
        const eventNotification = await new EventNotificationFactory({
            organization,
            events: [event],
            status: EventNotificationStatus.PartiallyAccepted,
            typeId: notificationType.id,
            acceptedRecordAnswers: acceptedRecordAnswers,
            recordAnswers: acceptedRecordAnswers,
        }).create();

        const patchedRecordAnswers = await new RecordAnswerFactory({
            records: [firstRecord],
        }).create();
        const patch = new PatchMap([...patchedRecordAnswers.entries()]);

        const body: Body = new PatchableArray();
        body.addPatch(
            EventNotificationStruct.patch({
                id: eventNotification.id,
                recordAnswers: patch,
            }),
        );

        const result = await TestRequest.patch({ body, user, organization });
        expect(result.status).toBe(200);
        expect(result.body).toHaveLength(1);

        expect(result.body[0]).toMatchObject({
            status: EventNotificationStatus.PartiallyAccepted,
            acceptedRecordAnswers: expect.toMatchMap(acceptedRecordAnswers),
            recordAnswers: expect.toMatchMap(patchObject(acceptedRecordAnswers, patch)),
        });
    });

    test('A normal user cannot edit a pending event notification', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();
        const event = await new EventFactory({ organization }).create();
        const eventNotification = await new EventNotificationFactory({
            organization,
            events: [event],
            status: EventNotificationStatus.Pending,
        }).create();

        const body: Body = new PatchableArray();
        body.addPatch(
            EventNotificationStruct.patch({
                id: eventNotification.id,
                recordAnswers: new PatchMap(),
            }),
        );

        await expect(TestRequest.patch({ body, user, organization })).rejects.toThrow(
            STExpect.simpleError({ code: 'permission_denied' }),
        );
    });

    test('An admin can accept an event notification', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();
        const event = await new EventFactory({ organization }).create();

        const recordCategories = await new RecordCategoryFactory({
            records: [
                {
                    type: RecordType.Checkbox,
                },
                {
                    type: RecordType.Text,
                    required: true,
                },
            ],
        }).createMultiple(2);

        const notificationType = await new EventNotificationTypeFactory({
            recordCategories,
        }).create();
        const acceptedRecordAnswers = await new RecordAnswerFactory({ recordCategories }).create();
        const eventNotification = await new EventNotificationFactory({
            organization,
            events: [event],
            status: EventNotificationStatus.Pending,
            typeId: notificationType.id,
            recordAnswers: acceptedRecordAnswers,
            submittedBy: user,
        }).create();

        const body: Body = new PatchableArray();
        body.addPatch(
            EventNotificationStruct.patch({
                id: eventNotification.id,
                status: EventNotificationStatus.Accepted,
            }),
        );

        const result = await TestRequest.patch({ body, user: admin, organization });
        expect(result.status).toBe(200);
        expect(result.body).toHaveLength(1);

        expect(result.body[0]).toMatchObject({
            status: EventNotificationStatus.Accepted,
            acceptedRecordAnswers: expect.toMatchMap(acceptedRecordAnswers),
            recordAnswers: expect.toMatchMap(acceptedRecordAnswers),
        });

        // Check mails
        expect(await EmailMocker.transactional.getSucceededEmails()).toIncludeSameMembers([
            expect.objectContaining({
                to: user.email,
                subject: EmailTemplateType.EventNotificationAccepted,
                text: expect.stringContaining(event.name),
            }),
        ]);
    });

    test('An admin can partially accept an event notification and set feedback', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();
        const event = await new EventFactory({ organization }).create();

        const recordCategories = await new RecordCategoryFactory({
            records: [
                {
                    type: RecordType.Checkbox,
                },
                {
                    type: RecordType.Text,
                    required: true,
                },
            ],
        }).createMultiple(2);

        const notificationType = await new EventNotificationTypeFactory({
            recordCategories,
        }).create();
        const acceptedRecordAnswers = await new RecordAnswerFactory({ recordCategories }).create();
        const eventNotification = await new EventNotificationFactory({
            organization,
            events: [event],
            status: EventNotificationStatus.Pending,
            typeId: notificationType.id,
            recordAnswers: acceptedRecordAnswers,
            submittedBy: user,
        }).create();

        const body: Body = new PatchableArray();
        body.addPatch(
            EventNotificationStruct.patch({
                id: eventNotification.id,
                status: EventNotificationStatus.PartiallyAccepted,
                feedbackText: 'Some feedback',
            }),
        );

        const result = await TestRequest.patch({ body, user: admin, organization });
        expect(result.status).toBe(200);
        expect(result.body).toHaveLength(1);

        expect(result.body[0]).toMatchObject({
            status: EventNotificationStatus.PartiallyAccepted,
            feedbackText: 'Some feedback',
            acceptedRecordAnswers: expect.toMatchMap(acceptedRecordAnswers),
            recordAnswers: expect.toMatchMap(acceptedRecordAnswers),
        });

        // Check mails
        expect(await EmailMocker.transactional.getSucceededEmails()).toIncludeSameMembers([
            expect.objectContaining({
                to: user.email,
                subject: EmailTemplateType.EventNotificationPartiallyAccepted,
                text: expect.stringContaining(event.name),
                html: expect.stringContaining('Some feedback'),
            }),
        ]);
    });

    test('An admin can reject an event notification with feedback', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();
        const event = await new EventFactory({ organization }).create();

        const recordCategories = await new RecordCategoryFactory({
            records: [
                {
                    type: RecordType.Checkbox,
                },
                {
                    type: RecordType.Text,
                    required: true,
                },
            ],
        }).createMultiple(2);

        const notificationType = await new EventNotificationTypeFactory({
            recordCategories,
        }).create();
        const acceptedRecordAnswers = await new RecordAnswerFactory({ recordCategories }).create();
        const eventNotification = await new EventNotificationFactory({
            organization,
            events: [event],
            status: EventNotificationStatus.Pending,
            typeId: notificationType.id,
            recordAnswers: acceptedRecordAnswers,
            submittedBy: user,
        }).create();

        const body: Body = new PatchableArray();
        body.addPatch(
            EventNotificationStruct.patch({
                id: eventNotification.id,
                status: EventNotificationStatus.Rejected,
                feedbackText: 'Some feedback',
            }),
        );

        const result = await TestRequest.patch({ body, user: admin, organization });
        expect(result.status).toBe(200);
        expect(result.body).toHaveLength(1);

        expect(result.body[0]).toMatchObject({
            status: EventNotificationStatus.Rejected,
            feedbackText: 'Some feedback',
            acceptedRecordAnswers: expect.toMatchMap(new Map()),
            recordAnswers: expect.toMatchMap(acceptedRecordAnswers),
        });

        // Check mails
        expect(await EmailMocker.transactional.getSucceededEmails()).toIncludeSameMembers([
            expect.objectContaining({
                to: user.email,
                subject: EmailTemplateType.EventNotificationRejected,
                text: expect.stringContaining(event.name),
                html: expect.stringContaining('Some feedback'),
            }),
        ]);
    });

    test('An admin can move an event notification back to draft', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();
        const event = await new EventFactory({ organization }).create();

        const recordCategories = await new RecordCategoryFactory({
            records: [
                {
                    type: RecordType.Checkbox,
                },
                {
                    type: RecordType.Text,
                    required: true,
                },
            ],
        }).createMultiple(2);

        const notificationType = await new EventNotificationTypeFactory({
            recordCategories,
        }).create();
        const acceptedRecordAnswers = await new RecordAnswerFactory({ recordCategories }).create();
        const eventNotification = await new EventNotificationFactory({
            organization,
            events: [event],
            status: EventNotificationStatus.Accepted,
            typeId: notificationType.id,
            recordAnswers: acceptedRecordAnswers,
            submittedBy: user,
        }).create();

        const body: Body = new PatchableArray();
        body.addPatch(
            EventNotificationStruct.patch({
                id: eventNotification.id,
                status: EventNotificationStatus.Draft,
            }),
        );

        const result = await TestRequest.patch({ body, user: admin, organization });
        expect(result.status).toBe(200);
        expect(result.body).toHaveLength(1);

        expect(result.body[0]).toMatchObject({
            status: EventNotificationStatus.Draft,
            acceptedRecordAnswers: expect.toMatchMap(new Map()),
            recordAnswers: expect.toMatchMap(acceptedRecordAnswers),
        });

        // Check mails
        expect(await EmailMocker.transactional.getSucceededEmails()).toIncludeSameMembers([]);
    });

    test('An admin can edit an accepted event notification', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();
        const event = await new EventFactory({ organization }).create();

        const recordCategories = await new RecordCategoryFactory({
            records: [
                {
                    type: RecordType.Checkbox,
                },
                {
                    type: RecordType.Text,
                    required: true,
                },
            ],
        }).createMultiple(2);

        const notificationType = await new EventNotificationTypeFactory({
            recordCategories,
        }).create();
        const acceptedRecordAnswers = await new RecordAnswerFactory({ recordCategories }).create();
        const eventNotification = await new EventNotificationFactory({
            organization,
            events: [event],
            status: EventNotificationStatus.Accepted,
            typeId: notificationType.id,
            recordAnswers: acceptedRecordAnswers,
            acceptedRecordAnswers: acceptedRecordAnswers,
            submittedBy: user,
        }).create();

        const patchedRecordAnswers = await new RecordAnswerFactory({
            records: [recordCategories[0].records[0]],
        }).create();
        const patch = new PatchMap([...patchedRecordAnswers.entries()]);

        const body: Body = new PatchableArray();
        body.addPatch(
            EventNotificationStruct.patch({
                id: eventNotification.id,
                recordAnswers: patch,
            }),
        );

        const result = await TestRequest.patch({ body, user: admin, organization });
        expect(result.status).toBe(200);
        expect(result.body).toHaveLength(1);

        expect(result.body[0]).toMatchObject({
            status: EventNotificationStatus.Accepted,

            // Note: the record answers should automatically copy over to the accepted record answers
            acceptedRecordAnswers: expect.toMatchMap(patchObject(acceptedRecordAnswers, patch)),
            recordAnswers: expect.toMatchMap(patchObject(acceptedRecordAnswers, patch)),
        });

        // Check mails
        expect(await EmailMocker.transactional.getSucceededEmails()).toIncludeSameMembers([]);
    });

    test('An admin can delete an event notification', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();
        const event = await new EventFactory({ organization }).create();

        const recordCategories = await new RecordCategoryFactory({
            records: [
                {
                    type: RecordType.Checkbox,
                },
                {
                    type: RecordType.Text,
                    required: true,
                },
            ],
        }).createMultiple(2);

        const notificationType = await new EventNotificationTypeFactory({
            recordCategories,
        }).create();
        const acceptedRecordAnswers = await new RecordAnswerFactory({ recordCategories }).create();
        const eventNotification = await new EventNotificationFactory({
            organization,
            events: [event],
            status: EventNotificationStatus.Accepted,
            typeId: notificationType.id,
            recordAnswers: acceptedRecordAnswers,
            submittedBy: user,
        }).create();

        const body: Body = new PatchableArray();
        body.addDelete(eventNotification.id);

        const result = await TestRequest.patch({ body, user: admin, organization });
        expect(result.status).toBe(200);
        expect(result.body).toHaveLength(0);

        // Check mails
        expect(await EmailMocker.transactional.getSucceededEmails()).toIncludeSameMembers([]);

        // Check not exists
        const model = await EventNotification.getByID(eventNotification.id);
        expect(model).toBeUndefined();

        const log = await AuditLog.select()
            .where('type', AuditLogType.EventNotificationDeleted)
            .where('objectId', eventNotification.id)
            .first(true);

        expect(log.organizationId).toBe(organization.id);
        expect(log.userId).toBe(admin.id);
        expect(log.replacements.get('n')?.type).toBe(AuditLogReplacementType.EventNotification);
    });

    test('An user cannot delete an event notification', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();
        const event = await new EventFactory({ organization }).create();

        const recordCategories = await new RecordCategoryFactory({
            records: [
                {
                    type: RecordType.Checkbox,
                },
                {
                    type: RecordType.Text,
                    required: true,
                },
            ],
        }).createMultiple(2);

        const notificationType = await new EventNotificationTypeFactory({
            recordCategories,
        }).create();
        const acceptedRecordAnswers = await new RecordAnswerFactory({ recordCategories }).create();
        const eventNotification = await new EventNotificationFactory({
            organization,
            events: [event],
            status: EventNotificationStatus.Accepted,
            typeId: notificationType.id,
            recordAnswers: acceptedRecordAnswers,
            submittedBy: user,
        }).create();

        const body: Body = new PatchableArray();
        body.addDelete(eventNotification.id);

        await expect(TestRequest.patch({ body, user, organization })).rejects.toThrow(
            STExpect.simpleError({ code: 'permission_denied' }),
        );
    });
});
