import { Database, DatabaseInstance } from '@stamhoofd/node-database';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import type { Endpoint } from '@stamhoofd/node-endpoints';
import { Request } from '@stamhoofd/node-endpoints';
import type { User } from '@stamhoofd/models';
import {
    Event as EventModel,
    EventFactory,
    Group as GroupModel,
    GroupFactory,
    MemberFactory,
    Organization,
    OrganizationFactory,
    OrganizationRegistrationPeriod,
    OrganizationRegistrationPeriodFactory,
    Platform,
    PlatformEventTypeFactory,
    Registration,
    RegistrationFactory,
    RegistrationPeriod,
    RegistrationPeriodFactory,
    Token,
    UserFactory,
    WebshopFactory,
} from '@stamhoofd/models';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import {
    Event,
    EventMeta,
    Group,
    GroupCategory,
    GroupSettings,
    GroupType,
    LimitedFilteredRequest,
    NamedObject,
    OrganizationEventType,
    Permissions,
    PermissionsResourceKey,
    ResourcePermissions,
    RichText,
    TranslatedString,
} from '@stamhoofd/structures';
import {
    TranslatedRichText,
    TranslatedRichTextPatch,
} from '@stamhoofd/structures/TranslatedRichText.js';
import { Language } from '@stamhoofd/types/Language';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { v4 as uuidv4 } from 'uuid';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { GetMembersEndpoint } from '../members/GetMembersEndpoint.js';
import { PatchEventsEndpoint } from './PatchEventsEndpoint.js';
import { SessionService } from '../../../services/SessionService.js';

