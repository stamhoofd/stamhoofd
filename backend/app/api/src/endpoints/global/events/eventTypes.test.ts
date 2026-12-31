import { PatchableArray } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/node-endpoints';
import type { Organization } from '@stamhoofd/models';
import {
    EventFactory,
    GroupFactory,
    MemberFactory,
    OrganizationFactory,
    OrganizationRegistrationPeriodFactory,
    Platform,
    PlatformEventTypeFactory,
    RegistrationPeriod,
    RegistrationPeriodFactory,
    User,
    UserFactory,
} from '@stamhoofd/models';
import { Attendance } from '@stamhoofd/models/models/Attendance.js';
import type { AutoEncoderPatchType, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import {
    Event,
    EventMeta,
    Group as GroupStruct,
    GroupSettings,
    GroupType,
    LimitedFilteredRequest,
    Organization as OrganizationStruct,
    OrganizationEventType,
    OrganizationMetaData,
    Permissions,
    ResourcePermissions,
    TranslatedString,
    UserPermissions,
} from '@stamhoofd/structures';
import { AttendanceAnswer } from '@stamhoofd/structures/attendance/Attendance.js';
import {
    EventTypeDefaults,
    PlatformEventTypeSettings,
} from '@stamhoofd/structures/attendance/EventTypeSettings.js';
import { CustomIcon } from '@stamhoofd/structures/files/CustomIcon.js';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { AdminPermissionChecker } from '../../../helpers/AdminPermissionChecker.js';
import { SessionService } from '../../../services/SessionService.js';
import { PatchOrganizationEndpoint } from '../../organization/dashboard/organization/PatchOrganizationEndpoint.js';
import { GetEventsEndpoint } from './GetEventsEndpoint.js';
import { PatchEventsEndpoint } from './PatchEventsEndpoint.js';

const day = 24 * 60 * 60 * 1000;

describe('Event types of an organization', () => {
    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'organization');
    });

    async function init(types = ['Repetitie', 'Bestuursvergadering']) {
        const organization = await new OrganizationFactory({}).create();
        const period = (await RegistrationPeriod.getByID(organization.periodId))!;
        period.startDate = new Date(Date.now() - 300 * day);
        period.endDate = new Date(Date.now() + 300 * day);
        await period.save();
        const eventTypes = types.map((name) => OrganizationEventType.create({ name }));
        organization.meta.eventTypes = eventTypes;
        await organization.save();
        return { organization, eventTypes };
    }

    async function createAdmin(
        organization: Organization,
        type: OrganizationEventType,
        level: PermissionLevel,
        accessRights: AccessRight[] = [],
    ) {
        return await new UserFactory({
            organization,
            permissions: Permissions.create({
                resources: new Map([
                    [
                        PermissionsResourceType.EventTypes,
                        new Map([[type.id, ResourcePermissions.create({ level, accessRights })]]),
                    ],
                ]),
            }),
        }).create();
    }

    const fullAdmin = (organization: Organization) =>
        new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

    async function patchEvents(
        body: PatchableArrayAutoEncoder<Event>,
        user: User,
        organization: Organization,
    ) {
        const token = await SessionService.createSession(user);
        const request = Request.patch({
            path: '/events',
            host: organization.getApiHost(),
            headers: { authorization: 'Bearer ' + token.accessToken },
            body,
        });
        return (await testServer.test(new PatchEventsEndpoint(), request)).body;
    }

    async function add(typeId: string, user: User, organization: Organization) {
        const body: PatchableArrayAutoEncoder<Event> = new PatchableArray();
        body.addPut(
            Event.create({
                organizationId: organization.id,
                name: new TranslatedString('Nieuwe activiteit'),
                typeId,
                startDate: new Date(Date.now() + day),
                endDate: new Date(Date.now() + 2 * day),
            }),
        );
        return await patchEvents(body, user, organization);
    }

    async function edit(
        patch: AutoEncoderPatchType<Event>,
        user: User,
        organization: Organization,
    ) {
        const body: PatchableArrayAutoEncoder<Event> = new PatchableArray();
        body.addPatch(patch);
        return await patchEvents(body, user, organization);
    }

    async function list(user: User, organization: Organization) {
        const token = await SessionService.createSession(user);
        const request = Request.get({
            path: '/events',
            host: organization.getApiHost(),
            query: new LimitedFilteredRequest({
                filter: { organizationId: organization.id },
                limit: 100,
            }),
            headers: { authorization: 'Bearer ' + token.accessToken },
        });
        return (await testServer.test(new GetEventsEndpoint(), request)).body.results;
    }

    async function patchMeta(
        meta: AutoEncoderPatchType<OrganizationMetaData>,
        organization: Organization,
    ) {
        const token = await SessionService.createSession(await fullAdmin(organization));
        const request = Request.patch({
            path: '/organization',
            host: organization.getApiHost(),
            headers: { authorization: 'Bearer ' + token.accessToken },
            body: OrganizationStruct.patch({ id: organization.id, meta }),
        });
        return (await testServer.test(new PatchOrganizationEndpoint(), request)).body;
    }

    test('Can use an own type, but not the type of another organization', async () => {
        const { organization, eventTypes } = await init();
        const other = await init();
        const user = await fullAdmin(organization);
        const [event] = await add(eventTypes[0].id, user, organization);
        expect(event.typeId).toBe(eventTypes[0].id);
        await expect(add(other.eventTypes[0].id, user, organization)).rejects.toThrow(
            'Invalid typeId',
        );
    });

    test('An event keeps a deleted type, but no other event can get it', async () => {
        const { organization, eventTypes } = await init();
        const user = await fullAdmin(organization);
        const [event] = await add(eventTypes[0].id, user, organization);
        const [other] = await add(eventTypes[1].id, user, organization);
        organization.meta.eventTypes = [eventTypes[1]];
        await organization.save();

        const [edited] = await edit(
            Event.patch({ id: event.id, name: 'Andere naam', typeId: eventTypes[0].id }),
            user,
            organization,
        );
        expect(edited.name.toString()).toBe('Andere naam');
        expect(edited.typeId).toBe(eventTypes[0].id);
        await expect(
            edit(Event.patch({ id: other.id, typeId: eventTypes[0].id }), user, organization),
        ).rejects.toThrow('Invalid typeId');
    });

    test('A new event can not get the default type once it is deleted', async () => {
        const { organization, eventTypes } = await init();
        const user = await fullAdmin(organization);
        organization.meta.eventTypes = [...eventTypes, OrganizationEventType.createDefault()];
        await organization.save();
        await add(OrganizationEventType.DEFAULT_ID, user, organization);

        organization.meta.eventTypes = eventTypes;
        await organization.save();
        await expect(add(OrganizationEventType.DEFAULT_ID, user, organization)).rejects.toThrow(
            'Invalid typeId',
        );
    });

    test('Access to a type only gives access to who registered in the current period', async () => {
        const { organization, eventTypes } = await init();
        const user = await createAdmin(organization, eventTypes[0], PermissionLevel.Full);
        const addGroup = async (periodId: string) => {
            const group = await new GroupFactory({
                organization,
                type: GroupType.EventRegistration,
            }).create();
            group.periodId = periodId;
            await group.save();
            await new EventFactory({ organization, typeId: eventTypes[0].id, group }).create();
            return group;
        };
        const previous = await new RegistrationPeriodFactory({ organization }).create();
        const old = await addGroup(previous.id);
        const current = await addGroup(organization.periodId);

        const auth = new AdminPermissionChecker(
            user,
            await Platform.getSharedPrivateStruct(),
            organization,
        );
        expect(await auth.canAccessGroup(current)).toBe(true);
        expect(await auth.canAccessGroup(old)).toBe(false);
    });

    test('Write access to a type can set up registrations for its events, only in a current period', async () => {
        const { organization, eventTypes } = await init();
        const user = await createAdmin(organization, eventTypes[0], PermissionLevel.Full);
        const previous = await new RegistrationPeriodFactory({
            organization,
            startDate: new Date(Date.now() - 600 * day),
            endDate: new Date(Date.now() - 301 * day),
        }).create();
        const current = (await RegistrationPeriod.getByID(organization.periodId))!;
        for (const period of [current, previous]) {
            await new OrganizationRegistrationPeriodFactory({ organization, period }).create();
        }
        const addGroup = async (daysAgo: number, periodId: string, admin = user) => {
            const startDate = new Date(Date.now() - daysAgo * day);
            const event = await new EventFactory({
                organization,
                typeId: eventTypes[0].id,
                startDate,
                endDate: startDate,
            }).create();
            const group = GroupStruct.create({
                organizationId: organization.id,
                periodId,
                type: GroupType.EventRegistration,
                settings: GroupSettings.create({ name: new TranslatedString('Inschrijvingen') }),
            });
            const [result] = await edit(Event.patch({ id: event.id, group }), admin, organization);
            return result.group?.type;
        };

        expect(await addGroup(-1, organization.periodId)).toBe(GroupType.EventRegistration);
        await expect(addGroup(400, previous.id)).rejects.toThrow(
            STExpect.simpleError({ code: 'permission_denied' }),
        );
        const reader = await createAdmin(organization, eventTypes[0], PermissionLevel.Read);
        await expect(addGroup(-1, organization.periodId, reader)).rejects.toThrow(
            STExpect.simpleError({ code: 'permission_denied' }),
        );
    });

    test('Access to a type can not be used to get access to an event of an earlier period', async () => {
        const { organization, eventTypes } = await init();
        const user = await createAdmin(organization, eventTypes[0], PermissionLevel.Write);
        const addEvent = async (daysAgo: number) =>
            await new EventFactory({
                organization,
                typeId: eventTypes[0].id,
                startDate: new Date(Date.now() - daysAgo * day),
                endDate: new Date(Date.now() - daysAgo * day + 1000),
            }).create();
        const auth = new AdminPermissionChecker(
            user,
            await Platform.getSharedPrivateStruct(),
            organization,
        );
        const canGrant = async (event: { id: string }) =>
            await auth.hasFullAccessForOrganizationResources(
                organization.id,
                new Map([
                    [
                        PermissionsResourceType.Events,
                        new Map([
                            [event.id, ResourcePermissions.create({ level: PermissionLevel.Full })],
                        ]),
                    ],
                ]),
            );
        expect(await canGrant(await addEvent(1))).toBe(true);
        const old = await addEvent(400);
        expect(await canGrant(old)).toBe(false);
        expect(await auth.canAccessEvent(old)).toBe(true);
    });

    test('Read access to a type shows its hidden events and nothing else', async () => {
        const { organization, eventTypes } = await init();
        const user = await createAdmin(organization, eventTypes[0], PermissionLevel.Read);
        const create = (typeId: string) =>
            new EventFactory({
                organization,
                typeId,
                meta: EventMeta.create({ visible: false }),
            }).create();
        const readable = await create(eventTypes[0].id);
        await create(eventTypes[1].id);

        expect((await list(user, organization)).map((e) => e.id)).toEqual([readable.id]);
        await expect(
            edit(Event.patch({ id: readable.id, name: 'Aangepast' }), user, organization),
        ).rejects.toThrow();
        await expect(add(eventTypes[0].id, user, organization)).rejects.toThrow();
    });

    test('Write access to a type can edit its events, but not add them', async () => {
        const { organization, eventTypes } = await init();
        const user = await createAdmin(organization, eventTypes[0], PermissionLevel.Write);
        const own = await new EventFactory({ organization, typeId: eventTypes[0].id }).create();
        const other = await new EventFactory({ organization, typeId: eventTypes[1].id }).create();

        const [edited] = await edit(
            Event.patch({ id: own.id, name: 'Aangepast' }),
            user,
            organization,
        );
        expect(edited.name.toString()).toBe('Aangepast');
        await expect(
            edit(Event.patch({ id: other.id, name: 'Aangepast' }), user, organization),
        ).rejects.toThrow();
        // Not by taking over an event of another type either
        await expect(
            edit(Event.patch({ id: other.id, typeId: eventTypes[0].id }), user, organization),
        ).rejects.toThrow();
        await expect(add(eventTypes[0].id, user, organization)).rejects.toThrow();
    });

    test('The right to create gives access to the created event, but not to another type', async () => {
        const { organization, eventTypes } = await init();
        const user = await createAdmin(organization, eventTypes[0], PermissionLevel.None, [
            AccessRight.EventWrite,
        ]);
        const other = await new EventFactory({ organization, typeId: eventTypes[0].id }).create();

        const [event] = await add(eventTypes[0].id, user, organization);
        const [edited] = await edit(
            Event.patch({ id: event.id, name: 'Aangepast' }),
            user,
            organization,
        );
        expect(edited.name.toString()).toBe('Aangepast');

        await expect(
            edit(Event.patch({ id: other.id, name: 'Aangepast' }), user, organization),
        ).rejects.toThrow();
        await expect(add(eventTypes[1].id, user, organization)).rejects.toThrow();
        // Creating a rehearsal and turning it into a board meeting is creating a board meeting
        await expect(
            edit(Event.patch({ id: event.id, typeId: eventTypes[1].id }), user, organization),
        ).rejects.toThrow();
    });

    test('Adding an event while signed in as someone else gives the administrator no access to it', async () => {
        const { organization, eventTypes } = await init();
        const colleague = await createAdmin(organization, eventTypes[0], PermissionLevel.None, [
            AccessRight.EventWrite,
        ]);
        const admin = await fullAdmin(organization);
        const session = await SessionService.createImpersonationSession(admin, colleague);
        const body: PatchableArrayAutoEncoder<Event> = new PatchableArray();
        body.addPut(
            Event.create({
                organizationId: organization.id,
                name: new TranslatedString('Repetitie'),
                typeId: eventTypes[0].id,
                startDate: new Date(Date.now() + day),
                endDate: new Date(Date.now() + 2 * day),
            }),
        );
        const request = Request.patch({
            path: '/events',
            host: organization.getApiHost(),
            headers: { authorization: 'Bearer ' + session.accessToken },
            body,
        });
        const response = await testServer.test(new PatchEventsEndpoint(), request);
        expect(response.body).toHaveLength(1);
        const { permissions } = (await User.getByID(admin.id))!;
        expect(permissions!.organizationPermissions.get(organization.id)!.resources.size).toBe(0);
    });

    test('Who gives an event a type they can only create, can still edit that event', async () => {
        const { organization, eventTypes } = await init();
        const [own, other] = eventTypes;
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({
                resources: new Map([
                    [
                        PermissionsResourceType.EventTypes,
                        new Map([
                            [own.id, ResourcePermissions.create({ level: PermissionLevel.Write })],
                            [
                                other.id,
                                ResourcePermissions.create({
                                    accessRights: [AccessRight.EventWrite],
                                }),
                            ],
                        ]),
                    ],
                ]),
            }),
        }).create();
        const event = await new EventFactory({ organization, typeId: own.id }).create();
        await edit(Event.patch({ id: event.id, typeId: other.id }), user, organization);
        const [edited] = await edit(
            Event.patch({ id: event.id, name: 'Aangepast' }),
            user,
            organization,
        );
        expect(edited.name.toString()).toBe('Aangepast');

        // Not for an event of before: that would give access to who registered back then
        const old = await new EventFactory({
            organization,
            typeId: own.id,
            startDate: new Date(Date.now() - 500 * day),
            endDate: new Date(Date.now() - 499 * day),
        }).create();
        await edit(Event.patch({ id: old.id, typeId: other.id }), user, organization);
        await expect(
            edit(Event.patch({ id: old.id, name: 'Aangepast' }), user, organization),
        ).rejects.toThrow();
    });

    describe('Moving an event to another organization', () => {
        async function initMove(accessRights: AccessRight[]) {
            TestUtils.setEnvironment('userMode', 'platform');
            const type = await new PlatformEventTypeFactory({}).create();
            const from = await new OrganizationFactory({}).create();
            const to = await new OrganizationFactory({}).create();
            const user = await new UserFactory({}).create();
            const resources = new Map([
                [
                    PermissionsResourceType.EventTypes,
                    new Map([
                        [
                            type.id,
                            ResourcePermissions.create({
                                level: PermissionLevel.Write,
                                accessRights,
                            }),
                        ],
                    ]),
                ],
            ]);
            user.permissions = UserPermissions.create({
                organizationPermissions: new Map([
                    [from.id, Permissions.create({ level: PermissionLevel.Full })],
                    [to.id, Permissions.create({ resources })],
                ]),
            });
            await user.save();
            const event = await new EventFactory({
                organization: from,
                typeId: type.id,
                startDate: new Date(Date.now() + day),
                endDate: new Date(Date.now() + 2 * day),
            }).create();
            const move = async () =>
                await edit(Event.patch({ id: event.id, organizationId: to.id }), user, from);
            return { from, to, event, move };
        }

        test('needs the right to create events there', async () => {
            const { move } = await initMove([]);
            await expect(move()).rejects.toThrow(
                STExpect.simpleError({ code: 'permission_denied' }),
            );
        });

        test('is possible with that right, but not once members answered', async () => {
            const { from, to, event, move } = await initMove([AccessRight.EventWrite]);
            const attendance = new Attendance();
            attendance.eventId = event.id;
            attendance.memberId = (await new MemberFactory({ organization: from }).create()).id;
            attendance.answer = AttendanceAnswer.Present;
            await attendance.save();
            await expect(move()).rejects.toThrow(STExpect.simpleError({ code: 'has_attendance' }));

            await attendance.delete();
            const [moved] = await move();
            expect(moved.organizationId).toBe(to.id);
        });
    });

    test('Validates the types in the settings', async () => {
        const { organization, eventTypes } = await init();
        const addType = (type: OrganizationEventType) => {
            const patch = OrganizationMetaData.patch({});
            patch.eventTypes.addPut(type);
            return patchMeta(patch, organization);
        };
        await addType(
            OrganizationEventType.create({
                name: 'Concert',
                icon: CustomIcon.create({ name: 'music' }),
                color: '#112233',
            }),
        );
        await expect(addType(OrganizationEventType.create({ name: ' ' }))).rejects.toThrow(
            'Invalid name',
        );
        await expect(addType(OrganizationEventType.create({ name: 'repetitie' }))).rejects.toThrow(
            'Duplicate name',
        );
        // Without letters of our alphabet
        await addType(OrganizationEventType.create({ name: '🎵' }));
        await addType(OrganizationEventType.create({ name: '🎄' }));
        await expect(addType(OrganizationEventType.create({ name: '🎄 ' }))).rejects.toThrow(
            'Duplicate name',
        );
        await expect(
            addType(OrganizationEventType.create({ name: 'A', color: 'red;background:url(x)' })),
        ).rejects.toThrow('Invalid icon or color');
        for (const icon of [
            CustomIcon.create({ name: 'music" onclick="alert(1)' }),
            CustomIcon.create({ svg: '<svg>' + ' '.repeat(100_000) + '</svg>' }),
        ]) {
            await expect(
                addType(OrganizationEventType.create({ name: 'A', icon })),
            ).rejects.toThrow('Invalid icon or color');
        }

        await expect(
            addType(
                OrganizationEventType.create({
                    name: 'A',
                    defaults: EventTypeDefaults.create({ attendanceDaysBefore: -1 }),
                }),
            ),
        ).rejects.toThrow('Invalid attendanceDaysBefore');

        const builtIn = OrganizationMetaData.patch({});
        builtIn.platformEventTypes.addPut(
            PlatformEventTypeSettings.create({ id: 'camp', color: 'red' }),
        );
        await expect(patchMeta(builtIn, organization)).rejects.toThrow('Invalid icon or color');

        const removeAll = OrganizationMetaData.patch({});
        const saved = (await patchMeta(OrganizationMetaData.patch({}), organization)).meta;
        for (const type of saved.eventTypes) {
            removeAll.eventTypes.addDelete(type.id);
        }
        expect(saved.eventTypes).toHaveLength(eventTypes.length + 3);
        await expect(patchMeta(removeAll, organization)).rejects.toThrow('At least one');
    });

    test('In a platform, an own type can not have the name of a built-in type', async () => {
        TestUtils.setEnvironment('userMode', 'platform');
        const builtIn = await new PlatformEventTypeFactory({}).create();
        const organization = await new OrganizationFactory({}).create();
        const user = await fullAdmin(organization);

        const patch = OrganizationMetaData.patch({});
        patch.eventTypes.addPut(OrganizationEventType.create({ name: builtIn.name.toUpperCase() }));
        await expect(patchMeta(patch, organization)).rejects.toThrow('Duplicate name');

        // The platform can add a type with a name that is already in use. That blocks no other settings.
        organization.meta.eventTypes = [OrganizationEventType.create({ name: builtIn.name })];
        await organization.save();
        const other = OrganizationMetaData.patch({ attendanceMaybe: false });
        expect((await patchMeta(other, organization)).meta.attendanceMaybe).toBe(false);
        // Nor changes of other types
        const another = OrganizationMetaData.patch({});
        another.eventTypes.addPut(OrganizationEventType.create({ name: 'Iets anders' }));
        expect((await patchMeta(another, organization)).meta.eventTypes).toHaveLength(2);
        const renamed = OrganizationMetaData.patch({});
        renamed.eventTypes.addPatch(
            OrganizationEventType.patch({
                id: organization.meta.eventTypes[0].id,
                name: builtIn.name + ' ',
                description: 'Nieuw',
            }),
        );
        await patchMeta(renamed, organization);
        organization.meta.eventTypes = [];
        await organization.save();

        const own = OrganizationEventType.create({ name: 'Eigen type ' + organization.id });
        const valid = OrganizationMetaData.patch({});
        valid.eventTypes.addPut(own);
        await patchMeta(valid, organization);
        expect((await add(own.id, user, organization))[0].typeId).toBe(own.id);
        expect((await add(builtIn.id, user, organization))[0].typeId).toBe(builtIn.id);
    });
});