const baseUrl = '/events';
const endpoint = new PatchEventsEndpoint();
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
    async patch(options: { body?: Body; user?: User; organization?: Organization }) {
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

const maliciousHtml =
    '<p>Welkom</p><img src="x" onerror="alert(1)"><script>alert(1)</script><p><a href="javascript:alert(1)" target="_blank">klik</a></p>';

/** The last version in which the rich text had no languages. Fixed, because Version increases with every release. */
const versionBeforeTranslations = 434;

describe('Endpoint.PatchEventsEndpoint', () => {
    let admin: User;

    beforeAll(async () => {
        TestUtils.setEnvironment('userMode', 'platform');

        admin = await new UserFactory({
            globalPermissions: Permissions.create({
                resources: new Map([
                    [
                        PermissionsResourceType.OrganizationTags,
                        new Map([
                            [
                                PermissionsResourceKey.All,
                                ResourcePermissions.create({
                                    accessRights: [AccessRight.EventWrite],
                                }),
                            ],
                        ]),
                    ],
                ]),
            }),
        }).create();
    });

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    test('A normal user with write access can create an event', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();

        const body: Body = new PatchableArray();
        const newEvent = Event.create({
            organizationId: organization.id,
            typeId: (await new PlatformEventTypeFactory({}).create()).id,
            name: TranslatedString.create('test event'),
            startDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
            endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        });
        body.addPut(newEvent);

        const result = await TestRequest.patch({ body, user, organization });
        expect(result.status).toBe(200);
        expect(result.body).toHaveLength(1);
        expect(result.body[0]).toMatchObject({
            organizationId: newEvent.organizationId,
            typeId: newEvent.typeId,
            name: newEvent.name,
        });
    });

    test('A user with only write access to events can create an event with or without groups they cannot access', async () => {
        const period = await new RegistrationPeriodFactory({
            startDate: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
            endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        }).create();
        const organization = await new OrganizationFactory({ period }).create();
        const group = await new GroupFactory({ organization, period }).create();
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({
                resources: new Map([
                    [
                        PermissionsResourceType.Events,
                        new Map([
                            [
                                PermissionsResourceKey.CurrentPeriod,
                                ResourcePermissions.create({
                                    level: PermissionLevel.Write,
                                }),
                            ],
                        ]),
                    ],
                ]),
            }),
        }).create();
        const typeId = (await new PlatformEventTypeFactory({}).create()).id;

        const withoutGroups = Event.create({
            organizationId: organization.id,
            typeId,
            name: TranslatedString.create('without groups'),
            startDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
            endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        });
        const withGroups = Event.create({
            organizationId: organization.id,
            typeId,
            name: TranslatedString.create('with groups'),
            startDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
            endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
            meta: EventMeta.create({
                groups: [
                    NamedObject.create({ id: group.id, name: group.settings.name.toString() }),
                ],
            }),
        });

        const body: Body = new PatchableArray();
        body.addPut(withoutGroups);
        body.addPut(withGroups);

        const result = await TestRequest.patch({ body, user, organization });
        expect(result.status).toBe(200);
        expect(result.body).toHaveLength(2);
        expect(result.body.find((e) => e.id === withoutGroups.id)?.meta.groups).toBeNull();
        expect(
            result.body.find((e) => e.id === withGroups.id)?.meta.groups?.map((g) => g.id),
        ).toEqual([group.id]);
    });

    test('A user with write access to events of the current period cannot create an event outside that period', async () => {
        const period = await new RegistrationPeriodFactory({
            startDate: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
            endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        }).create();
        const organization = await new OrganizationFactory({ period }).create();
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({
                resources: new Map([
                    [
                        PermissionsResourceType.Events,
                        new Map([
                            [
                                PermissionsResourceKey.CurrentPeriod,
                                ResourcePermissions.create({
                                    level: PermissionLevel.Write,
                                }),
                            ],
                        ]),
                    ],
                ]),
            }),
        }).create();

        const body: Body = new PatchableArray();
        body.addPut(
            Event.create({
                organizationId: organization.id,
                typeId: (await new PlatformEventTypeFactory({}).create()).id,
                name: TranslatedString.create('outside period'),
                startDate: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000),
                endDate: new Date(Date.now() + 61 * 24 * 60 * 60 * 1000),
            }),
        );

        await expect(TestRequest.patch({ body, user, organization })).rejects.toThrow(
            STExpect.errorWithCode('permission_denied'),
        );
    });

    test('Write access to a deleted event does not allow creating a new event with the same id', async () => {
        const organization = await new OrganizationFactory({}).create();
        const deletedEvent = await new EventFactory({ organization }).create();
        await deletedEvent.delete();

        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({
                resources: new Map([
                    [
                        PermissionsResourceType.Events,
                        new Map([
                            [
                                deletedEvent.id,
                                ResourcePermissions.create({
                                    level: PermissionLevel.Write,
                                }),
                            ],
                        ]),
                    ],
                ]),
            }),
        }).create();

        const body: Body = new PatchableArray();
        body.addPut(
            Event.create({
                id: deletedEvent.id,
                organizationId: organization.id,
                typeId: (await new PlatformEventTypeFactory({}).create()).id,
                name: TranslatedString.create('test event'),
                startDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
                endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
            }),
        );

        await expect(TestRequest.patch({ body, user, organization })).rejects.toThrow(
            STExpect.errorWithCode('permission_denied'),
        );
    });

    test('A user with event write access for one group can only create events for that group', async () => {
        const organization = await new OrganizationFactory({}).create();
        const group = await new GroupFactory({ organization }).create();
        const otherGroup = await new GroupFactory({ organization }).create();
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({
                resources: new Map([
                    [
                        PermissionsResourceType.Groups,
                        new Map([
                            [
                                group.id,
                                ResourcePermissions.create({
                                    accessRights: [AccessRight.EventWrite],
                                }),
                            ],
                        ]),
                    ],
                ]),
            }),
        }).create();
        const typeId = (await new PlatformEventTypeFactory({}).create()).id;

        const createEvent = (groups: GroupModel[] | null) => {
            const body: Body = new PatchableArray();
            body.addPut(
                Event.create({
                    organizationId: organization.id,
                    typeId,
                    name: TranslatedString.create('test event'),
                    startDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
                    endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
                    meta: EventMeta.create({
                        groups:
                            groups?.map((g) =>
                                NamedObject.create({ id: g.id, name: g.settings.name.toString() }),
                            ) ?? null,
                    }),
                }),
            );
            return TestRequest.patch({ body, user, organization });
        };

        const result = await createEvent([group]);
        expect(result.status).toBe(200);
        expect(result.body[0].meta.groups?.map((g) => g.id)).toEqual([group.id]);

        await expect(createEvent(null)).rejects.toThrow(
            STExpect.errorWithCode('permission_denied'),
        );

        await expect(createEvent([otherGroup])).rejects.toThrow(
            STExpect.errorWithCode('permission_denied'),
        );

        await expect(createEvent([group, otherGroup])).rejects.toThrow(
            STExpect.errorWithCode('permission_denied'),
        );
    });

    describe('hasFutureEvents recomputation', () => {
        // A global event (organizationId === null) counts towards every organization,
        // so make sure leftover events from other tests don't influence these assertions.
        beforeEach(async () => {
            await Database.delete('DELETE FROM `events`');
        });

        test('Creating a future event sets hasFutureEvents to true on the organization', async () => {
            const organization = await new OrganizationFactory({}).create();
            organization.hasFutureEvents = false;
            await organization.save();

            const user = await new UserFactory({
                organization,
                permissions: minimumUserPermissions,
            }).create();

            const body: Body = new PatchableArray();
            body.addPut(
                Event.create({
                    organizationId: organization.id,
                    typeId: (await new PlatformEventTypeFactory({}).create()).id,
                    name: TranslatedString.create('test event'),
                    startDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
                    endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
                }),
            );

            const result = await TestRequest.patch({ body, user, organization });
            expect(result.status).toBe(200);

            const updated = await Organization.getByID(organization.id, true);
            expect(updated.hasFutureEvents).toBe(true);
        });

        test('Creating an event that already ended does not set hasFutureEvents to true', async () => {
            const organization = await new OrganizationFactory({}).create();
            organization.hasFutureEvents = false;
            await organization.save();

            const user = await new UserFactory({
                organization,
                permissions: minimumUserPermissions,
            }).create();

            const body: Body = new PatchableArray();
            // Ended well before the future-events cutoff (~2 months ago), so it should not count.
            body.addPut(
                Event.create({
                    organizationId: organization.id,
                    typeId: (await new PlatformEventTypeFactory({}).create()).id,
                    name: TranslatedString.create('test event'),
                    startDate: new Date(Date.now() - 100 * 24 * 60 * 60 * 1000),
                    endDate: new Date(Date.now() - 90 * 24 * 60 * 60 * 1000),
                }),
            );

            const result = await TestRequest.patch({ body, user, organization });
            expect(result.status).toBe(200);

            const updated = await Organization.getByID(organization.id, true);
            expect(updated.hasFutureEvents).toBe(false);
        });
    });

    test('A normal user with write access cannot create a global event', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();

        const body: Body = new PatchableArray();
        const newEvent = Event.create({
            organizationId: null,
            typeId: (await new PlatformEventTypeFactory({}).create()).id,
            name: TranslatedString.create('test event'),
            startDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
            endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        });
        body.addPut(newEvent);

        await expect(TestRequest.patch({ body, user, organization })).rejects.toThrow(
            STExpect.simpleError({ code: 'permission_denied' }),
        );
    });

    test('A normal user with write access cannot make an event global', async () => {
        const organization = await new OrganizationFactory({}).create();

        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();

        const startDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
        const endDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

        const body: Body = new PatchableArray();

        const eventToPatch = await new EventFactory({
            organization,
            typeId: (
                await new PlatformEventTypeFactory({
                    maximum: 5,
                }).create()
            ).id,
            name: 'test event',
            startDate,
            endDate,
        }).create();

        body.addPatch(
            Event.patch({
                id: eventToPatch.id,
                organizationId: null,
            }),
        );

        await expect(TestRequest.patch({ body, user, organization })).rejects.toThrow(
            STExpect.simpleError({ code: 'permission_denied' }),
        );
    });

    test('An admin can create a global event', async () => {
        const organization = await new OrganizationFactory({}).create();

        const body: Body = new PatchableArray();
        const newEvent = Event.create({
            organizationId: null,
            typeId: (await new PlatformEventTypeFactory({}).create()).id,
            name: TranslatedString.create('test event'),
            startDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
            endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        });
        body.addPut(newEvent);

        const result = await TestRequest.patch({ body, user: admin, organization });
        expect(result.status).toBe(200);
        expect(result.body).toHaveLength(1);
        expect(result.body[0]).toMatchObject({
            organizationId: newEvent.organizationId,
            typeId: newEvent.typeId,
            name: newEvent.name,
        });
    });

    test('A platform user with only write access to events of the current period can create a global event in that period', async () => {
        const platform = await Platform.getForEditing();
        const originalPeriodId = platform.periodId;
        const period = await new RegistrationPeriodFactory({
            startDate: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
            endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        }).create();
        platform.periodId = period.id;
        await platform.save();

        try {
            const user = await new UserFactory({
                globalPermissions: Permissions.create({
                    resources: new Map([
                        [
                            PermissionsResourceType.Events,
                            new Map([
                                [
                                    PermissionsResourceKey.CurrentPeriod,
                                    ResourcePermissions.create({
                                        level: PermissionLevel.Write,
                                    }),
                                ],
                            ]),
                        ],
                    ]),
                }),
            }).create();
            const typeId = (await new PlatformEventTypeFactory({}).create()).id;

            const createEvent = (startDate: Date) => {
                const body: Body = new PatchableArray();
                body.addPut(
                    Event.create({
                        organizationId: null,
                        typeId,
                        name: TranslatedString.create('global event'),
                        startDate,
                        endDate: new Date(startDate.getTime() + 2 * 24 * 60 * 60 * 1000),
                    }),
                );
                return TestRequest.patch({ body, user });
            };

            const result = await createEvent(new Date(Date.now() + 5 * 24 * 60 * 60 * 1000));
            expect(result.status).toBe(200);
            expect(result.body[0].organizationId).toBeNull();
            expect(result.body[0].meta.organizationTagIds).toBeNull();

            await expect(
                createEvent(new Date(Date.now() + 60 * 24 * 60 * 60 * 1000)),
            ).rejects.toThrow(STExpect.errorWithCode('permission_denied'));
        } finally {
            platform.periodId = originalPeriodId;
            await platform.save();
        }
    });

    // userMode platform: the period is resolved from the event start date without looking at the
    // organization, so it can land in a period this organization never started.
    test('Cannot create a group for an event in a platform period the organization has not started', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        const startedPeriod = await new RegistrationPeriodFactory({
            startDate: new Date('2000-01-01'),
            endDate: new Date('2001-01-01'),
        }).create();

        await new OrganizationRegistrationPeriodFactory({
            period: startedPeriod,
            organization,
        }).create();

        organization.periodId = startedPeriod.id;
        await organization.save();

        await new RegistrationPeriodFactory({
            startDate: new Date('2001-01-01'),
            endDate: new Date('2002-01-01'),
        }).create();

        const event = await new EventFactory({
            organization,
            name: 'test event',
            startDate: new Date('2001-02-10'),
            endDate: new Date('2001-02-12'),
            typeId: (await new PlatformEventTypeFactory({}).create()).id,
        }).create();

        const body: Body = new PatchableArray();
        body.addPatch(
            Event.patch({
                id: event.id,
                group: Group.create({
                    settings: GroupSettings.create({
                        name: TranslatedString.create('Naam'),
                    }),
                }),
            }),
        );

        await expect(TestRequest.patch({ body, user, organization })).rejects.toThrow(
            STExpect.simpleError({
                code: 'missing_organization_period',
            }),
        );

        const updatedEvent = await EventModel.getByID(event.id);
        expect(updatedEvent!.groupId).toBeNull();
    });

    describe('userMode organization', () => {
        beforeEach(async () => {
            TestUtils.setEnvironment('userMode', 'organization');
        });

        test('Cannot create group for event in non-default period as non-full admin', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: minimumUserPermissions,
            }).create();

            const period1 = await new RegistrationPeriodFactory({
                startDate: new Date('2000-01-01'),
                endDate: new Date('2001-01-01'),
                organization,
            }).create();

            await new OrganizationRegistrationPeriodFactory({
                period: period1,
                organization,
            }).create();

            const period2 = await new RegistrationPeriodFactory({
                startDate: new Date('2001-01-01'),
                endDate: new Date('2002-01-01'),
                organization,
            }).create();

            await new OrganizationRegistrationPeriodFactory({
                period: period2,
                organization,
            }).create();

            organization.periodId = period2.id;
            await organization.save();

            const event = await new EventFactory({
                organization,
                name: 'test event',
                startDate: new Date('2000-02-10'),
                endDate: new Date('2000-02-12'),
                typeId: OrganizationEventType.DEFAULT_ID,
            }).create();

            const body: Body = new PatchableArray();
            const newEvent = Event.patch({
                id: event.id,
                group: Group.create({
                    settings: GroupSettings.create({
                        name: TranslatedString.create('Naam'),
                        description: TranslatedString.create('Inschrijvingsgroep'),
                    }),
                }),
            });
            body.addPatch(newEvent);

            await expect(TestRequest.patch({ body, user, organization })).rejects.toThrow(
                STExpect.simpleError({
                    code: 'permission_denied',
                }),
            );
        });

        test('Can create group for event in non-default period as full admin', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const period1 = await new RegistrationPeriodFactory({
                startDate: new Date('2000-01-01'),
                endDate: new Date('2001-01-01'),
                organization,
            }).create();

            await new OrganizationRegistrationPeriodFactory({
                period: period1,
                organization,
            }).create();

            const period2 = await new RegistrationPeriodFactory({
                startDate: new Date('2001-01-01'),
                endDate: new Date('2002-01-01'),
                organization,
            }).create();

            await new OrganizationRegistrationPeriodFactory({
                period: period2,
                organization,
            }).create();

            organization.periodId = period2.id;
            await organization.save();

            const event = await new EventFactory({
                organization,
                name: 'test event',
                startDate: new Date('2000-02-10'),
                endDate: new Date('2000-02-12'),
                typeId: OrganizationEventType.DEFAULT_ID,
            }).create();

            const body: Body = new PatchableArray();
            const newEvent = Event.patch({
                id: event.id,
                group: Group.create({
                    settings: GroupSettings.create({
                        name: TranslatedString.create('Naam'),
                        description: TranslatedString.create('Inschrijvingsgroep'),
                    }),
                }),
            });
            body.addPatch(newEvent);

            const result = await TestRequest.patch({ body, user, organization });
            expect(result.status).toBe(200);
            expect(result.body).toHaveLength(1);
            expect(result.body[0].group).toBeDefined();
            expect(result.body[0].group!.settings.name).toEqual(
                TranslatedString.create('test event'),
            );
            expect(result.body[0].group!.settings.description).toEqual(
                TranslatedString.create('Inschrijvingsgroep'),
            );
            expect(result.body[0].group!.periodId).toEqual(period1.id);
            expect(result.body[0].group!.organizationId).toEqual(organization.id);
            expect(result.body[0].group!.type).toEqual(GroupType.EventRegistration);
        });

        test('Can create group for event in default period as non-full admin', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: minimumUserPermissions,
            }).create();

            const period1 = await new RegistrationPeriodFactory({
                startDate: new Date('2000-01-01'),
                endDate: new Date('2001-01-01'),
                organization,
            }).create();

            await new OrganizationRegistrationPeriodFactory({
                period: period1,
                organization,
            }).create();

            const period2 = await new RegistrationPeriodFactory({
                startDate: new Date('2001-01-01'),
                endDate: new Date('2002-01-01'),
                organization,
            }).create();

            await new OrganizationRegistrationPeriodFactory({
                period: period2,
                organization,
            }).create();

            organization.periodId = period2.id;
            await organization.save();

            const event = await new EventFactory({
                organization,
                name: 'test event',
                startDate: new Date('2001-02-10'),
                endDate: new Date('2001-02-12'),
                typeId: OrganizationEventType.DEFAULT_ID,
            }).create();

            const body: Body = new PatchableArray();
            const newEvent = Event.patch({
                id: event.id,
                group: Group.create({
                    settings: GroupSettings.create({
                        name: TranslatedString.create('Naam'),
                        description: TranslatedString.create('Inschrijvingsgroep'),
                    }),
                }),
            });
            body.addPatch(newEvent);

            const result = await TestRequest.patch({ body, user, organization });
            expect(result.status).toBe(200);
            expect(result.body).toHaveLength(1);
            expect(result.body[0].group).toBeDefined();
            expect(result.body[0].group!.settings.name).toEqual(
                TranslatedString.create('test event'),
            );
            expect(result.body[0].group!.settings.description).toEqual(
                TranslatedString.create('Inschrijvingsgroep'),
            );
            expect(result.body[0].group!.periodId).toEqual(period2.id);
            expect(result.body[0].group!.organizationId).toEqual(organization.id);
            expect(result.body[0].group!.type).toEqual(GroupType.EventRegistration);
        });

        test('Changing an event startDate will move the registration period of the corresponding group', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.Full,
                }), // full permissions are required, otherwise you'll get a permission error
            }).create();

            const period1 = await new RegistrationPeriodFactory({
                startDate: new Date('2000-01-01'),
                endDate: new Date('2001-01-01'),
                organization,
            }).create();

            await new OrganizationRegistrationPeriodFactory({
                period: period1,
                organization,
            }).create();

            const period2 = await new RegistrationPeriodFactory({
                startDate: new Date('2001-01-01'),
                endDate: new Date('2002-01-01'),
                organization,
            }).create();

            await new OrganizationRegistrationPeriodFactory({
                period: period2,
                organization,
            }).create();

            const event = await new EventFactory({
                organization,
                name: 'test event',
                startDate: new Date('2000-02-10'),
                endDate: new Date('2000-02-12'),
                typeId: OrganizationEventType.DEFAULT_ID,
            }).create();

            async function part1() {
                const body: Body = new PatchableArray();
                const newEvent = Event.patch({
                    id: event.id,
                    group: Group.create({
                        settings: GroupSettings.create({
                            name: TranslatedString.create('Naam'),
                            description: TranslatedString.create('Inschrijvingsgroep'),
                        }),
                    }),
                });
                body.addPatch(newEvent);

                const result = await TestRequest.patch({ body, user, organization });
                expect(result.status).toBe(200);
                expect(result.body).toHaveLength(1);
                expect(result.body[0].group).toBeDefined();
                expect(result.body[0].group!.settings.name).toEqual(
                    TranslatedString.create('test event'),
                );
                expect(result.body[0].group!.settings.description).toEqual(
                    TranslatedString.create('Inschrijvingsgroep'),
                );
                expect(result.body[0].group!.periodId).toEqual(period1.id);
                expect(result.body[0].group!.organizationId).toEqual(organization.id);
                expect(result.body[0].group!.type).toEqual(GroupType.EventRegistration);
            }
            await part1();

            // Now alter start date
            async function part2() {
                const body: Body = new PatchableArray();
                const newEvent = Event.patch({
                    id: event.id,
                    startDate: new Date('2001-02-10'),
                    endDate: new Date('2001-02-12'),
                });
                body.addPatch(newEvent);

                const result = await TestRequest.patch({ body, user, organization });
                expect(result.status).toBe(200);
                expect(result.body).toHaveLength(1);
                expect(result.body[0].group).toBeDefined();
                expect(result.body[0].group!.periodId).toEqual(period2.id);
            }
            await part2();
        });

        test('Cannot create a group for an event in a period the organization has not started', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const period1 = await new RegistrationPeriodFactory({
                startDate: new Date('2000-01-01'),
                endDate: new Date('2001-01-01'),
                organization,
            }).create();

            // No OrganizationRegistrationPeriod for period1: the organization never started it

            const period2 = await new RegistrationPeriodFactory({
                startDate: new Date('2001-01-01'),
                endDate: new Date('2002-01-01'),
                organization,
            }).create();

            await new OrganizationRegistrationPeriodFactory({
                period: period2,
                organization,
            }).create();

            organization.periodId = period2.id;
            await organization.save();

            const event = await new EventFactory({
                organization,
                name: 'test event',
                startDate: new Date('2000-02-10'),
                endDate: new Date('2000-02-12'),
                typeId: OrganizationEventType.DEFAULT_ID,
            }).create();

            const body: Body = new PatchableArray();
            body.addPatch(
                Event.patch({
                    id: event.id,
                    group: Group.create({
                        settings: GroupSettings.create({
                            name: TranslatedString.create('Naam'),
                        }),
                    }),
                }),
            );

            await expect(TestRequest.patch({ body, user, organization })).rejects.toThrow(
                STExpect.simpleError({
                    code: 'missing_organization_period',
                }),
            );

            const updatedEvent = await EventModel.getByID(event.id);
            expect(updatedEvent!.groupId).toBeNull();
        });

        test('Cannot move an event to a period the organization has not started', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const period1 = await new RegistrationPeriodFactory({
                startDate: new Date('2000-01-01'),
                endDate: new Date('2001-01-01'),
                organization,
            }).create();

            await new OrganizationRegistrationPeriodFactory({
                period: period1,
                organization,
            }).create();

            const period2 = await new RegistrationPeriodFactory({
                startDate: new Date('2001-01-01'),
                endDate: new Date('2002-01-01'),
                organization,
            }).create();

            // No OrganizationRegistrationPeriod for period2: the organization never started it

            organization.periodId = period1.id;
            await organization.save();

            const event = await new EventFactory({
                organization,
                name: 'test event',
                startDate: new Date('2000-02-10'),
                endDate: new Date('2000-02-12'),
                typeId: OrganizationEventType.DEFAULT_ID,
            }).create();

            const createBody: Body = new PatchableArray();
            createBody.addPatch(
                Event.patch({
                    id: event.id,
                    group: Group.create({
                        settings: GroupSettings.create({
                            name: TranslatedString.create('Naam'),
                        }),
                    }),
                }),
            );

            const created = await TestRequest.patch({ body: createBody, user, organization });
            expect(created.body[0].group!.periodId).toEqual(period1.id);

            const moveBody: Body = new PatchableArray();
            moveBody.addPatch(
                Event.patch({
                    id: event.id,
                    startDate: new Date('2001-02-10'),
                    endDate: new Date('2001-02-12'),
                }),
            );

            await expect(TestRequest.patch({ body: moveBody, user, organization })).rejects.toThrow(
                STExpect.simpleError({
                    code: 'missing_organization_period',
                    field: 'startDate',
                }),
            );

            const group = await GroupModel.getByID(created.body[0].group!.id);
            expect(group!.periodId).toEqual(period1.id);

            // The event is only saved after its group moved along, so the new dates are not stored
            const updatedEvent = await EventModel.getByID(event.id);
            expect(updatedEvent!.startDate).toEqual(new Date('2000-02-10'));
        });

        test('Cannot move an event with registrations to a date without a period', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const period = await new RegistrationPeriodFactory({
                startDate: new Date('2000-01-01'),
                endDate: new Date('2001-01-01'),
                organization,
            }).create();

            await new OrganizationRegistrationPeriodFactory({
                period,
                organization,
            }).create();

            organization.periodId = period.id;
            await organization.save();

            const event = await new EventFactory({
                organization,
                name: 'test event',
                startDate: new Date('2000-02-10'),
                endDate: new Date('2000-02-12'),
                typeId: OrganizationEventType.DEFAULT_ID,
            }).create();

            const createBody: Body = new PatchableArray();
            createBody.addPatch(
                Event.patch({
                    id: event.id,
                    group: Group.create({
                        settings: GroupSettings.create({
                            name: TranslatedString.create('Naam'),
                        }),
                    }),
                }),
            );

            const created = await TestRequest.patch({ body: createBody, user, organization });
            expect(created.body[0].group!.periodId).toEqual(period.id);

            // No registration period covers 2005
            const moveBody: Body = new PatchableArray();
            moveBody.addPatch(
                Event.patch({
                    id: event.id,
                    startDate: new Date('2005-02-10'),
                    endDate: new Date('2005-02-12'),
                }),
            );

            await expect(TestRequest.patch({ body: moveBody, user, organization })).rejects.toThrow(
                STExpect.simpleError({
                    code: 'invalid_period',
                    field: 'startDate',
                }),
            );

            const group = await GroupModel.getByID(created.body[0].group!.id);
            expect(group!.periodId).toEqual(period.id);

            const updatedEvent = await EventModel.getByID(event.id);
            expect(updatedEvent!.startDate).toEqual(new Date('2000-02-10'));
        });

        test('A normal user with write access cannot create a global event', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: minimumUserPermissions,
            }).create();

            const body: Body = new PatchableArray();
            const newEvent = Event.create({
                organizationId: null,
                typeId: OrganizationEventType.DEFAULT_ID,
                name: TranslatedString.create('test event'),
                startDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
                endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
            });
            body.addPut(newEvent);

            await expect(TestRequest.patch({ body, user, organization })).rejects.toThrow(
                STExpect.simpleError({ code: 'permission_denied' }),
            );
        });

        test('A normal user with write access cannot make an event global', async () => {
            const organization = await new OrganizationFactory({}).create();

            const user = await new UserFactory({
                organization,
                permissions: minimumUserPermissions,
            }).create();

            const startDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
            const endDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

            const body: Body = new PatchableArray();

            const eventToPatch = await new EventFactory({
                organization,
                typeId: (
                    await new PlatformEventTypeFactory({
                        maximum: 5,
                    }).create()
                ).id,
                name: 'test event',
                startDate,
                endDate,
            }).create();

            body.addPatch(
                Event.patch({
                    id: eventToPatch.id,
                    organizationId: null,
                }),
            );

            await expect(TestRequest.patch({ body, user, organization })).rejects.toThrow(
                STExpect.simpleError({ code: 'permission_denied' }),
            );
        });
    });

    describe('description html', () => {
        const sanitizedHtml = '<p>Welkom</p><p>klik</p>';

        test('The description of a new event is stored sanitized', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: minimumUserPermissions,
            }).create();

            const body: Body = new PatchableArray();
            body.addPut(
                Event.create({
                    organizationId: organization.id,
                    typeId: (await new PlatformEventTypeFactory({}).create()).id,
                    name: TranslatedString.create('test event'),
                    startDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
                    endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
                    meta: EventMeta.create({
                        description: TranslatedRichText.create(
                            RichText.create({ html: maliciousHtml, text: 'Welkom klik' }),
                        ),
                    }),
                }),
            );

            const result = await TestRequest.patch({ body, user, organization });
            expect(result.status).toBe(200);
            expect(result.body[0].meta.description.html).toBe(sanitizedHtml);
            expect(result.body[0].meta.description.text).toBe('Welkom klik');

            const stored = await EventModel.getByID(result.body[0].id);
            expect(stored!.meta.description.html).toBe(sanitizedHtml);
        });

        test('A patched description is stored sanitized', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: minimumUserPermissions,
            }).create();
            const event = await new EventFactory({ organization }).create();

            const body: Body = new PatchableArray();
            body.addPatch(
                Event.patch({
                    id: event.id,
                    meta: EventMeta.patch({
                        description: TranslatedRichText.create(
                            RichText.create({ html: maliciousHtml, text: 'Welkom klik' }),
                        ),
                    }),
                }),
            );

            const result = await TestRequest.patch({ body, user, organization });
            expect(result.status).toBe(200);
            expect(result.body[0].meta.description.html).toBe(sanitizedHtml);

            const stored = await EventModel.getByID(event.id);
            expect(stored!.meta.description.html).toBe(sanitizedHtml);
        });

        test('A description written by the editor is stored unchanged', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: minimumUserPermissions,
            }).create();
            const event = await new EventFactory({ organization }).create();
            const html =
                '<h2>Titel</h2><p class="warning-box">Opgelet</p><p><strong>Vet</strong> en <a target="_blank" rel="noopener noreferrer nofollow" href="https://www.stamhoofd.be">een link</a></p><ul><li><p>Een</p></li></ul>';

            const body: Body = new PatchableArray();
            body.addPatch(
                Event.patch({
                    id: event.id,
                    meta: EventMeta.patch({
                        description: TranslatedRichText.create(
                            RichText.create({ html, text: 'Titel' }),
                        ),
                    }),
                }),
            );

            const result = await TestRequest.patch({ body, user, organization });
            expect(result.body[0].meta.description.html).toBe(html);
        });
    });

    test('A patch without a description leaves a stored description untouched', async () => {
        const legacyHtml = '<p>Oud</p><img src="x" onerror="alert(1)"><div>tekst</div>';
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();
        const event = await new EventFactory({
            organization,
            meta: EventMeta.create({
                description: TranslatedRichText.create(
                    RichText.create({ html: legacyHtml, text: 'Oud' }),
                ),
            }),
        }).create();

        const body: Body = new PatchableArray();
        body.addPatch(
            Event.patch({
                id: event.id,
                name: TranslatedString.create('Nieuwe naam'),
                endDate: new Date(Date.now() + 9 * 24 * 60 * 60 * 1000),
                meta: EventMeta.patch({ visible: false }),
            }),
        );

        const result = await TestRequest.patch({ body, user, organization });
        expect(result.status).toBe(200);
        expect(result.body[0].name).toEqual(TranslatedString.create('Nieuwe naam'));

        const stored = await EventModel.getByID(event.id);
        expect(stored!.meta.description.html).toBe(legacyHtml);
    });

    test.each([
        [0, true],
        [365, true],
        [null, true],
        [-1, false],
        [366, false],
    ])('Members can answer until %s days before the start: %s', async (days, isValid) => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();
        const event = await new EventFactory({
            organization,
            meta: EventMeta.create({ attendanceDaysBefore: 3 }),
        }).create();
        const body: Body = new PatchableArray();
        body.addPatch(
            Event.patch({ id: event.id, meta: EventMeta.patch({ attendanceDaysBefore: days }) }),
        );

        const response = TestRequest.patch({ body, user, organization });
        if (isValid) {
            await response;
        } else {
            await expect(response).rejects.toThrow(
                STExpect.simpleError({ field: 'meta.attendanceDaysBefore' }),
            );
        }
        const stored = await EventModel.getByID(event.id);
        expect(stored!.meta.attendanceDaysBefore).toBe(isValid ? days : 3);
    });

    test('A patch of the description in one language is stored sanitized', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();
        const event = await new EventFactory({
            organization,
            meta: EventMeta.create({
                description: TranslatedRichText.create({
                    [Language.Dutch]: RichText.create({ html: '<p>Oud</p>', text: 'Oud' }),
                }),
            }),
        }).create();

        const body: Body = new PatchableArray();
        body.addPatch(
            Event.patch({
                id: event.id,
                meta: EventMeta.patch({
                    description: new TranslatedRichTextPatch({
                        [Language.French]: RichText.create({
                            html: maliciousHtml,
                            text: 'Welkom klik',
                        }),
                    }),
                }),
            }),
        );

        const result = await TestRequest.patch({ body, user, organization });
        expect(result.body[0].meta.description.get(Language.French).html).toBe(
            '<p>Welkom</p><p>klik</p>',
        );

        const stored = await EventModel.getByID(event.id);
        expect(stored!.meta.description.get(Language.French).html).toBe('<p>Welkom</p><p>klik</p>');
        expect(stored!.meta.description.get(Language.Dutch).html).toBe('<p>Oud</p>');
    });

    test('A patch of only the html from an API client on the previous version is refused', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();
        const event = await new EventFactory({
            organization,
            meta: EventMeta.create({
                description: TranslatedRichText.create(
                    RichText.create({ html: '<p>Oud</p>', text: 'Oud' }),
                ),
            }),
        }).create();
        const token = await SessionService.createSession(user);

        const description = { _isPatch: true, html: '<p>Welkom</p>' };
        const patch = { _isPatch: true, id: event.id, meta: { _isPatch: true, description } };
        const request = new Request({
            method: 'PATCH',
            url: baseUrl,
            host: organization.getApiHost(),
            version: versionBeforeTranslations,
            body: Promise.resolve(JSON.stringify([{ patch }])),
            headers: { authorization: 'Bearer ' + token.accessToken },
        });
        await expect(testServer.test(endpoint, request)).rejects.toThrow('send the full rich text');

        const stored = (await EventModel.getByID(event.id))!.meta.description;
        expect(stored.html).toBe('<p>Oud</p>');
    });

    test('A description that is too long or too complex is refused', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: minimumUserPermissions,
        }).create();
        const typeId = (await new PlatformEventTypeFactory({}).create()).id;

        // Every <p> makes the parser create all open <b> elements again
        let growing = '';
        for (let index = 0; index < 3000; index++) {
            growing += `<b a${index}><p>`;
        }

        for (const [html, message] of [
            [growing, 'Rich text has too many elements'],
            ['<p>' + 'a'.repeat(200_001) + '</p>', 'Rich text is too long'],
        ]) {
            const body: Body = new PatchableArray();
            body.addPut(
                Event.create({
                    organizationId: organization.id,
                    typeId,
                    name: TranslatedString.create('test event'),
                    startDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
                    endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
                    meta: EventMeta.create({
                        description: TranslatedRichText.create(RichText.create({ html })),
                    }),
                }),
            );

            await expect(TestRequest.patch({ body, user, organization })).rejects.toThrow(
                STExpect.simpleError({ code: 'invalid_field', message }),
            );
        }
    });

    test('The description of a new event is not parsed for a user without access', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({ organization }).create();

        const body: Body = new PatchableArray();
        body.addPut(
            Event.create({
                organizationId: organization.id,
                typeId: (await new PlatformEventTypeFactory({}).create()).id,
                name: TranslatedString.create('test event'),
                startDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
                endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
                meta: EventMeta.create({
                    description: TranslatedRichText.create(
                        RichText.create({ html: '<p>' + 'a'.repeat(200_001) + '</p>' }),
                    ),
                }),
            }),
        );

        await expect(TestRequest.patch({ body, user, organization })).rejects.toThrow(
            STExpect.errorWithCode('permission_denied'),
        );
    });

    describe('Access to linked groups', () => {
        const startDate = () => new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
        const endDate = () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

        async function getMembers(group: GroupModel, user: User, organization?: Organization) {
            const token = await SessionService.createSession(user);
            const response = await testServer.test(
                new GetMembersEndpoint(),
                Request.get({
                    path: '/members',
                    host: organization?.getApiHost() ?? '',
                    query: new LimitedFilteredRequest({
                        filter: { registrations: { $elemMatch: { groupId: group.id } } },
                        limit: 10,
                    }),
                    headers: { authorization: 'Bearer ' + token.accessToken },
                }),
            );
            return response.body.results.members;
        }

        async function initOrganization() {
            const periodOptions = {
                startDate: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
                endDate: new Date(Date.now() + 300 * 24 * 60 * 60 * 1000),
            };

            if (STAMHOOFD.userMode === 'organization') {
                const organization = await new OrganizationFactory({}).create();
                const period = await new RegistrationPeriodFactory({
                    ...periodOptions,
                    organization,
                }).create();
                organization.periodId = period.id;
                await organization.save();
                return { organization, period };
            }

            // Platform periods are shared by all tests: reuse the one that is used for the event dates
            const period =
                (await RegistrationPeriod.getByDate(startDate(), null)) ??
                (await new RegistrationPeriodFactory(periodOptions).create());
            return { organization: await new OrganizationFactory({ period }).create(), period };
        }

        /**
         * An organization with two age groups, and an admin who can only manage the events of the first one.
         */
        async function init(
            options: { level?: PermissionLevel; otherLevel?: PermissionLevel } = {},
        ) {
            const { organization, period } = await initOrganization();
            const ageGroup = await new GroupFactory({ organization, period }).create();
            const otherAgeGroup = await new GroupFactory({ organization, period }).create();
            const organizationPeriod = await new OrganizationRegistrationPeriodFactory({
                organization,
                period,
            }).create();
            organizationPeriod.settings.rootCategoryId = 'root';
            organizationPeriod.settings.categories = [
                GroupCategory.create({ id: 'root', groupIds: [ageGroup.id, otherAgeGroup.id] }),
            ];
            await organizationPeriod.save();

            const eventAdmin = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    resources: new Map([
                        [
                            PermissionsResourceType.Groups,
                            new Map([
                                [
                                    ageGroup.id,
                                    ResourcePermissions.create({
                                        level: options.level ?? PermissionLevel.None,
                                        accessRights: [AccessRight.EventWrite],
                                    }),
                                ],
                                [
                                    otherAgeGroup.id,
                                    ResourcePermissions.create({
                                        level: options.otherLevel ?? PermissionLevel.None,
                                    }),
                                ],
                            ]),
                        ],
                    ]),
                }),
            }).create();

            const typeId =
                STAMHOOFD.userMode === 'organization'
                    ? OrganizationEventType.DEFAULT_ID
                    : (await new PlatformEventTypeFactory({}).create()).id;
            const createFullAdmin = async () =>
                await new UserFactory({
                    organization,
                    permissions: Permissions.create({ level: PermissionLevel.Full }),
                }).create();
            const createGroup = async (type: GroupType) =>
                await new GroupFactory({ organization, period, type }).create();
            const metaFor = (group: GroupModel) =>
                EventMeta.create({
                    groups: [
                        NamedObject.create({ id: group.id, name: group.settings.name.toString() }),
                    ],
                });

            return {
                period,
                organization,
                organizationPeriod,
                ageGroup,
                otherAgeGroup,
                eventAdmin,
                typeId,
                metaFor,
                createFullAdmin,
                createGroup,
                createEvent: async (group?: GroupModel) =>
                    await new EventFactory({
                        organization,
                        typeId,
                        meta: metaFor(ageGroup),
                        group,
                    }).create(),
                newEventStruct: (group: Group) =>
                    Event.create({
                        organizationId: organization.id,
                        typeId,
                        name: TranslatedString.create('Own event'),
                        startDate: startDate(),
                        endDate: endDate(),
                        meta: metaFor(ageGroup),
                        group,
                    }),
            };
        }

        async function registerMember(group: GroupModel) {
            const member = await new MemberFactory({}).create();
            await new RegistrationFactory({ member, group }).create();
            return member;
        }

        /** The struct a client sends to refer to an existing group: everything except the id is untrusted */
        function forgedStruct(group: GroupModel, organization: Organization, type: GroupType) {
            return Group.create({
                id: group.id,
                organizationId: organization.id,
                type,
                settings: GroupSettings.create({ name: TranslatedString.create('Forged name') }),
            });
        }

        function patchGroupOf(
            event: EventModel,
            group: Group | AutoEncoderPatchType<Group> | null,
        ) {
            const body: Body = new PatchableArray();
            body.addPatch(Event.patch({ id: event.id, group }));
            return body;
        }

        function putEvent(event: Event) {
            const body: Body = new PatchableArray();
            body.addPut(event);
            return body;
        }

        async function expectUnchanged(before: GroupModel) {
            const after = (await GroupModel.getByID(before.id))!;
            expect(after.eventId).toBe(before.eventId);
            expect(after.type).toBe(before.type);
            expect(after.settings.name.toString()).toBe(before.settings.name.toString());
            expect(after.deletedAt).toEqual(before.deletedAt);
            expect(after.waitingListId).toBe(before.waitingListId);
            expect(after.settings.startDate).toEqual(before.settings.startDate);
            expect(after.settings.endDate).toEqual(before.settings.endDate);
            expect(after.settings.minAge).toBe(before.settings.minAge);
            expect(after.settings.maxAge).toBe(before.settings.maxAge);
            expect(after.settings.requireGroupIds).toEqual(before.settings.requireGroupIds);
            expect(after.settings.requireDefaultAgeGroupIds).toEqual(
                before.settings.requireDefaultAgeGroupIds,
            );
            expect(after.settings.requireOrganizationIds).toEqual(
                before.settings.requireOrganizationIds,
            );
            expect(after.settings.requireOrganizationTags).toEqual(
                before.settings.requireOrganizationTags,
            );
        }

        async function getRegistrationCount(group: GroupModel) {
            return (await Registration.select().where('groupId', group.id).fetch()).length;
        }

        describe('Linking the group of another event', () => {
            test('Is refused without access to that group', async () => {
                const { organization, period, otherAgeGroup, eventAdmin, metaFor, createEvent } =
                    await init();
                const otherGroup = await new GroupFactory({
                    organization,
                    period,
                    type: GroupType.EventRegistration,
                }).create();
                const otherEvent = await new EventFactory({
                    organization,
                    meta: metaFor(otherAgeGroup),
                    group: otherGroup,
                }).create();
                await registerMember(otherGroup);
                const event = await createEvent();

                await expect(getMembers(otherGroup, eventAdmin, organization)).rejects.toThrow(
                    STExpect.errorWithCode('permission_denied'),
                );
                await expect(
                    TestRequest.patch({
                        body: patchGroupOf(
                            event,
                            forgedStruct(otherGroup, organization, GroupType.EventRegistration),
                        ),
                        user: eventAdmin,
                        organization,
                    }),
                ).rejects.toThrow(STExpect.errorWithCode('permission_denied'));

                // Removing the group of the own event does not touch the group of the other event
                await TestRequest.patch({
                    body: patchGroupOf(event, null),
                    user: eventAdmin,
                    organization,
                });

                await expectUnchanged(otherGroup);
                expect(otherGroup.eventId).toBe(otherEvent.id);
                expect((await EventModel.getByID(otherEvent.id))!.groupId).toBe(otherGroup.id);
                expect((await EventModel.getByID(event.id))!.groupId).toBeNull();
                await expect(getMembers(otherGroup, eventAdmin, organization)).rejects.toThrow(
                    STExpect.errorWithCode('permission_denied'),
                );
            });

            test('Is refused with full access to that group', async () => {
                const { organization, period, createEvent } = await init();
                const fullAdmin = await new UserFactory({
                    organization,
                    permissions: Permissions.create({ level: PermissionLevel.Full }),
                }).create();
                const otherGroup = await new GroupFactory({
                    organization,
                    period,
                    type: GroupType.EventRegistration,
                }).create();
                const otherEvent = await createEvent(otherGroup);
                const event = await createEvent();
                const patch = patchGroupOf(
                    event,
                    forgedStruct(otherGroup, organization, GroupType.EventRegistration),
                );

                await expect(
                    TestRequest.patch({ body: patch, user: fullAdmin, organization }),
                ).rejects.toThrow(STExpect.errorWithCode('invalid_group'));
                await expectUnchanged(otherGroup);

                // Event groups that were last saved before the eventId column existed
                otherGroup.eventId = null;
                await otherGroup.save();
                await expect(
                    TestRequest.patch({ body: patch, user: fullAdmin, organization }),
                ).rejects.toThrow(STExpect.errorWithCode('invalid_group'));
                await expectUnchanged(otherGroup);
                expect((await EventModel.getByID(otherEvent.id))!.groupId).toBe(otherGroup.id);
            });

            test('Is refused for a national event and the group of an organization without access', async () => {
                const { organization, ageGroup, period, typeId } = await init();
                const { organization: otherOrganization, otherAgeGroup, metaFor } = await init();
                const otherGroup = await new GroupFactory({
                    organization: otherOrganization,
                    period,
                    type: GroupType.EventRegistration,
                }).create();
                await new EventFactory({
                    organization: otherOrganization,
                    typeId,
                    meta: metaFor(otherAgeGroup),
                    group: otherGroup,
                }).create();
                await registerMember(otherGroup);

                const nationalEvent = await new EventFactory({ typeId }).create();
                expect(nationalEvent.organizationId).toBeNull();

                // Can edit this national event, and events of one group in their own organization
                const user = await new UserFactory({
                    globalPermissions: Permissions.create({
                        resources: new Map([
                            [
                                PermissionsResourceType.Events,
                                new Map([
                                    [
                                        nationalEvent.id,
                                        ResourcePermissions.create({
                                            level: PermissionLevel.Write,
                                        }),
                                    ],
                                ]),
                            ],
                        ]),
                    }),
                }).create();
                user.permissions!.organizationPermissions.set(
                    organization.id,
                    Permissions.create({
                        resources: new Map([
                            [
                                PermissionsResourceType.Groups,
                                new Map([
                                    [
                                        ageGroup.id,
                                        ResourcePermissions.create({
                                            accessRights: [AccessRight.EventWrite],
                                        }),
                                    ],
                                ]),
                            ],
                        ]),
                    }),
                );
                await user.save();

                await expect(getMembers(otherGroup, user, organization)).rejects.toThrow(
                    STExpect.errorWithCode('permission_denied'),
                );
                await expect(
                    TestRequest.patch({
                        body: patchGroupOf(
                            nationalEvent,
                            // The organization of the request is not the one of the group
                            forgedStruct(otherGroup, organization, GroupType.EventRegistration),
                        ),
                        user,
                        organization,
                    }),
                ).rejects.toThrow(STExpect.errorWithCode('permission_denied'));

                await expectUnchanged(otherGroup);
                expect((await EventModel.getByID(nationalEvent.id))!.groupId).toBeNull();
                await expect(getMembers(otherGroup, user, organization)).rejects.toThrow(
                    STExpect.errorWithCode('permission_denied'),
                );
            });
        });

        describe('Two events that already point to the same group', () => {
            /** The group belongs to the event of the other age group, but the event of the event admin also points to it */
            async function initSharedGroup(hasEventId: boolean) {
                const base = await init();
                const { organization, otherAgeGroup, metaFor, createEvent, createGroup } = base;
                const group = await createGroup(GroupType.EventRegistration);
                const owner = await new EventFactory({
                    organization,
                    meta: metaFor(otherAgeGroup),
                    group,
                }).create();
                owner.createdAt = new Date(Date.now() - 24 * 60 * 60 * 1000);
                await owner.save();
                if (!hasEventId) {
                    group.eventId = null;
                    await group.save();
                }
                await registerMember(group);
                const event = await createEvent();
                event.groupId = group.id;
                await event.save();
                return { ...base, group, owner, event };
            }

            describe.each([
                ['with an event id', true],
                ['without an event id', false],
            ] as const)('%s', (_, hasEventId) => {
                test('Only the event of the group gives access, and only that event deletes the group', async () => {
                    const { organization, eventAdmin, group, owner, event } =
                        await initSharedGroup(hasEventId);

                    await expect(getMembers(group, eventAdmin, organization)).rejects.toThrow(
                        STExpect.errorWithCode('permission_denied'),
                    );

                    // Editing the event does not take over the group
                    for (const patch of [
                        Event.patch({ id: event.id, name: 'Renamed' }),
                        Event.patch({ id: event.id, endDate: event.endDate }),
                    ]) {
                        const body: Body = new PatchableArray();
                        body.addPatch(patch);
                        await TestRequest.patch({ body, user: eventAdmin, organization });
                        await expectUnchanged(group);
                        await expect(getMembers(group, eventAdmin, organization)).rejects.toThrow(
                            STExpect.errorWithCode('permission_denied'),
                        );
                    }

                    // Removing the group only unlinks it
                    await TestRequest.patch({
                        body: patchGroupOf(event, null),
                        user: eventAdmin,
                        organization,
                    });
                    expect((await EventModel.getByID(event.id))!.groupId).toBeNull();
                    await expectUnchanged(group);
                    expect((await EventModel.getByID(owner.id))!.groupId).toBe(group.id);
                });

                test('Deleting the other event keeps the group', async () => {
                    const { organization, eventAdmin, group, owner, event } =
                        await initSharedGroup(hasEventId);

                    const body: Body = new PatchableArray();
                    body.addDelete(event.id);
                    await TestRequest.patch({ body, user: eventAdmin, organization });

                    expect(await EventModel.getByID(event.id)).toBeUndefined();
                    await expectUnchanged(group);
                    expect((await EventModel.getByID(owner.id))!.groupId).toBe(group.id);
                });
            });

            test('The oldest event gives access when the group does not know its event', async () => {
                const { organization, period, otherAgeGroup, eventAdmin, metaFor, createEvent } =
                    await init();
                const group = await new GroupFactory({
                    organization,
                    period,
                    type: GroupType.EventRegistration,
                }).create();
                await registerMember(group);
                const oldest = await createEvent(group);
                oldest.createdAt = new Date(Date.now() - 24 * 60 * 60 * 1000);
                await oldest.save();
                const newest = await new EventFactory({
                    organization,
                    meta: metaFor(otherAgeGroup),
                }).create();
                newest.groupId = group.id;
                await newest.save();
                group.eventId = null;
                await group.save();

                expect(await getMembers(group, eventAdmin, organization)).toHaveLength(1);

                newest.createdAt = new Date(Date.now() - 48 * 60 * 60 * 1000);
                await newest.save();
                await expect(getMembers(group, eventAdmin, organization)).rejects.toThrow(
                    STExpect.errorWithCode('permission_denied'),
                );
            });
        });

        describe.each(['platform', 'organization'] as const)(
            'Converting a membership group to an event in userMode %s',
            (userMode) => {
                beforeEach(() => {
                    TestUtils.setEnvironment('userMode', userMode);
                });

                test.each([PermissionLevel.Read, PermissionLevel.Write])(
                    'Is refused with %s access to that group',
                    async (otherLevel) => {
                        const {
                            organization,
                            organizationPeriod,
                            otherAgeGroup,
                            eventAdmin,
                            newEventStruct,
                        } = await init({ otherLevel });
                        await registerMember(otherAgeGroup);
                        const event = newEventStruct(
                            forgedStruct(otherAgeGroup, organization, GroupType.EventRegistration),
                        );

                        await expect(
                            TestRequest.patch({
                                body: putEvent(event),
                                user: eventAdmin,
                                organization,
                            }),
                        ).rejects.toThrow(STExpect.errorWithCode('permission_denied'));

                        await expectUnchanged(otherAgeGroup);
                        expect(await EventModel.getByID(event.id)).toBeUndefined();
                        const periodAfter = await OrganizationRegistrationPeriod.getByID(
                            organizationPeriod.id,
                        );
                        expect(periodAfter!.settings.categories[0].groupIds).toContain(
                            otherAgeGroup.id,
                        );
                    },
                );

                test('Is refused when the group has a waiting list without access', async () => {
                    const { organization, period, ageGroup, eventAdmin, newEventStruct } =
                        await init({
                            level: PermissionLevel.Full,
                        });
                    const waitingList = await new GroupFactory({
                        organization,
                        period,
                        type: GroupType.WaitingList,
                    }).create();
                    ageGroup.waitingListId = waitingList.id;
                    await ageGroup.save();
                    await registerMember(waitingList);
                    await expect(getMembers(waitingList, eventAdmin, organization)).rejects.toThrow(
                        STExpect.errorWithCode('permission_denied'),
                    );

                    await expect(
                        TestRequest.patch({
                            body: putEvent(
                                newEventStruct(
                                    forgedStruct(ageGroup, organization, GroupType.Membership),
                                ),
                            ),
                            user: eventAdmin,
                            organization,
                        }),
                    ).rejects.toThrow(STExpect.errorWithCode('permission_denied'));

                    await expectUnchanged(ageGroup);
                    await expectUnchanged(waitingList);
                    await expect(getMembers(waitingList, eventAdmin, organization)).rejects.toThrow(
                        STExpect.errorWithCode('permission_denied'),
                    );
                });

                test('Works with full access to that group', async () => {
                    const {
                        organization,
                        organizationPeriod,
                        ageGroup,
                        eventAdmin,
                        newEventStruct,
                    } = await init({ level: PermissionLevel.Full });
                    const event = newEventStruct(
                        forgedStruct(ageGroup, organization, GroupType.Membership),
                    );
                    event.meta.groups = [NamedObject.create({ id: ageGroup.id, name: '' })];

                    const result = await TestRequest.patch({
                        body: putEvent(event),
                        user: eventAdmin,
                        organization,
                    });
                    expect(result.body[0].group?.id).toBe(ageGroup.id);

                    const groupAfter = (await GroupModel.getByID(ageGroup.id))!;
                    expect(groupAfter.type).toBe(GroupType.EventRegistration);
                    expect(groupAfter.eventId).toBe(event.id);
                    const periodAfter = await OrganizationRegistrationPeriod.getByID(
                        organizationPeriod.id,
                    );
                    expect(periodAfter!.settings.categories[0].groupIds).not.toContain(ageGroup.id);
                });

                test('Is refused when other groups use the same waiting list', async () => {
                    const {
                        organization,
                        ageGroup,
                        otherAgeGroup,
                        createFullAdmin,
                        createGroup,
                        newEventStruct,
                    } = await init();
                    const fullAdmin = await createFullAdmin();
                    const waitingList = await createGroup(GroupType.WaitingList);
                    ageGroup.waitingListId = waitingList.id;
                    await ageGroup.save();
                    otherAgeGroup.waitingListId = waitingList.id;
                    await otherAgeGroup.save();
                    const event = newEventStruct(
                        forgedStruct(ageGroup, organization, GroupType.Membership),
                    );
                    const body = putEvent(event);

                    await expect(
                        TestRequest.patch({ body, user: fullAdmin, organization }),
                    ).rejects.toThrow(STExpect.errorWithCode('shared_waiting_list'));
                    await expectUnchanged(ageGroup);
                    await expectUnchanged(waitingList);
                    expect(await EventModel.getByID(event.id)).toBeUndefined();

                    // Works when only this group uses the waiting list
                    otherAgeGroup.waitingListId = null;
                    await otherAgeGroup.save();
                    await TestRequest.patch({ body, user: fullAdmin, organization });
                    expect((await GroupModel.getByID(waitingList.id))!.eventId).toBe(event.id);
                });

                test('Changes nothing when linking the group fails halfway', async () => {
                    const { organization, ageGroup, createFullAdmin, createGroup, newEventStruct } =
                        await init();
                    const waitingList = await createGroup(GroupType.WaitingList);
                    ageGroup.waitingListId = waitingList.id;
                    await ageGroup.save();
                    await registerMember(ageGroup);
                    await registerMember(waitingList);
                    const event = newEventStruct(
                        forgedStruct(ageGroup, organization, GroupType.Membership),
                    );
                    const user = await createFullAdmin();

                    // Fails right after the waiting list was linked to the event
                    let failed = false;
                    const update = DatabaseInstance.prototype.update;
                    const spy = vi
                        .spyOn(DatabaseInstance.prototype, 'update')
                        .mockImplementation(async function (
                            this: DatabaseInstance,
                            ...args: Parameters<typeof update>
                        ) {
                            const result = await update.apply(this, args);
                            if (JSON.stringify(args).includes(waitingList.id)) {
                                failed = true;
                                throw new Error('Linking failed');
                            }
                            return result;
                        } as never);
                    try {
                        await expect(
                            TestRequest.patch({ body: putEvent(event), user, organization }),
                        ).rejects.toThrow('Linking failed');
                    } finally {
                        spy.mockRestore();
                    }
                    expect(failed).toBe(true);

                    expect(await EventModel.getByID(event.id)).toBeUndefined();
                    for (const group of [waitingList, ageGroup]) {
                        expect(await GroupModel.getByID(group.id)).toBeDefined();
                        await expectUnchanged(group);
                        expect(await getRegistrationCount(group)).toBe(1);
                    }
                });

                test('Is refused for a deleted group', async () => {
                    const { organization, ageGroup, createFullAdmin, newEventStruct } =
                        await init();
                    ageGroup.deletedAt = new Date(2024, 0, 1);
                    await ageGroup.save();

                    await expect(
                        TestRequest.patch({
                            body: putEvent(
                                newEventStruct(
                                    forgedStruct(ageGroup, organization, GroupType.Membership),
                                ),
                            ),
                            user: await createFullAdmin(),
                            organization,
                        }),
                    ).rejects.toThrow(STExpect.errorWithCode('invalid_group'));
                    await expectUnchanged(ageGroup);
                });
            },
        );

        describe('Waiting lists', () => {
            async function initWaitingList() {
                const base = await init({ level: PermissionLevel.Write });
                const eventGroup = await new GroupFactory({
                    organization: base.organization,
                    period: base.period,
                    type: GroupType.EventRegistration,
                }).create();
                const event = await base.createEvent(eventGroup);
                const waitingList = await new GroupFactory({
                    organization: base.organization,
                    period: base.period,
                    type: GroupType.WaitingList,
                }).create();
                await registerMember(waitingList);
                return { ...base, event, eventGroup, waitingList };
            }

            test('The waiting list of another group cannot be linked without access to it', async () => {
                const { organization, otherAgeGroup, eventAdmin, event, eventGroup, waitingList } =
                    await initWaitingList();
                otherAgeGroup.waitingListId = waitingList.id;
                await otherAgeGroup.save();

                await expect(getMembers(waitingList, eventAdmin, organization)).rejects.toThrow(
                    STExpect.errorWithCode('permission_denied'),
                );
                await expect(
                    TestRequest.patch({
                        body: patchGroupOf(
                            event,
                            Group.patch({
                                waitingList: forgedStruct(
                                    waitingList,
                                    organization,
                                    GroupType.WaitingList,
                                ),
                            }),
                        ),
                        user: eventAdmin,
                        organization,
                    }),
                ).rejects.toThrow(STExpect.errorWithCode('permission_denied'));

                await expectUnchanged(waitingList);
                expect((await GroupModel.getByID(eventGroup.id))!.waitingListId).toBeNull();
                await expect(getMembers(waitingList, eventAdmin, organization)).rejects.toThrow(
                    STExpect.errorWithCode('permission_denied'),
                );
            });

            test('A new event group cannot use a waiting list without access to it', async () => {
                const { organization, eventAdmin, createEvent, waitingList } =
                    await initWaitingList();
                const event = await createEvent();
                await expect(getMembers(waitingList, eventAdmin, organization)).rejects.toThrow(
                    STExpect.errorWithCode('permission_denied'),
                );

                await expect(
                    TestRequest.patch({
                        body: patchGroupOf(
                            event,
                            Group.create({
                                settings: GroupSettings.create({
                                    name: TranslatedString.create('Own group'),
                                }),
                                waitingList: forgedStruct(
                                    waitingList,
                                    organization,
                                    GroupType.WaitingList,
                                ),
                            }),
                        ),
                        user: eventAdmin,
                        organization,
                    }),
                ).rejects.toThrow(STExpect.errorWithCode('permission_denied'));

                await expectUnchanged(waitingList);
                expect((await EventModel.getByID(event.id))!.groupId).toBeNull();
                await expect(getMembers(waitingList, eventAdmin, organization)).rejects.toThrow(
                    STExpect.errorWithCode('permission_denied'),
                );
            });

            test('A group that is not a waiting list cannot be linked as one', async () => {
                const { organization, ageGroup, event } = await initWaitingList();
                const fullAdmin = await new UserFactory({
                    organization,
                    permissions: Permissions.create({ level: PermissionLevel.Full }),
                }).create();

                await expect(
                    TestRequest.patch({
                        body: patchGroupOf(
                            event,
                            Group.patch({
                                waitingList: forgedStruct(
                                    ageGroup,
                                    organization,
                                    GroupType.WaitingList,
                                ),
                            }),
                        ),
                        user: fullAdmin,
                        organization,
                    }),
                ).rejects.toThrow(STExpect.errorWithCode('invalid_field'));
                await expectUnchanged(ageGroup);
            });

            const linkWaitingList = (
                event: EventModel,
                waitingList: GroupModel | null,
                organization: Organization,
            ) =>
                patchGroupOf(
                    event,
                    Group.patch({
                        waitingList: waitingList
                            ? forgedStruct(waitingList, organization, GroupType.WaitingList)
                            : null,
                    }),
                );

            test('A removed waiting list can only be linked again with access to it', async () => {
                const {
                    organization,
                    eventAdmin,
                    event,
                    eventGroup,
                    waitingList,
                    createFullAdmin,
                } = await initWaitingList();
                eventGroup.waitingListId = waitingList.id;
                await eventGroup.save();
                await event.syncGroupRequirements(eventGroup);
                expect(await getMembers(waitingList, eventAdmin, organization)).toHaveLength(1);

                await TestRequest.patch({
                    body: linkWaitingList(event, null, organization),
                    user: eventAdmin,
                    organization,
                });
                expect((await GroupModel.getByID(eventGroup.id))!.waitingListId).toBeNull();
                // It stays with the activity, so it can be chosen again in its settings
                expect((await GroupModel.getByID(waitingList.id))!.eventId).toBe(event.id);

                await expect(
                    TestRequest.patch({
                        body: linkWaitingList(event, waitingList, organization),
                        user: eventAdmin,
                        organization,
                    }),
                ).rejects.toThrow(STExpect.errorWithCode('permission_denied'));
                await expect(getMembers(waitingList, eventAdmin, organization)).rejects.toThrow(
                    STExpect.errorWithCode('permission_denied'),
                );

                await TestRequest.patch({
                    body: linkWaitingList(event, waitingList, organization),
                    user: await createFullAdmin(),
                    organization,
                });
                expect((await GroupModel.getByID(eventGroup.id))!.waitingListId).toBe(
                    waitingList.id,
                );
                expect((await GroupModel.getByID(waitingList.id))!.eventId).toBe(event.id);
            });

            test('A removed waiting list that is still used by another group cannot be linked again without access to it', async () => {
                const { organization, otherAgeGroup, eventAdmin, event, eventGroup, waitingList } =
                    await initWaitingList();
                otherAgeGroup.waitingListId = waitingList.id;
                await otherAgeGroup.save();

                // An unlinked waiting list keeps its eventId
                waitingList.eventId = event.id;
                await waitingList.save();

                await expect(
                    TestRequest.patch({
                        body: linkWaitingList(event, waitingList, organization),
                        user: eventAdmin,
                        organization,
                    }),
                ).rejects.toThrow(STExpect.errorWithCode('permission_denied'));
                await expectUnchanged(waitingList);
                await expectUnchanged(eventGroup);
                await expect(getMembers(waitingList, eventAdmin, organization)).rejects.toThrow(
                    STExpect.errorWithCode('permission_denied'),
                );
            });

            test('A deleted waiting list cannot be linked', async () => {
                const { organization, event, eventGroup, waitingList, createFullAdmin } =
                    await initWaitingList();
                waitingList.deletedAt = new Date(2024, 0, 1);
                await waitingList.save();

                await expect(
                    TestRequest.patch({
                        body: linkWaitingList(event, waitingList, organization),
                        user: await createFullAdmin(),
                        organization,
                    }),
                ).rejects.toThrow(STExpect.errorWithCode('invalid_waiting_list'));
                await expectUnchanged(eventGroup);
            });

            test('Every event that uses a waiting list gives access to it, except for deleted groups', async () => {
                const {
                    organization,
                    ageGroup,
                    otherAgeGroup,
                    eventAdmin,
                    metaFor,
                    createGroup,
                    eventGroup,
                    waitingList,
                } = await initWaitingList();
                const otherEventAdmin = await new UserFactory({
                    organization,
                    permissions: Permissions.create({
                        resources: new Map([
                            [
                                PermissionsResourceType.Groups,
                                new Map([
                                    [
                                        otherAgeGroup.id,
                                        ResourcePermissions.create({
                                            accessRights: [AccessRight.EventWrite],
                                        }),
                                    ],
                                ]),
                            ],
                        ]),
                    }),
                }).create();
                const otherEventGroup = await createGroup(GroupType.EventRegistration);
                await new EventFactory({
                    organization,
                    meta: metaFor(otherAgeGroup),
                    group: otherEventGroup,
                }).create();
                for (const group of [ageGroup, eventGroup, otherEventGroup]) {
                    group.waitingListId = waitingList.id;
                    await group.save();
                }

                expect(await getMembers(waitingList, eventAdmin, organization)).toHaveLength(1);
                expect(await getMembers(waitingList, otherEventAdmin, organization)).toHaveLength(
                    1,
                );

                otherEventGroup.deletedAt = new Date();
                await otherEventGroup.save();
                expect(await getMembers(waitingList, eventAdmin, organization)).toHaveLength(1);
                await expect(
                    getMembers(waitingList, otherEventAdmin, organization),
                ).rejects.toThrow(STExpect.errorWithCode('permission_denied'));
            });

            test('Deleting an event keeps the waiting lists that are used by other groups or were unlinked', async () => {
                const {
                    organization,
                    ageGroup,
                    otherAgeGroup,
                    eventAdmin,
                    event,
                    eventGroup,
                    waitingList,
                    createGroup,
                } = await initWaitingList();
                const unlinked = await createGroup(GroupType.WaitingList);
                await registerMember(unlinked);
                unlinked.eventId = event.id;
                await unlinked.save();
                const usedElsewhere = await createGroup(GroupType.WaitingList);
                await registerMember(usedElsewhere);
                usedElsewhere.eventId = event.id;
                await usedElsewhere.save();
                otherAgeGroup.waitingListId = usedElsewhere.id;
                await otherAgeGroup.save();
                for (const group of [ageGroup, eventGroup]) {
                    group.waitingListId = waitingList.id;
                    await group.save();
                }
                await event.syncGroupRequirements(eventGroup);
                expect((await GroupModel.getByID(waitingList.id))!.eventId).toBe(event.id);

                const body: Body = new PatchableArray();
                body.addDelete(event.id);
                await TestRequest.patch({ body, user: eventAdmin, organization });

                expect(await EventModel.getByID(event.id)).toBeUndefined();
                for (const group of [waitingList, unlinked, usedElsewhere]) {
                    const after = await GroupModel.getByID(group.id);
                    expect(after).toBeDefined();
                    expect(after!.eventId).toBeNull();
                    expect(after!.deletedAt).toBeNull();
                    expect(await getRegistrationCount(group)).toBe(1);
                }
                expect((await GroupModel.getByID(ageGroup.id))!.waitingListId).toBe(waitingList.id);
            });

            describe('Saving and deleting an event at the same time', () => {
                /** Runs the callback before every query, so a test can pause a request right before that query */
                function beforeQuery(
                    method: 'select' | 'update' | 'delete',
                    callback: (query: string) => Promise<void> | void,
                ) {
                    const original = DatabaseInstance.prototype[method];
                    return vi
                        .spyOn(DatabaseInstance.prototype, method)
                        .mockImplementation(async function (
                            this: DatabaseInstance,
                            ...args: Parameters<typeof original>
                        ) {
                            await callback(String(args[0]));
                            return await original.apply(this, args);
                        } as never);
                }

                function createPause() {
                    let release!: () => void;
                    const released = new Promise<void>((resolve) => (release = resolve));
                    const pause = {
                        reached: false,
                        release,
                        wait: async () => {
                            pause.reached = true;
                            await released;
                        },
                    };
                    return pause;
                }

                /** The waiting list of the event is also used by an age group, so it has to survive */
                async function initSharedWaitingList() {
                    const { organization, ageGroup, eventAdmin, event, eventGroup, waitingList } =
                        await initWaitingList();
                    for (const group of [ageGroup, eventGroup]) {
                        group.waitingListId = waitingList.id;
                        await group.save();
                    }
                    await event.syncGroupRequirements(eventGroup);

                    const deleteBody: Body = new PatchableArray();
                    deleteBody.addDelete(event.id);
                    const saveBody: Body = new PatchableArray();
                    saveBody.addPatch(Event.patch({ id: event.id, name: 'Renamed' }));

                    // Resolves with the error, if any
                    const send = async (body: Body): Promise<unknown> => {
                        try {
                            await TestRequest.patch({ body, user: eventAdmin, organization });
                            return null;
                        } catch (e) {
                            return e;
                        }
                    };

                    return {
                        event,
                        deleteEvent: () => send(deleteBody),
                        saveEvent: () => send(saveBody),
                        expectWaitingListKept: async () => {
                            const after = await GroupModel.getByID(waitingList.id);
                            expect(after).toBeDefined();
                            expect(after!.eventId).toBeNull();
                            expect(await getRegistrationCount(waitingList)).toBe(1);
                        },
                    };
                }

                const waitUntil = async (condition: () => boolean) =>
                    await vi.waitFor(() => expect(condition()).toBe(true), { timeout: 5_000 });

                test('A save that started first does not link the waiting list to the deleted event', async () => {
                    const { event, deleteEvent, saveEvent, expectWaitingListKept } =
                        await initSharedWaitingList();
                    const savePause = createPause();
                    const deletePause = createPause();
                    let locks = 0;
                    const spies = [
                        beforeQuery('update', async (query) => {
                            if (query.includes('`events`') && !savePause.reached) {
                                await savePause.wait();
                            }
                        }),
                        beforeQuery('delete', async (query) => {
                            if (query.includes('`events`')) {
                                await deletePause.wait();
                            }
                        }),
                        beforeQuery('select', (query) => {
                            if (query.includes('FOR UPDATE')) {
                                locks++;
                            }
                        }),
                    ];

                    try {
                        const save = saveEvent();
                        await waitUntil(() => savePause.reached);
                        const deletion = deleteEvent();
                        // Either the deletion waits for the lock of the save, or it already unlinked the waiting list
                        await waitUntil(() => locks >= 2 || deletePause.reached);
                        savePause.release();
                        expect(await save).toBeNull();
                        deletePause.release();
                        expect(await deletion).toBeNull();
                    } finally {
                        savePause.release();
                        deletePause.release();
                        spies.forEach((spy) => spy.mockRestore());
                    }

                    expect(await EventModel.getByID(event.id)).toBeUndefined();
                    await expectWaitingListKept();
                });

                test('A save that started later fails because the event is gone', async () => {
                    const { deleteEvent, saveEvent, expectWaitingListKept } =
                        await initSharedWaitingList();
                    const deletePause = createPause();
                    let locks = 0;
                    let saveEnded = false;
                    const spies = [
                        beforeQuery('delete', async (query) => {
                            if (query.includes('`events`')) {
                                await deletePause.wait();
                            }
                        }),
                        beforeQuery('select', (query) => {
                            if (query.includes('FOR UPDATE')) {
                                locks++;
                            }
                        }),
                    ];

                    try {
                        const deletion = deleteEvent();
                        await waitUntil(() => deletePause.reached);
                        const save = saveEvent().finally(() => (saveEnded = true));
                        await waitUntil(() => locks >= 2 || saveEnded);
                        deletePause.release();
                        expect(await deletion).toBeNull();
                        expect(await save).toEqual(STExpect.errorWithCode('not_found'));
                    } finally {
                        deletePause.release();
                        spies.forEach((spy) => spy.mockRestore());
                    }

                    await expectWaitingListKept();
                });
            });

            test('Deleting an event deletes the waiting list that only its group uses', async () => {
                const { organization, eventAdmin, event, eventGroup, waitingList } =
                    await initWaitingList();
                eventGroup.waitingListId = waitingList.id;
                await eventGroup.save();
                await event.syncGroupRequirements(eventGroup);

                const body: Body = new PatchableArray();
                body.addDelete(event.id);
                await TestRequest.patch({ body, user: eventAdmin, organization });
                expect(await GroupModel.getByID(waitingList.id)).toBeUndefined();
            });
        });

        test('Replacing the group of an event by a refused group keeps the current group', async () => {
            const { organization, otherAgeGroup, eventAdmin, metaFor, createEvent, createGroup } =
                await init();
            const group = await createGroup(GroupType.EventRegistration);
            const event = await createEvent(group);
            await registerMember(group);
            const otherGroup = await createGroup(GroupType.EventRegistration);
            await new EventFactory({
                organization,
                meta: metaFor(otherAgeGroup),
                group: otherGroup,
            }).create();

            await expect(
                TestRequest.patch({
                    body: patchGroupOf(
                        event,
                        forgedStruct(otherGroup, organization, GroupType.EventRegistration),
                    ),
                    user: eventAdmin,
                    organization,
                }),
            ).rejects.toThrow(STExpect.errorWithCode('permission_denied'));

            await expectUnchanged(group);
            await expectUnchanged(otherGroup);
            expect((await EventModel.getByID(event.id))!.groupId).toBe(group.id);
            expect(await getMembers(group, eventAdmin, organization)).toHaveLength(1);
        });

        test('Sending the current group in another letter case keeps that group', async () => {
            const { organization, eventAdmin, createEvent, createGroup } = await init();
            const group = await createGroup(GroupType.EventRegistration);
            const event = await createEvent(group);
            const struct = forgedStruct(group, organization, GroupType.EventRegistration);
            struct.id = group.id.toUpperCase();

            await TestRequest.patch({
                body: patchGroupOf(event, struct),
                user: eventAdmin,
                organization,
            });

            await expectUnchanged(group);
            expect((await EventModel.getByID(event.id))!.groupId).toBe(group.id);
        });

        describe('A webshop that is refused', () => {
            const patchWithWebshop = (
                event: EventModel,
                group: Group | null,
                webshopId: string,
            ) => {
                const body: Body = new PatchableArray();
                body.addPatch(Event.patch({ id: event.id, group, webshopId }));
                return body;
            };
            const newGroup = () =>
                Group.create({
                    settings: GroupSettings.create({ name: TranslatedString.create('New group') }),
                });

            test.each([true, false])(
                'Does not create a group, and allows a retry (with a current group: %s)',
                async (hasGroup) => {
                    const { organization, eventAdmin, createEvent, createGroup } = await init();
                    const current = hasGroup
                        ? await createGroup(GroupType.EventRegistration)
                        : undefined;
                    const event = await createEvent(current);
                    const group = newGroup();

                    await expect(
                        TestRequest.patch({
                            body: patchWithWebshop(event, group, uuidv4()),
                            user: eventAdmin,
                            organization,
                        }),
                    ).rejects.toThrow(STExpect.errorWithCode('not_found'));
                    expect(await GroupModel.getByID(group.id)).toBeUndefined();
                    expect((await EventModel.getByID(event.id))!.groupId).toBe(current?.id ?? null);
                    if (current) {
                        await expectUnchanged(current);
                    }

                    await TestRequest.patch({
                        body: patchGroupOf(event, group),
                        user: eventAdmin,
                        organization,
                    });
                    expect((await EventModel.getByID(event.id))!.groupId).toBe(group.id);
                    expect((await GroupModel.getByID(group.id))!.eventId).toBe(event.id);
                },
            );

            test('Does not delete the group', async () => {
                const { organization, eventAdmin, createEvent, createGroup } = await init();
                const group = await createGroup(GroupType.EventRegistration);
                const event = await createEvent(group);
                const webshop = await new WebshopFactory({
                    organizationId: organization.id,
                }).create();

                await expect(
                    TestRequest.patch({
                        body: patchWithWebshop(event, null, webshop.id),
                        user: eventAdmin,
                        organization,
                    }),
                ).rejects.toThrow(STExpect.errorWithCode('permission_denied'));
                await expectUnchanged(group);
                expect((await EventModel.getByID(event.id))!.groupId).toBe(group.id);
            });
        });

        test('A new group is not created when saving the event fails', async () => {
            const { organization, eventAdmin, createEvent, createGroup } = await init();
            const current = await createGroup(GroupType.EventRegistration);
            const event = await createEvent(current);
            const group = Group.create({
                settings: GroupSettings.create({ name: TranslatedString.create('New group') }),
            });
            const save = EventModel.prototype.save;
            const spy = vi.spyOn(EventModel.prototype, 'save').mockImplementation(async function (
                this: EventModel,
                ...args: Parameters<typeof save>
            ) {
                if (this.groupId === group.id) {
                    throw new Error('Saving failed');
                }
                return await save.apply(this, args);
            });
            try {
                await expect(
                    TestRequest.patch({
                        body: patchGroupOf(event, group),
                        user: eventAdmin,
                        organization,
                    }),
                ).rejects.toThrow('Saving failed');
            } finally {
                spy.mockRestore();
            }

            expect(await GroupModel.getByID(group.id)).toBeUndefined();
            await expectUnchanged(current);
            expect((await EventModel.getByID(event.id))!.groupId).toBe(current.id);
        });

        test('A deleted event group cannot be linked', async () => {
            const { organization, createEvent, createGroup, createFullAdmin } = await init();
            const group = await createGroup(GroupType.EventRegistration);
            group.deletedAt = new Date(2024, 0, 1);
            await group.save();
            const event = await createEvent();

            await expect(
                TestRequest.patch({
                    body: patchGroupOf(
                        event,
                        forgedStruct(group, organization, GroupType.EventRegistration),
                    ),
                    user: await createFullAdmin(),
                    organization,
                }),
            ).rejects.toThrow(STExpect.errorWithCode('invalid_group'));
            await expectUnchanged(group);
        });

        test('A new group can be created for a national event', async () => {
            const { organization, typeId } = await init();
            const event = await new EventFactory({ typeId }).create();
            const group = Group.create({
                organizationId: organization.id,
                settings: GroupSettings.create({ name: TranslatedString.create('National') }),
            });

            await TestRequest.patch({ body: patchGroupOf(event, group), user: admin });

            const created = (await GroupModel.getByID(group.id))!;
            expect(created.organizationId).toBe(organization.id);
            expect(created.type).toBe(GroupType.EventRegistration);
            expect(created.eventId).toBe(event.id);
        });

        test('An event admin can create, replace and remove the group of their event', async () => {
            const { organization, eventAdmin, createEvent } = await init();
            const event = await createEvent();
            const newGroup = () =>
                Group.create({
                    settings: GroupSettings.create({ name: TranslatedString.create('Own group') }),
                });

            const first = newGroup();
            await TestRequest.patch({
                body: patchGroupOf(event, first),
                user: eventAdmin,
                organization,
            });
            expect((await GroupModel.getByID(first.id))!.eventId).toBe(event.id);

            const second = newGroup();
            await TestRequest.patch({
                body: patchGroupOf(event, second),
                user: eventAdmin,
                organization,
            });
            expect((await GroupModel.getByID(first.id))!.deletedAt).not.toBeNull();
            expect((await EventModel.getByID(event.id))!.groupId).toBe(second.id);

            await TestRequest.patch({
                body: patchGroupOf(event, null),
                user: eventAdmin,
                organization,
            });
            expect((await GroupModel.getByID(second.id))!.deletedAt).not.toBeNull();
            expect((await EventModel.getByID(event.id))!.groupId).toBeNull();
        });

        test('An admin with full access can link an event group that has no event', async () => {
            const { organization, period, ageGroup, createEvent } = await init();
            const group = await new GroupFactory({
                organization,
                period,
                type: GroupType.EventRegistration,
            }).create();
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    resources: new Map([
                        [
                            PermissionsResourceType.Groups,
                            new Map([
                                [
                                    ageGroup.id,
                                    ResourcePermissions.create({
                                        accessRights: [AccessRight.EventWrite],
                                    }),
                                ],
                                [
                                    group.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Full }),
                                ],
                            ]),
                        ],
                    ]),
                }),
            }).create();
            const event = await createEvent();

            await TestRequest.patch({
                body: patchGroupOf(
                    event,
                    forgedStruct(group, organization, GroupType.EventRegistration),
                ),
                user,
                organization,
            });
            expect((await EventModel.getByID(event.id))!.groupId).toBe(group.id);
            expect((await GroupModel.getByID(group.id))!.eventId).toBe(event.id);
        });
    });

    describe('Translated names', () => {
        test('A put stores every translation of the name', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: minimumUserPermissions,
            }).create();

            const name = new TranslatedString({ nl: 'Zomerkamp', en: 'Summer camp' });
            const body: Body = new PatchableArray();
            const newEvent = Event.create({
                organizationId: organization.id,
                typeId: (await new PlatformEventTypeFactory({}).create()).id,
                name,
                startDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
                endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
            });
            body.addPut(newEvent);

            const result = await TestRequest.patch({ body, user, organization });
            expect(result.status).toBe(200);
            expect(result.body).toHaveLength(1);
            expect(result.body[0].name).toEqual(name);

            const model = await EventModel.getByID(newEvent.id);
            expect(model!.name).toEqual(name);
        });

        test('A patch with a translation keeps the other languages', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: minimumUserPermissions,
            }).create();

            const event = await new EventFactory({
                organization,
                name: new TranslatedString({ nl: 'Zomerkamp', en: 'Summer camp' }),
            }).create();

            const body: Body = new PatchableArray();
            body.addPatch(
                Event.patch({
                    id: event.id,
                    name: TranslatedString.patch({ en: 'Camp', fr: "Camp d'été" }),
                }),
            );

            const result = await TestRequest.patch({ body, user, organization });
            expect(result.status).toBe(200);
            expect(result.body[0].name).toEqual(
                new TranslatedString({ nl: 'Zomerkamp', en: 'Camp', fr: "Camp d'été" }),
            );

            const model = await EventModel.getByID(event.id);
            expect(model!.name).toEqual(
                new TranslatedString({ nl: 'Zomerkamp', en: 'Camp', fr: "Camp d'été" }),
            );
        });

        test('A patch with a full name removes the languages that are not in it', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: minimumUserPermissions,
            }).create();

            const event = await new EventFactory({
                organization,
                name: new TranslatedString({
                    nl: 'Zomerkamp',
                    en: 'Summer camp',
                    fr: "Camp d'été",
                }),
            }).create();

            const name = new TranslatedString({ nl: 'Zomerkamp', en: 'Summer camp' });
            const body: Body = new PatchableArray();
            body.addPatch(Event.patch({ id: event.id, name }));

            const result = await TestRequest.patch({ body, user, organization });
            expect(result.status).toBe(200);
            expect(result.body[0].name).toEqual(name);

            const model = await EventModel.getByID(event.id);
            expect(model!.name).toEqual(name);
        });

        test('A patch with a plain string replaces the translations', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: minimumUserPermissions,
            }).create();

            const event = await new EventFactory({
                organization,
                name: new TranslatedString({ nl: 'Zomerkamp', en: 'Summer camp' }),
            }).create();

            const body: Body = new PatchableArray();
            body.addPatch(
                Event.patch({
                    id: event.id,
                    name: TranslatedString.create('Kamp'),
                }),
            );

            const result = await TestRequest.patch({ body, user, organization });
            expect(result.status).toBe(200);
            expect(result.body[0].name).toEqual(TranslatedString.create('Kamp'));
        });

        test('The translated name is synced to the registration group', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const period = await new RegistrationPeriodFactory({
                startDate: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
                endDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
            }).create();
            await new OrganizationRegistrationPeriodFactory({ organization, period }).create();
            const group = await new GroupFactory({
                organization,
                period,
                type: GroupType.EventRegistration,
            }).create();
            const event = await new EventFactory({ organization, group }).create();

            const name = new TranslatedString({ nl: 'Zomerkamp', en: 'Summer camp' });
            const body: Body = new PatchableArray();
            body.addPatch(
                Event.patch({
                    id: event.id,
                    name,
                }),
            );

            const result = await TestRequest.patch({ body, user, organization });
            expect(result.status).toBe(200);
            expect(result.body[0].group!.settings.name).toEqual(name);

            const groupModel = await GroupModel.getByID(group.id);
            expect(groupModel!.settings.name).toEqual(name);
        });

        test('A name with one translation that is too short is rejected', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: minimumUserPermissions,
            }).create();

            const body: Body = new PatchableArray();
            body.addPut(
                Event.create({
                    organizationId: organization.id,
                    typeId: (await new PlatformEventTypeFactory({}).create()).id,
                    name: new TranslatedString({ nl: 'Zomerkamp', en: 'C' }),
                    startDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
                    endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
                }),
            );

            await expect(TestRequest.patch({ body, user, organization })).rejects.toThrow(
                STExpect.simpleError({ code: 'invalid_field', field: 'name' }),
            );
        });

        test('A translated name that is too short is rejected', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: minimumUserPermissions,
            }).create();

            const body: Body = new PatchableArray();
            body.addPut(
                Event.create({
                    organizationId: organization.id,
                    typeId: (await new PlatformEventTypeFactory({}).create()).id,
                    name: new TranslatedString({ nl: 'K', en: 'C' }),
                    startDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
                    endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
                }),
            );

            await expect(TestRequest.patch({ body, user, organization })).rejects.toThrow(
                STExpect.simpleError({ code: 'invalid_field', field: 'name' }),
            );
        });
    });
});
