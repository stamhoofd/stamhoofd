import { QueueHandler } from '@stamhoofd/queues';
import { Request } from '@stamhoofd/node-endpoints';
import type { Group, Organization, User } from '@stamhoofd/models';
import {
    EventFactory,
    GroupFactory,
    Member,
    MemberFactory,
    OrganizationFactory,
    OrganizationTagFactory,
    Registration,
    RegistrationFactory,
    RegistrationPeriod,
    RegistrationPeriodFactory,
    UserFactory,
} from '@stamhoofd/models';
import { Attendance } from '@stamhoofd/models/models/Attendance.js';
import { MemberTrust } from '@stamhoofd/models/models/MemberTrust.js';
import type { MemberDetails, StamhoofdFilter } from '@stamhoofd/structures';
import type { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import {
    Parent,
    BooleanStatus,
    CountFilteredRequest,
    EventMeta,
    File,
    Image,
    GroupType,
    IDRegisterCart,
    IDRegisterCheckout,
    IDRegisterItem,
    LimitedFilteredRequest,
    NamedObject,
    OrganizationEventType,
    Permissions,
    ResourcePermissions,
    TranslatedString,
    Version,
    UserPermissions,
} from '@stamhoofd/structures';
import {
    AttendanceAnswer,
    AttendanceAnswerRequest,
    AttendanceChange,
    AttendanceChanges,
    AttendanceResult,
    AttendanceTotalsRequest,
    AttendeesVisibility,
    CompareAttendancesRequest,
} from '@stamhoofd/structures/attendance/Attendance.js';
import {
    MemberTrustReason,
    MemberTrustRequest,
    MemberTrustStatus,
} from '@stamhoofd/structures/attendance/MemberTrust.js';
import { IDDeleteRegisterItem } from '@stamhoofd/structures/members/checkout/DeleteRegisterItem.js';
import { ProfilePictureConsent } from '@stamhoofd/structures/members/ProfilePictureConsent.js';
import { profilePictureFeatureFlag } from '@stamhoofd/structures/helpers/profilePictureFeature.js';
import { attendanceFeatureFlag } from '@stamhoofd/structures/helpers/attendanceFeature.js';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { testServer } from '../../tests/helpers/TestServer.js';
import { AnswerEventAttendanceEndpoint } from '../endpoints/global/events/AnswerEventAttendanceEndpoint.js';
import { GetEventAttendancesEndpoint } from '../endpoints/global/events/GetEventAttendancesEndpoint.js';
import { GetMemberEventAttendanceEndpoint } from '../endpoints/global/events/GetMemberEventAttendanceEndpoint.js';
import { GetUserAttendancesEndpoint } from '../endpoints/global/events/GetUserAttendancesEndpoint.js';
import { PatchEventAttendancesEndpoint } from '../endpoints/global/events/PatchEventAttendancesEndpoint.js';
import { CompareAttendancesEndpoint } from '../endpoints/global/members/CompareAttendancesEndpoint.js';
import { GetAttendanceTotalsEndpoint } from '../endpoints/global/members/GetAttendanceTotalsEndpoint.js';
import { GetMemberAttendancesEndpoint } from '../endpoints/global/members/GetMemberAttendancesEndpoint.js';
import { GetMembersEndpoint } from '../endpoints/global/members/GetMembersEndpoint.js';
import { GetMemberTrustEndpoint } from '../endpoints/global/members/GetMemberTrustEndpoint.js';
import { PostMemberTrustEndpoint } from '../endpoints/global/members/PostMemberTrustEndpoint.js';
import { RegisterMembersEndpoint } from '../endpoints/global/registration/RegisterMembersEndpoint.js';
import { mergeTwoMembers } from '../helpers/MemberMerger.js';
import { AttendanceService } from './AttendanceService.js';
import { MemberTrustService } from './MemberTrustService.js';
import { SessionService } from './SessionService.js';

const day = 24 * 60 * 60 * 1000;

describe('AttendanceService', () => {
    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'organization');
    });

    async function init({ flag = true }: { flag?: boolean } = {}) {
        const organization = await new OrganizationFactory({}).create();
        const period = (await RegistrationPeriod.getByID(organization.periodId))!;
        period.startDate = new Date(Date.now() - 300 * day);
        period.endDate = new Date(Date.now() + 300 * day);
        await period.save();
        if (flag) {
            organization.privateMeta.featureFlags = [attendanceFeatureFlag];
            await organization.save();
        }
        const group = await createGroup(organization, 'Sopranen');
        const admin = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        return { organization, group, admin };
    }

    async function createGroup(organization: Organization, name: string) {
        return await new GroupFactory({ organization, name: new TranslatedString(name) }).create();
    }

    async function createMember(
        organization: Organization,
        group: Group | null,
        firstName: string,
        { registeredDaysAgo = 100, birthYear = 1990 } = {},
    ) {
        const user = await new UserFactory({ organization }).create();
        const member = await new MemberFactory({
            organization,
            user,
            firstName,
            lastName: 'Test',
            birthDay: { year: birthYear, month: 1, day: 1 },
        }).create();
        const registration = group
            ? await new RegistrationFactory({ member, group }).create()
            : null;
        if (registration) {
            registration.registeredAt = new Date(Date.now() - registeredDaysAgo * day);
            await registration.save();
        }
        return { user, member, registration };
    }

    /** What the member portal saves in the details of the member */
    async function setVisible({ id }: Member, value: boolean) {
        const member = (await Member.getByID(id))!;
        member.details.showInAttendances = BooleanStatus.create({ value });
        await member.save();
    }

    async function createEvent(
        organization: Organization,
        groups: Group[] | null,
        meta: Partial<EventMeta> = {},
        options: { startDate?: Date; endDate?: Date; group?: Group } = {},
    ) {
        return await new EventFactory({
            organization,
            typeId: OrganizationEventType.DEFAULT_ID,
            meta: EventMeta.create({
                attendanceEnabled: true,
                groups:
                    groups?.map((g) =>
                        NamedObject.create({ id: g.id, name: g.settings.name.toString() }),
                    ) ?? null,
                ...meta,
            }),
            ...options,
        }).create();
    }

    async function headers(user: User) {
        return {
            authorization: 'Bearer ' + (await SessionService.createSession(user)).accessToken,
        };
    }

    async function getForMember(eventId: string, user: User, organization: Organization) {
        const request = Request.get({
            path: `/events/${eventId}/attendance`,
            host: organization.getApiHost(),
            headers: await headers(user),
        });
        return (await testServer.test(new GetMemberEventAttendanceEndpoint(), request)).body;
    }

    async function answer(
        eventId: string,
        user: User,
        organization: Organization,
        body: AttendanceAnswerRequest,
    ) {
        const request = Request.post({
            path: `/events/${eventId}/attendance`,
            host: organization.getApiHost(),
            headers: await headers(user),
            body,
        });
        return (await testServer.test(new AnswerEventAttendanceEndpoint(), request)).body;
    }

    async function getList(eventId: string, user: User, organization: Organization) {
        const request = Request.get({
            path: `/organization/events/${eventId}/attendances`,
            host: organization.getApiHost(),
            headers: await headers(user),
        });
        return (await testServer.test(new GetEventAttendancesEndpoint(), request)).body;
    }

    async function change(
        eventId: string,
        user: User,
        organization: Organization,
        changes: AttendanceChange[],
        { recordEveryone = false } = {},
    ) {
        const request = Request.patch({
            path: `/organization/events/${eventId}/attendances`,
            host: organization.getApiHost(),
            headers: await headers(user),
            body: AttendanceChanges.create({ changes, recordEveryone }),
        });
        return (await testServer.test(new PatchEventAttendancesEndpoint(), request)).body;
    }

    async function getTrust(memberId: string, user: User, organization: Organization) {
        const request = Request.get({
            path: `/organization/members/${memberId}/trust`,
            host: organization.getApiHost(),
            headers: await headers(user),
        });
        return (await testServer.test(new GetMemberTrustEndpoint(), request)).body;
    }

    async function decideTrust(
        memberId: string,
        user: User,
        organization: Organization,
        trusted: boolean,
    ) {
        const request = Request.post({
            path: `/organization/members/${memberId}/trust`,
            host: organization.getApiHost(),
            headers: await headers(user),
            body: MemberTrustRequest.create({ trusted }),
        });
        return (await testServer.test(new PostMemberTrustEndpoint(), request)).body;
    }

    function permissions(
        type: PermissionsResourceType,
        id: string,
        level: PermissionLevel,
        accessRights: AccessRight[] = [],
    ) {
        return Permissions.create({
            resources: new Map([
                [type, new Map([[id, ResourcePermissions.create({ level, accessRights })]])],
            ]),
        });
    }

    /** Registers or unsubscribes a member through the checkout, as the member or as an administrator */
    async function checkout(
        user: User,
        organization: Organization,
        {
            memberId,
            group,
            replace = [],
            unsubscribe = [],
            asAdmin = true,
        }: {
            memberId: string;
            group?: Group;
            replace?: string[];
            unsubscribe?: string[];
            asAdmin?: boolean;
        },
    ) {
        const request = Request.post({
            path: '/members/register',
            host: organization.getApiHost(),
            headers: await headers(user),
            body: IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: group
                        ? [
                              IDRegisterItem.create({
                                  groupPrice: group.settings.prices[0],
                                  organizationId: organization.id,
                                  groupId: group.id,
                                  memberId,
                                  replaceRegistrationIds: replace,
                              }),
                          ]
                        : [],
                    deleteRegistrations: unsubscribe.map((registrationId) =>
                        IDDeleteRegisterItem.create({ registrationId }),
                    ),
                }),
                totalPrice: 0,
                asOrganizationId: asAdmin ? organization.id : null,
            }),
        });
        return (await testServer.test(new RegisterMembersEndpoint(), request)).body.registrations;
    }

    async function getMemberAttendances(memberId: string, user: User, organization: Organization) {
        const request = Request.get({
            path: `/organization/members/${memberId}/attendances`,
            host: organization.getApiHost(),
            headers: await headers(user),
        });
        return (await testServer.test(new GetMemberAttendancesEndpoint(), request)).body;
    }

    describe('Answers of members', () => {
        test('A member answers and sees the others, without their reasons or ids', async () => {
            const { organization, group } = await init();
            const amira = await createMember(organization, group, 'Amira');
            const bram = await createMember(organization, group, 'Bram');
            const event = await createEvent(organization, [group]);
            await setVisible(amira.member, true);
            await setVisible(bram.member, true);

            await answer(
                event.id,
                bram.user,
                organization,
                AttendanceAnswerRequest.create({
                    memberId: bram.member.id,
                    answer: AttendanceAnswer.Absent,
                    reason: 'Ziek thuis',
                }),
            );
            const response = await answer(
                event.id,
                amira.user,
                organization,
                AttendanceAnswerRequest.create({
                    memberId: amira.member.id,
                    answer: AttendanceAnswer.Present,
                }),
            );

            expect(response.visibility).toBe(AttendeesVisibility.Visible);
            expect(response.own).toEqual([
                expect.objectContaining({
                    memberId: amira.member.id,
                    answer: AttendanceAnswer.Present,
                }),
            ]);
            expect(response.attendees.map((a) => [a.name, a.answer])).toEqual([
                ['Amira', AttendanceAnswer.Present],
                ['Bram', AttendanceAnswer.Absent],
            ]);
            const encoded = JSON.stringify(response.encode({ version: Version }));
            expect(encoded).not.toContain('Ziek thuis');
            expect(encoded).not.toContain('Sopranen');
            expect(encoded).not.toContain(bram.member.id);
        });

        test('A member is anonymous until someone agrees, and other members never see a last name', async () => {
            const { organization, group } = await init();
            const amira = await createMember(organization, group, 'Amira');
            const bram = await createMember(organization, group, 'Bram');
            const event = await createEvent(organization, [group]);
            const answerAsBram = async () =>
                await answer(
                    event.id,
                    bram.user,
                    organization,
                    AttendanceAnswerRequest.create({
                        memberId: bram.member.id,
                        answer: AttendanceAnswer.Present,
                    }),
                );
            const getAsAmira = async () => {
                const response = await getForMember(event.id, amira.user, organization);
                expect(JSON.stringify(response.attendees)).not.toContain('Test');
                return [response.attendees.map((a) => a.name), response.anonymousAnswers];
            };

            expect((await answerAsBram()).own[0].showInAttendances).toBeNull();
            expect(await getAsAmira()).toEqual([[], [AttendanceAnswer.Present]]);

            await setVisible(bram.member, true);
            expect((await answerAsBram()).own[0].showInAttendances).toBe(true);
            expect(await getAsAmira()).toEqual([['Bram'], []]);

            const member = (await Member.getByID(bram.member.id))!;
            member.details.nickname = 'Bever';
            await member.save();
            expect(await getAsAmira()).toEqual([['Bever'], []]);

            await setVisible(bram.member, false);
            expect(await getAsAmira()).toEqual([[], [AttendanceAnswer.Present]]);
        });

        test('Other members only see the picture that the family agreed to', async () => {
            const { organization, group } = await init();
            const amira = await createMember(organization, group, 'Amira');
            const bram = await createMember(organization, group, 'Bram');
            const event = await createEvent(organization, [group]);
            await answer(
                event.id,
                bram.user,
                organization,
                AttendanceAnswerRequest.create({
                    memberId: bram.member.id,
                    answer: AttendanceAnswer.Present,
                }),
            );
            const picture = Image.create({
                source: new File({ id: 'a', server: 'https://example.com', path: 'a', size: 1 }),
            });
            const save = async (change: Partial<MemberDetails>) => {
                const member = (await Member.getByID(bram.member.id))!;
                Object.assign(member.details, change);
                await member.save();
                const { attendees } = await getForMember(event.id, amira.user, organization);
                const { own } = await getForMember(event.id, bram.user, organization);
                return {
                    seen: attendees.map((a) => a.picture?.id ?? null),
                    own: own[0].picture?.id ?? null,
                    asks: own[0].needsPictureConsent,
                };
            };
            const consent = (pictureId: string, value: boolean) => ({
                profilePictureConsent: ProfilePictureConsent.create({ pictureId, value }),
            });
            const { id } = picture;

            // Pictures are turned off
            const showInAttendances = BooleanStatus.create({ value: true });
            expect(
                await save({ profilePicture: picture, showInAttendances, ...consent(id, true) }),
            ).toEqual({ seen: [null], own: null, asks: false });

            organization.privateMeta.featureFlags.push(profilePictureFeatureFlag);
            await organization.save();
            expect(await save({})).toEqual({ seen: [id], own: id, asks: false });
            expect(await save(consent(id, false))).toEqual({ seen: [null], own: id, asks: false });
            expect(await save(consent('previous picture', true))).toEqual({
                seen: [null],
                own: id,
                asks: true,
            });
            expect(
                await save({ showInAttendances: BooleanStatus.create({ value: false }) }),
            ).toEqual({ seen: [], own: id, asks: false });
        });

        test('Members can not see who came once the event is over, administrators can', async () => {
            const { organization, group, admin } = await init();
            const amira = await createMember(organization, group, 'Amira');
            const bram = await createMember(organization, group, 'Bram');
            const event = await createEvent(organization, [group]);
            for (const { user, member } of [amira, bram]) {
                await setVisible(member, true);
                await answer(
                    event.id,
                    user,
                    organization,
                    AttendanceAnswerRequest.create({
                        memberId: member.id,
                        answer: AttendanceAnswer.Present,
                    }),
                );
            }

            event.startDate = new Date(Date.now() - 1000);
            event.endDate = new Date(Date.now() + day);
            await event.save();
            const during = await getForMember(event.id, amira.user, organization);
            expect(during.attendees.map((a) => a.name)).toEqual(['Amira', 'Bram']);

            event.endDate = new Date(Date.now() - 1);
            await event.save();
            const after = await getForMember(event.id, amira.user, organization);
            expect(after).toMatchObject({
                visibility: AttendeesVisibility.Hidden,
                attendees: [],
                anonymousAnswers: [],
                own: [{ memberId: amira.member.id, answer: AttendanceAnswer.Present }],
            });
            expect((await getList(event.id, admin, organization)).attendances).toHaveLength(2);
        });

        test('A member sees the own reason, but not what an administrator wrote', async () => {
            const { organization, group, admin } = await init();
            const { user, member } = await createMember(organization, group, 'Amira');
            const event = await createEvent(organization, [group]);
            const { own } = await answer(
                event.id,
                user,
                organization,
                AttendanceAnswerRequest.create({
                    memberId: member.id,
                    answer: AttendanceAnswer.Absent,
                    reason: 'Ziek',
                }),
            );
            expect(own[0].reason).toBe('Ziek');

            // Without a new reason, the reason stays the one of the member
            const excuse = { memberId: member.id, result: AttendanceResult.Excused };
            await change(event.id, admin, organization, [AttendanceChange.create(excuse)]);
            expect((await getForMember(event.id, user, organization)).own[0].reason).toBe('Ziek');

            await change(event.id, admin, organization, [
                AttendanceChange.create({ ...excuse, reason: 'Derde keer niet verwittigd' }),
            ]);
            const response = await getForMember(event.id, user, organization);
            expect(response.own[0].reason).toBeNull();
            expect(JSON.stringify(response.encode({ version: Version }))).not.toContain('Derde');
            expect((await getList(event.id, admin, organization)).attendances[0].reason).toBe(
                'Derde keer niet verwittigd',
            );

            // The member does not know about that reason, so another answer does not remove it
            for (const next of [AttendanceAnswer.Maybe, AttendanceAnswer.Present]) {
                await answer(
                    event.id,
                    user,
                    organization,
                    AttendanceAnswerRequest.create({
                        memberId: member.id,
                        answer: next,
                        reason: null,
                    }),
                );
                expect((await getList(event.id, admin, organization)).attendances[0].reason).toBe(
                    'Derde keer niet verwittigd',
                );
            }

            // A new reason of the member is never lost
            await answer(
                event.id,
                user,
                organization,
                AttendanceAnswerRequest.create({
                    memberId: member.id,
                    answer: AttendanceAnswer.Absent,
                    reason: 'Toch ziek',
                }),
            );
            expect((await getList(event.id, admin, organization)).attendances[0]).toMatchObject({
                result: AttendanceResult.Excused,
                reason: 'Toch ziek',
            });
        });

        test('A family always gets its members in the same order', async () => {
            const { organization, group } = await init();
            const user = await new UserFactory({ organization }).create();
            const names = ['Mats', 'Amira', 'Zoë', 'Lotte'];
            for (const firstName of names) {
                const member = await new MemberFactory({
                    organization,
                    user,
                    firstName,
                    lastName: 'Test',
                }).create();
                await new RegistrationFactory({ member, group }).create();
            }
            const event = await createEvent(organization, [group]);

            const { own } = await getForMember(event.id, user, organization);
            expect(own.map((o) => o.firstName)).toEqual(['Amira', 'Lotte', 'Mats', 'Zoë']);
        });

        test('A member of another group gets nothing and can not answer', async () => {
            const { organization, group } = await init();
            const other = await createGroup(organization, 'Alten');
            const amira = await createMember(organization, group, 'Amira');
            const outsider = await createMember(organization, other, 'Outsider');
            const event = await createEvent(organization, [group]);
            const request = AttendanceAnswerRequest.create({
                memberId: amira.member.id,
                answer: AttendanceAnswer.Present,
            });
            await answer(event.id, amira.user, organization, request);

            const response = await getForMember(event.id, outsider.user, organization);
            expect(response.own).toEqual([]);
            expect(response.attendees).toEqual([]);
            expect(response.canAnswer).toBe(false);

            // Not for an own member the event is not meant for, and not for the member of someone else
            for (const memberId of [outsider.member.id, amira.member.id]) {
                await expect(
                    answer(
                        event.id,
                        outsider.user,
                        organization,
                        AttendanceAnswerRequest.create({
                            memberId,
                            answer: AttendanceAnswer.Absent,
                        }),
                    ),
                ).rejects.toThrow('This event is not meant for this member');
            }
        });

        test('An event without groups is for everyone registered in the period, with the right age', async () => {
            const { organization, group } = await init();
            const adult = await createMember(organization, group, 'Adult');
            const year = new Date().getFullYear();
            const child = await createMember(organization, group, 'Child', { birthYear: year - 8 });
            const notRegistered = await createMember(organization, null, 'Nobody');
            const waiting = await createMember(
                organization,
                await new GroupFactory({ organization, type: GroupType.WaitingList }).create(),
                'Waiting',
            );
            const event = await createEvent(organization, null, { minAge: 16 });

            expect((await getForMember(event.id, adult.user, organization)).own).toHaveLength(1);
            for (const { user } of [child, notRegistered, waiting]) {
                expect((await getForMember(event.id, user, organization)).own).toHaveLength(0);
            }
        });

        test.each([
            { attendanceDaysBefore: 2, startsIn: 3, open: true },
            { attendanceDaysBefore: 2, startsIn: 1, open: false },
            { attendanceDaysBefore: 0, startsIn: -1, open: false },
            { attendanceDaysBefore: null, startsIn: -1, open: true },
            { attendanceDaysBefore: null, startsIn: -3, open: false },
        ])(
            'Members can only answer until the deadline, administrators always: %j',
            async ({ attendanceDaysBefore, startsIn, open }) => {
                const { organization, group, admin } = await init();
                const { user, member } = await createMember(organization, group, 'Amira');
                const event = await createEvent(
                    organization,
                    [group],
                    { attendanceDaysBefore },
                    {
                        startDate: new Date(Date.now() + startsIn * day),
                        endDate: new Date(Date.now() + (startsIn + 2) * day),
                    },
                );
                expect((await getForMember(event.id, user, organization)).canAnswer).toBe(open);
                const answered = answer(
                    event.id,
                    user,
                    organization,
                    AttendanceAnswerRequest.create({
                        memberId: member.id,
                        answer: AttendanceAnswer.Present,
                    }),
                );
                if (open) {
                    expect((await answered).own[0].answer).toBe(AttendanceAnswer.Present);
                } else {
                    await expect(answered).rejects.toThrow(
                        STExpect.simpleError({ code: 'answers_closed' }),
                    );
                }

                // The own answers in the list of events
                const request = Request.get({
                    path: '/user/attendances',
                    host: organization.getApiHost(),
                    headers: await headers(user),
                });
                const { body } = await testServer.test(new GetUserAttendancesEndpoint(), request);
                expect(body.map((a) => a.eventId)).toEqual(open || startsIn > 0 ? [event.id] : []);

                const changed = await change(event.id, admin, organization, [
                    AttendanceChange.create({
                        memberId: member.id,
                        answer: AttendanceAnswer.Absent,
                    }),
                ]);
                expect(changed.attendances[0].answer).toBe(AttendanceAnswer.Absent);
            },
        );

        test('An answer during the event does not change what an administrator recorded', async () => {
            const { organization, group, admin } = await init();
            const { user, member } = await createMember(organization, group, 'Amira');
            const event = await createEvent(
                organization,
                [group],
                { attendanceDaysBefore: null },
                { startDate: new Date(Date.now() - 1000), endDate: new Date(Date.now() + day) },
            );
            const memberId = member.id;
            const { Present, Absent } = AttendanceAnswer;
            for (const [recorded, answers] of [
                [{ result: AttendanceResult.Excused, reason: 'Belde af' }, [Present, Absent]],
                [{ result: AttendanceResult.Absent, reason: null }, [Absent]],
                [{ result: AttendanceResult.Present, reason: null }, [Absent]],
            ] as const) {
                await change(event.id, admin, organization, [
                    AttendanceChange.create({ memberId, ...recorded }),
                ]);
                for (const value of answers) {
                    const response = await answer(
                        event.id,
                        user,
                        organization,
                        AttendanceAnswerRequest.create({ memberId, answer: value }),
                    );
                    expect(response.own[0].answer).toBe(value);
                    const { attendances } = await getList(event.id, admin, organization);
                    expect(attendances[0]).toMatchObject({ answer: value, ...recorded });
                }
            }
        });

        test('A reason of the member stays with what was recorded, also when they come after all', async () => {
            const { organization, group, admin } = await init();
            const { user, member } = await createMember(organization, group, 'Amira');
            const bram = await createMember(organization, group, 'Bram');
            const event = await createEvent(
                organization,
                [group],
                { attendanceDaysBefore: null },
                { startDate: new Date(Date.now() - 1000), endDate: new Date(Date.now() + day) },
            );
            const respond = async (value: AttendanceAnswer, reason?: string) =>
                (
                    await answer(
                        event.id,
                        user,
                        organization,
                        AttendanceAnswerRequest.create({
                            memberId: member.id,
                            answer: value,
                            reason,
                        }),
                    )
                ).own[0];
            await respond(AttendanceAnswer.Absent, 'Ziek');
            await change(
                event.id,
                admin,
                organization,
                [
                    AttendanceChange.create({
                        memberId: bram.member.id,
                        result: AttendanceResult.Present,
                    }),
                ],
                { recordEveryone: true },
            );

            // Not next to “Je komt” in the member portal
            expect((await respond(AttendanceAnswer.Present)).reason).toBeNull();
            const { attendances } = await getList(event.id, admin, organization);
            expect(attendances.find((a) => a.id === member.id)).toMatchObject({
                answer: AttendanceAnswer.Present,
                result: AttendanceResult.Excused,
                reason: 'Ziek',
            });
        });

        test('Can not answer once the event started, or maybe when that is disabled', async () => {
            const { organization, group } = await init();
            const { user, member } = await createMember(organization, group, 'Amira');
            const started = await createEvent(
                organization,
                [group],
                {},
                { startDate: new Date(Date.now() - 1000), endDate: new Date(Date.now() + day) },
            );
            expect((await getForMember(started.id, user, organization)).canAnswer).toBe(false);
            await expect(
                answer(
                    started.id,
                    user,
                    organization,
                    AttendanceAnswerRequest.create({
                        memberId: member.id,
                        answer: AttendanceAnswer.Present,
                    }),
                ),
            ).rejects.toThrow('Members can not answer for this event now');

            organization.meta.attendanceMaybe = false;
            await organization.save();
            const event = await createEvent(organization, [group]);
            await expect(
                answer(
                    event.id,
                    user,
                    organization,
                    AttendanceAnswerRequest.create({
                        memberId: member.id,
                        answer: AttendanceAnswer.Maybe,
                    }),
                ),
            ).rejects.toThrow('Maybe is disabled');
        });

        test.each([
            ['the feature flag is off', { flag: false }, {}],
            ['attendance is off', {}, { attendanceEnabled: false }],
            ['members can not answer', {}, { attendanceByMembers: false }],
            ['the event is hidden', {}, { visible: false }],
        ])('Members find nothing when %s', async (_, options, meta) => {
            const { organization, group } = await init(options);
            const { user } = await createMember(organization, group, 'Amira');
            const event = await createEvent(organization, [group], meta);
            await expect(getForMember(event.id, user, organization)).rejects.toThrow();

            const request = Request.get({
                path: '/user/attendances',
                host: organization.getApiHost(),
                headers: await headers(user),
            });
            const response = await testServer.test(new GetUserAttendancesEndpoint(), request);
            expect(response.body).toEqual([]);
        });

        test.each([
            ['an adult with an own address', 1990, 'own', [], true],
            ['an adult who shares the address of a parent', 1990, 'own', ['own'], false],
            [
                'a minor whose parents have another address',
                2012,
                'own',
                ['parent@example.com'],
                true,
            ],
            ['a minor without the address of a parent', 2012, 'own', [], false],
            ['a minor of a parent', 2012, 'child@example.com', ['own'], false],
            ['an adult with another address', 1990, 'child@example.com', [], false],
            ['an adult without an address', 1990, null, [], true],
        ])(
            'Only says you to the member: %s',
            async (_, birthYear, memberEmail, parentEmails, expected) => {
                const { organization, group } = await init();
                const { user, member } = await createMember(organization, group, 'Lotte', {
                    birthYear,
                });
                const toEmail = (email: string | null) => (email === 'own' ? user.email : email);
                member.details.email = toEmail(memberEmail);
                member.details.parents = parentEmails.map((email) =>
                    Parent.create({ firstName: 'An', email: toEmail(email) }),
                );
                await member.save();
                const event = await createEvent(organization, [group]);

                const { own } = await getForMember(event.id, user, organization);
                expect(own.map((o) => o.isSelf)).toEqual([expected]);
            },
        );

        test('Lists the own answers for upcoming events, and who still has to register', async () => {
            const { organization, group } = await init();
            const { user, member } = await createMember(organization, group, 'Amira');
            const eventGroup = await new GroupFactory({
                organization,
                type: GroupType.EventRegistration,
            }).create();
            const event = await createEvent(organization, [group], {}, { group: eventGroup });

            const request = Request.get({
                path: '/user/attendances',
                host: organization.getApiHost(),
                headers: await headers(user),
            });
            const response = await testServer.test(new GetUserAttendancesEndpoint(), request);
            expect(response.body).toEqual([
                expect.objectContaining({
                    eventId: event.id,
                    memberId: member.id,
                    answer: null,
                    needsRegistration: true,
                }),
            ]);
        });

        test('Lists the own events of an organization with a lot of events for others', async () => {
            const { organization, group } = await init();
            const other = await createGroup(organization, 'Alten');
            const { user, member } = await createMember(organization, group, 'Amira');
            const eventGroup = await new GroupFactory({
                organization,
                type: GroupType.EventRegistration,
            }).create();
            await new RegistrationFactory({ member, group: eventGroup }).create();
            // More than the limit, before the own events
            await Promise.all(
                Array.from({ length: 200 }, async () => await createEvent(organization, [other])),
            );
            const start = {
                startDate: new Date(Date.now() + 10 * day),
                endDate: new Date(Date.now() + 11 * day),
            };
            const own = [
                await createEvent(organization, [group], {}, start),
                await createEvent(organization, null, {}, start),
                await createEvent(organization, [other], { allowNonMembers: true }, start),
                await createEvent(organization, [other], {}, { ...start, group: eventGroup }),
            ];

            const request = Request.get({
                path: '/user/attendances',
                host: organization.getApiHost(),
                headers: await headers(user),
            });
            const response = await testServer.test(new GetUserAttendancesEndpoint(), request);
            expect(response.body.map((a) => a.eventId).sort()).toEqual(own.map((e) => e.id).sort());
        });
    });

    describe('Trust', () => {
        test('Mentions every account of a new member, because we do not know which one registered them', async () => {
            const { organization, member, admin, user } = await initNewMember();
            const other = await new UserFactory({ organization }).create();
            const placeholder = await new UserFactory({ organization }).create();
            placeholder.password = null;
            await placeholder.save();
            await Member.users.link(member, [other, placeholder]);
            expect((await getTrust(member.id, admin, organization)).emails).toEqual(
                [user.email, other.email].sort(),
            );
        });

        async function initNewMember() {
            const context = await init();
            const known = await createMember(context.organization, context.group, 'Known');
            const event = await createEvent(context.organization, [context.group]);
            await setVisible(known.member, true);
            await answer(
                event.id,
                known.user,
                context.organization,
                AttendanceAnswerRequest.create({
                    memberId: known.member.id,
                    answer: AttendanceAnswer.Present,
                }),
            );
            const fresh = await createMember(context.organization, context.group, 'Fresh', {
                registeredDaysAgo: 1,
            });
            return { ...context, event, ...fresh };
        }

        test('A new member can answer but only sees the others after an administrator confirmed them', async () => {
            const { organization, admin, event, user, member } = await initNewMember();

            const before = await getForMember(event.id, user, organization);
            expect(before.canAnswer).toBe(true);
            expect(before.visibility).toBe(AttendeesVisibility.NotTrusted);
            expect(before.attendees).toEqual([]);
            expect((await getTrust(member.id, admin, organization)).status).toBeNull();

            const details = await decideTrust(member.id, admin, organization, true);
            expect(details.status).toBe(MemberTrustStatus.Trusted);
            expect((await getForMember(event.id, user, organization)).attendees).toHaveLength(1);
        });

        test('A member can not confirm themselves', async () => {
            const { organization, user, member } = await initNewMember();
            await expect(decideTrust(member.id, user, organization, true)).rejects.toThrow();
            expect(await MemberTrust.select().where('memberId', member.id).fetch()).toEqual([]);
        });

        test('An administrator without access to the group can not confirm their own member', async () => {
            const { organization, group, user, member } = await initNewMember();
            const other = await createGroup(organization, 'Alten');
            user.permissions = (
                await new UserFactory({
                    organization,
                    permissions: permissions(
                        PermissionsResourceType.Groups,
                        other.id,
                        PermissionLevel.Full,
                    ),
                }).create()
            ).permissions;
            await user.save();
            await expect(decideTrust(member.id, user, organization, true)).rejects.toThrow();
            expect(group.id).not.toBe(other.id);
        });

        test('An administrator of an event can not confirm its participants', async () => {
            const { organization, member } = await initNewMember();
            const eventGroup = await new GroupFactory({
                organization,
                type: GroupType.EventRegistration,
            }).create();
            const event = await createEvent(organization, null, {}, { group: eventGroup });
            await new RegistrationFactory({ member, group: eventGroup }).create();
            const eventAdmin = await new UserFactory({
                organization,
                permissions: permissions(
                    PermissionsResourceType.Events,
                    event.id,
                    PermissionLevel.Full,
                ),
            }).create();
            await expect(decideTrust(member.id, eventAdmin, organization, true)).rejects.toThrow();
            expect(await MemberTrust.select().where('memberId', member.id).fetch()).toEqual([]);

            // The history has the reasons of other events
            const typeAdmin = await new UserFactory({
                organization,
                permissions: permissions(
                    PermissionsResourceType.EventTypes,
                    event.typeId,
                    PermissionLevel.Full,
                ),
            }).create();
            for (const user of [eventAdmin, typeAdmin]) {
                await expect(getTrust(member.id, user, organization)).rejects.toThrow();
                await expect(getMemberAttendances(member.id, user, organization)).rejects.toThrow();
            }
        });

        test.each([
            { registeredDaysAgo: 80, trusted: false },
            { registeredDaysAgo: 100, trusted: true },
            // Registered in an earlier period that ended when the current registration started, or before that
            { registeredDaysAgo: 40, previous: [110, 40], trusted: true },
            { registeredDaysAgo: 40, previous: [110, 50], trusted: false },
            { registeredDaysAgo: 40, previous: [60, 40], trusted: false },
            // Once trusted, a member stays trusted
            { registeredDaysAgo: 40, previous: [200, 50], trusted: true },
            { registeredDaysAgo: 1, previous: [290, 190], trusted: true },
            // Except after an administrator unsubscribed them, also before trust existed
            { registeredDaysAgo: 40, previous: [200, 50], isUnsubscribed: true, trusted: false },
            { registeredDaysAgo: 100, previous: [200, 150], isUnsubscribed: true, trusted: true },
            // Their period ended before it
            {
                registeredDaysAgo: 40,
                previous: [200, 50, 60],
                isUnsubscribed: true,
                trusted: false,
            },
            // Only memberships count
            ...[GroupType.EventRegistration, GroupType.WaitingList].map((type) => ({
                registeredDaysAgo: 40,
                previous: [200, 50],
                type,
                trusted: false,
            })),
        ])(
            'Members are trusted once they were registered for three months without interruption: %j',
            async ({
                registeredDaysAgo,
                previous,
                isUnsubscribed = false,
                type = GroupType.Membership,
                trusted,
            }: {
                registeredDaysAgo: number;
                previous?: number[];
                isUnsubscribed?: boolean;
                type?: GroupType;
                trusted: boolean;
            }) => {
                const { organization, group, event } = await initNewMember();
                const { user, member } = await createMember(organization, group, 'Amira', {
                    registeredDaysAgo,
                });
                if (previous) {
                    const period = await new RegistrationPeriodFactory({
                        organization,
                        startDate: new Date(Date.now() - 300 * day),
                        endDate: new Date(
                            Date.now() -
                                (previous[2] ?? (isUnsubscribed ? 0.5 : previous[1])) * day,
                        ),
                    }).create();
                    const oldGroup = await createGroup(organization, 'Vorig jaar');
                    oldGroup.periodId = period.id;
                    oldGroup.type = type;
                    await oldGroup.save();
                    const old = await new RegistrationFactory({ member, group: oldGroup }).create();
                    old.registeredAt = new Date(Date.now() - previous[0] * day);
                    if (isUnsubscribed) {
                        old.deactivatedAt = new Date(Date.now() - previous[1] * day);
                    }
                    await old.save();
                }
                expect((await getForMember(event.id, user, organization)).visibility).toBe(
                    trusted ? AttendeesVisibility.Visible : AttendeesVisibility.NotTrusted,
                );
            },
        );

        test('Changing to another group is no interruption', async () => {
            const { organization, group, event } = await initNewMember();
            const other = await createGroup(organization, 'Andere');
            const { user, member, registration } = await createMember(organization, other, 'Amira');
            const next = await new RegistrationFactory({ member, group }).create();
            next.registeredAt = new Date(Date.now() - 10 * day);
            await next.save();
            registration!.deactivatedAt = next.registeredAt;
            await registration!.save();
            const getVisibility = async () =>
                (await getForMember(event.id, user, organization)).visibility;
            expect(await getVisibility()).toBe(AttendeesVisibility.Visible);

            // The group the member left
            other.deletedAt = new Date();
            await other.save();
            expect(await getVisibility()).toBe(AttendeesVisibility.Visible);

            registration!.deactivatedAt = new Date(Date.now() - 20 * day);
            await registration!.save();
            expect(await getVisibility()).toBe(AttendeesVisibility.NotTrusted);
        });

        test('Who registered again after being unsubscribed, is no stranger in the next period', async () => {
            const { organization, user, member, registration, event } = await initNewMember();
            const period = (await RegistrationPeriod.getByID(organization.periodId))!;
            const row = new MemberTrust();
            row.organizationId = organization.id;
            row.memberId = member.id;
            row.status = MemberTrustStatus.Unsubscribed;
            row.reason = MemberTrustReason.Admin;
            row.changedAt = new Date(Date.now() - 200 * day);
            await row.save();
            registration!.registeredAt = new Date(Date.now() - 190 * day);
            await registration!.save();

            period.endDate = new Date(Date.now() - 2 * day);
            await period.save();
            const next = await new RegistrationPeriodFactory({
                organization,
                startDate: new Date(Date.now() - day),
                endDate: new Date(Date.now() + 300 * day),
            }).create();
            organization.periodId = next.id;
            await organization.save();
            const group = await createGroup(organization, 'Dit jaar');
            group.periodId = next.id;
            await group.save();
            const again = await new RegistrationFactory({ member, group }).create();
            // Before the previous period ended
            again.registeredAt = new Date(Date.now() - 5 * day);
            await again.save();
            event.meta.groups = [NamedObject.create({ id: group.id, name: 'Dit jaar' })];
            await event.save();
            expect((await getForMember(event.id, user, organization)).visibility).toBe(
                AttendeesVisibility.Visible,
            );
        });

        test('Unsubscribing someone from an event does not make them a new member', async () => {
            const { organization, admin } = await init();
            const eventGroup = await new GroupFactory({
                organization,
                type: GroupType.EventRegistration,
            }).create();
            // Did not register for the new period yet
            const { member } = await createMember(organization, null, 'Amira');
            const registration = await new RegistrationFactory({
                member,
                group: eventGroup,
            }).create();
            await checkout(admin, organization, {
                memberId: member.id,
                unsubscribe: [registration.id],
            });
            expect((await Registration.getByID(registration.id))!.deactivatedAt).not.toBeNull();
            expect(await MemberTrust.select().where('memberId', member.id).fetch()).toEqual([]);
        });

        test('Being unsubscribed also ends the trust of who was a member before trust existed', async () => {
            const { organization, admin, member, registration } = await initNewMember();
            const row = new MemberTrust();
            row.organizationId = organization.id;
            row.memberId = member.id;
            row.status = MemberTrustStatus.Trusted;
            row.reason = MemberTrustReason.Existing;
            row.changedAt = new Date();
            await row.save();
            registration!.deactivatedAt = new Date();
            await registration!.save();
            await MemberTrustService.onUnsubscribedByAdmin([member.id], organization.id, admin.id);

            const rows = await MemberTrust.select().where('memberId', member.id).fetch();
            expect(rows.map((r) => r.status)).toEqual([MemberTrustStatus.Unsubscribed]);
        });

        test('Someone who left is a stranger again, also after being confirmed', async () => {
            const { organization, group, admin, user, member, registration, event } =
                await initNewMember();
            event.meta.allowNonMembers = true;
            await event.save();
            await decideTrust(member.id, admin, organization, true);
            expect((await getForMember(event.id, user, organization)).attendees).toHaveLength(1);

            registration!.deactivatedAt = new Date();
            await registration!.save();
            const left = await getForMember(event.id, user, organization);
            expect(left.own).toHaveLength(1);
            expect(left.visibility).toBe(AttendeesVisibility.Hidden);
            expect(left.attendees).toEqual([]);

            const old = await createMember(organization, group, 'Old');
            expect((await getForMember(event.id, old.user, organization)).attendees).toHaveLength(
                1,
            );
            const period = (await RegistrationPeriod.getByID(organization.periodId))!;
            period.endDate = new Date(Date.now() - day);
            await period.save();
            // The organization did not start a new period yet
            expect((await getForMember(event.id, old.user, organization)).attendees).toHaveLength(
                1,
            );
            organization.periodId = (
                await new RegistrationPeriodFactory({ organization }).create()
            ).id;
            await organization.save();
            const former = await getForMember(event.id, old.user, organization);
            expect(former.own).toHaveLength(1);
            expect(former.attendees).toEqual([]);
            // Nothing to confirm for someone who is not registered now
            expect(former.visibility).toBe(AttendeesVisibility.Hidden);
        });

        test('An administrator who registers a member trusts them, unless someone declined them before', async () => {
            const { organization, admin, user, member } = await initNewMember();
            const other = await initNewMember();
            await MemberTrustService.onRegisteredByAdmin([member.id], organization.id, admin.id);
            expect((await getTrust(member.id, admin, organization)).status).toBe(
                MemberTrustStatus.Trusted,
            );
            expect(user.id).not.toBe(other.user.id);

            await decideTrust(member.id, admin, organization, false);
            await MemberTrustService.onRegisteredByAdmin([member.id], organization.id, admin.id);
            expect((await getTrust(member.id, admin, organization)).status).toBe(
                MemberTrustStatus.Declined,
            );
            // Always per organization
            expect((await getTrust(other.member.id, other.admin, other.organization)).status).toBe(
                null,
            );
        });

        test('Registering a member trusts them, but not when they do it themselves or move', async () => {
            const { organization, admin } = await init();
            const group = await createGroup(organization, 'Gratis');
            const other = await createGroup(organization, 'Andere');
            for (const g of [group, other]) {
                g.settings.prices[0].price.price = 0;
                await g.save();
            }
            const [byAdmin, bySelf] = [
                await createMember(organization, null, 'Amira'),
                await createMember(organization, null, 'Bram'),
            ];
            const getStatus = async (memberId: string) =>
                (await getTrust(memberId, admin, organization)).status;

            await checkout(admin, organization, { memberId: byAdmin.member.id, group });
            expect(await getStatus(byAdmin.member.id)).toBe(MemberTrustStatus.Trusted);

            const memberId = bySelf.member.id;
            const [registration] = await checkout(bySelf.user, organization, {
                memberId,
                group,
                asAdmin: false,
            });
            expect(await getStatus(memberId)).toBeNull();
            await checkout(admin, organization, {
                memberId,
                group: other,
                replace: [registration.id],
            });
            expect(await getStatus(memberId)).toBeNull();
        });

        test('Moving to another group keeps the trust, until the member is unsubscribed', async () => {
            const { organization, group, admin } = await init();
            const other = await createGroup(organization, 'Andere');
            other.settings.prices[0].price.price = 0;
            await other.save();
            const { member, registration } = await createMember(organization, group, 'Amira');
            const getStatus = async () => (await getTrust(member.id, admin, organization)).status;

            const [moved] = await checkout(admin, organization, {
                memberId: member.id,
                group: other,
                replace: [registration!.id],
            });
            expect(moved.id).not.toBe(registration!.id);
            expect(await getStatus()).toBe(MemberTrustStatus.Trusted);

            await checkout(admin, organization, {
                memberId: member.id,
                unsubscribe: [moved.id],
            });
            expect(await getStatus()).toBeNull();
        });

        test('Moving to a group of the next period keeps the trust once that period starts', async () => {
            const { organization, group, admin } = await init();
            const { member, registration } = await createMember(organization, group, 'Amira');
            const period = (await RegistrationPeriod.getByID(organization.periodId))!;
            period.endDate = new Date(Date.now() - 20 * day);
            await period.save();
            const next = await new RegistrationPeriodFactory({
                organization,
                startDate: new Date(Date.now() - 19 * day),
                endDate: new Date(Date.now() + 300 * day),
            }).create();
            const nextGroup = await createGroup(organization, 'Volgend jaar');
            nextGroup.periodId = next.id;
            nextGroup.settings.prices[0].price.price = 0;
            await nextGroup.save();

            await checkout(admin, organization, {
                memberId: member.id,
                group: nextGroup,
                replace: [registration!.id],
            });
            organization.periodId = next.id;
            await organization.save();
            expect((await getTrust(member.id, admin, organization)).status).toBe(
                MemberTrustStatus.Trusted,
            );
        });

        test('Someone an administrator unsubscribed starts as a new member again', async () => {
            const { organization, group, admin, event } = await initNewMember();
            group.settings.prices[0].price.price = 0;
            await group.save();
            const limited = await new UserFactory({
                organization,
                permissions: permissions(
                    PermissionsResourceType.Groups,
                    group.id,
                    PermissionLevel.Full,
                ),
            }).create();
            const { user, member, registration } = await createMember(organization, group, 'Old', {
                registeredDaysAgo: 120,
            });
            const memberId = member.id;
            await checkout(limited, organization, { memberId, unsubscribe: [registration!.id] });

            // Keeps the date of the first registration
            const [again] = await checkout(user, organization, { memberId, group, asAdmin: false });
            expect(again.id).toBe(registration!.id);
            expect((await getForMember(event.id, user, organization)).visibility).toBe(
                AttendeesVisibility.NotTrusted,
            );
            // Asks the administrator again
            expect((await getTrust(memberId, limited, organization)).status).toBeNull();

            const row = (await MemberTrust.select().where('memberId', memberId).fetch())[0];
            row.changedAt = new Date(Date.now() - 100 * day);
            await row.save();
            expect((await getForMember(event.id, user, organization)).visibility).toBe(
                AttendeesVisibility.Visible,
            );

            await MemberTrustService.onRegisteredByAdmin([memberId], organization.id, admin.id);
            expect((await getTrust(memberId, admin, organization)).status).toBe(
                MemberTrustStatus.Trusted,
            );
        });

        test.each([
            { name: 'long after being unsubscribed', isTrusted: false },
            { name: 'long after being unsubscribed, before we stored that', hasRow: false },
            { name: 'just after registering in another group', withOther: true },
            { name: 'after being trusted again in the meantime', isTrusted: true },
        ])('Registering again $name', async ({ isTrusted, hasRow = true, withOther }) => {
            const { organization, group, admin, event } = await initNewMember();
            const { user, member, registration } = await createMember(organization, group, 'Old', {
                registeredDaysAgo: 300,
            });
            const memberId = member.id;
            await checkout(admin, organization, { memberId, unsubscribe: [registration!.id] });
            const row = (await MemberTrust.select().where('memberId', memberId).fetch())[0];
            row.changedAt = new Date(Date.now() - 200 * day);
            await row.save();
            await registration!.refresh();
            registration!.deactivatedAt = row.changedAt;
            await registration!.save();
            if (!hasRow) {
                await row.delete();
            }
            if (isTrusted) {
                // In another group, until its period ended
                const period = await new RegistrationPeriodFactory({
                    organization,
                    startDate: new Date(Date.now() - 250 * day),
                    endDate: new Date(Date.now() - 20 * day),
                }).create();
                const previous = await createGroup(organization, 'Vorig jaar');
                previous.periodId = period.id;
                await previous.save();
                const other = await new RegistrationFactory({ member, group: previous }).create();
                other.registeredAt = new Date(Date.now() - 190 * day);
                await other.save();
            }
            // The organization did not start a new period yet, so members can still register for a group that ended
            const period = (await RegistrationPeriod.getByID(organization.periodId))!;
            period.startDate = new Date(Date.now() - 400 * day);
            period.endDate = new Date(Date.now() - day);
            await period.save();
            group.settings.startDate = period.startDate;
            group.settings.endDate = period.endDate;
            group.settings.prices[0].price.price = 0;
            await group.save();

            if (withOther) {
                const other = await createGroup(organization, 'Andere');
                other.settings.prices[0].price.price = 0;
                await other.save();
                await checkout(user, organization, { memberId, group: other, asAdmin: false });
            }
            const [again] = await checkout(user, organization, { memberId, group, asAdmin: false });
            expect(again.id).toBe(registration!.id);
            const { status, registeredAt } = await getTrust(memberId, admin, organization);
            expect(status).toBe(isTrusted ? MemberTrustStatus.Trusted : null);
            if (!isTrusted) {
                expect(Date.now() - registeredAt!.getTime()).toBeLessThan(day);
                expect((await getForMember(event.id, user, organization)).visibility).toBe(
                    AttendeesVisibility.NotTrusted,
                );
            }
        });

        test.each(['confirmed', 'registered'])(
            'Someone an administrator %s stays trusted after being unsubscribed',
            async (decision) => {
                const { organization, group, admin, event, user, member, registration } =
                    await initNewMember();
                group.settings.prices[0].price.price = 0;
                await group.save();
                if (decision === 'confirmed') {
                    await decideTrust(member.id, admin, organization, true);
                } else {
                    await MemberTrustService.onRegisteredByAdmin(
                        [member.id],
                        organization.id,
                        admin.id,
                    );
                }
                await checkout(admin, organization, {
                    memberId: member.id,
                    unsubscribe: [registration!.id],
                });
                expect((await getForMember(event.id, user, organization)).attendees).toEqual([]);

                await checkout(user, organization, { memberId: member.id, group, asAdmin: false });
                expect((await getForMember(event.id, user, organization)).visibility).toBe(
                    AttendeesVisibility.Visible,
                );
            },
        );

        test('An answer waits for an administrator who is saving, so it does not remove their reason', async () => {
            const { organization, group } = await init();
            const event = await createEvent(organization, [group]);
            const { user, member } = await createMember(organization, group, 'Amira');
            let finishSaving = () => {};
            const saving = QueueHandler.schedule({
                queue: 'event-attendance',
                id: event.id,
                handler: async () =>
                    await new Promise<void>((resolve) => {
                        finishSaving = resolve;
                    }),
            });
            let isAnswered = false;
            const answering = answer(
                event.id,
                user,
                organization,
                AttendanceAnswerRequest.create({
                    memberId: member.id,
                    answer: AttendanceAnswer.Absent,
                }),
            ).then(() => {
                isAnswered = true;
            });
            await Promise.race([answering, new Promise((resolve) => setTimeout(resolve, 1000))]);
            expect(isAnswered).toBe(false);
            finishSaving();
            await saving;
            await answering;
            expect(isAnswered).toBe(true);
        });

        test('Only administrators of the member see the trust and the attendance of a member', async () => {
            const { organization, member } = await initNewMember();
            const { admin: stranger, organization: otherOrganization } = await init();
            const other = await createGroup(organization, 'Alten');
            const limited = await new UserFactory({
                organization,
                permissions: permissions(
                    PermissionsResourceType.Groups,
                    other.id,
                    PermissionLevel.Full,
                ),
            }).create();
            for (const [user, scope] of [
                [stranger, otherOrganization],
                [limited, organization],
            ] as const) {
                await expect(getTrust(member.id, user, scope)).rejects.toThrow();
                await expect(getMemberAttendances(member.id, user, scope)).rejects.toThrow();
            }
        });

        test('Declining wins from being registered for three months', async () => {
            const { organization, group, admin, event } = await initNewMember();
            const { user, member } = await createMember(organization, group, 'Old');
            expect((await getForMember(event.id, user, organization)).attendees).toHaveLength(1);

            await decideTrust(member.id, admin, organization, false);
            const response = await getForMember(event.id, user, organization);
            expect(response.visibility).toBe(AttendeesVisibility.NotTrusted);
            expect(response.attendees).toEqual([]);
        });

        test('An event can hide who is coming from its members', async () => {
            const { organization, group, event } = await initNewMember();
            const { user } = await createMember(organization, group, 'Old');
            // Only the default for new events
            organization.meta.showAttendances = false;
            await organization.save();
            expect((await getForMember(event.id, user, organization)).visibility).toBe(
                AttendeesVisibility.Visible,
            );
            event.meta.showAttendances = false;
            await event.save();
            const response = await getForMember(event.id, user, organization);
            expect(response.visibility).toBe(AttendeesVisibility.Hidden);
            expect(response.attendees).toEqual([]);
        });
    });

    describe('Recording attendance', () => {
        test('Several changes of the same member count as one', async () => {
            const { organization, group, admin } = await init();
            const { member } = await createMember(organization, group, 'Amira');
            const event = await createEvent(organization, [group]);
            const { attendances } = await change(event.id, admin, organization, [
                AttendanceChange.create({ memberId: member.id, answer: AttendanceAnswer.Present }),
                AttendanceChange.create({ memberId: member.id, result: AttendanceResult.Excused }),
            ]);
            expect(attendances).toMatchObject([
                { answer: AttendanceAnswer.Present, result: AttendanceResult.Excused },
            ]);
        });

        test('Only shows groups with a default age group the event is meant for', async () => {
            const { organization, group, admin } = await init();
            const { member } = await createMember(organization, group, 'Lotte');
            group.defaultAgeGroupId = 'jins';
            await group.save();
            const board = await createGroup(organization, 'Bestuur');
            const registration = await new RegistrationFactory({ member, group: board }).create();
            registration.registeredAt = new Date(Date.now() - 100 * day);
            await registration.save();

            const event = await createEvent(organization, null, { defaultAgeGroupIds: ['jins'] });
            const { attendances } = await getList(event.id, admin, organization);
            expect(attendances.map((a) => a.groups)).toEqual([['Sopranen']]);
        });

        test('Administrators see everyone the event is meant for, and record who is present', async () => {
            const { organization, group, admin } = await init();
            const amira = await createMember(organization, group, 'Amira');
            const bram = await createMember(organization, group, 'Bram');
            const event = await createEvent(organization, [group]);

            const before = await getList(event.id, admin, organization);
            expect(before.attendances.map((a) => a.firstName)).toEqual(['Amira', 'Bram']);
            expect(before.isTaken).toBe(false);

            await change(event.id, admin, organization, [
                AttendanceChange.create({
                    memberId: bram.member.id,
                    answer: AttendanceAnswer.Absent,
                    reason: ' Ziek ',
                }),
            ]);
            const changed = await change(event.id, admin, organization, [
                AttendanceChange.create({
                    memberId: amira.member.id,
                    result: AttendanceResult.Present,
                }),
            ]);
            // The first one records everyone, also who was not marked
            expect(changed.attendances.map((a) => a.id)).toEqual([amira.member.id, bram.member.id]);

            const after = await getList(event.id, admin, organization);
            expect(after.isTaken).toBe(true);
            // Recording the result of one member keeps the answers
            expect(after.attendances).toEqual([
                expect.objectContaining({ answer: null, result: AttendanceResult.Present }),
                expect.objectContaining({
                    answer: AttendanceAnswer.Absent,
                    result: AttendanceResult.Excused,
                    reason: 'Ziek',
                }),
            ]);
        });

        test('Another answer changes the result of who was not there', async () => {
            const { organization, group, admin } = await init();
            const amira = await createMember(organization, group, 'Amira');
            const bram = await createMember(organization, group, 'Bram');
            const event = await createEvent(organization, [group]);
            const getResults = async () =>
                (await getList(event.id, admin, organization)).attendances.map((a) => a.result);
            const { Present, Absent, Excused } = AttendanceResult;

            const changeOne = async (
                { member }: typeof amira,
                values: { answer?: AttendanceAnswer; result?: AttendanceResult | null },
            ) =>
                (
                    await change(event.id, admin, organization, [
                        AttendanceChange.create({ memberId: member.id, ...values }),
                    ])
                ).attendances.map((a) => a.id);

            // Nothing is recorded before someone is present
            await changeOne(bram, { answer: AttendanceAnswer.Maybe });
            expect(await getResults()).toEqual([null, null]);

            await changeOne(amira, { result: Present });
            expect(await getResults()).toEqual([Present, Absent]);
            expect(await changeOne(bram, { answer: AttendanceAnswer.Absent })).toEqual([
                bram.member.id,
            ]);
            expect(await getResults()).toEqual([Present, Excused]);
            await changeOne(bram, { answer: AttendanceAnswer.Present });
            expect(await getResults()).toEqual([Present, Absent]);

            // Who is present stays present, until that is undone
            await changeOne(amira, { answer: AttendanceAnswer.Absent });
            expect(await getResults()).toEqual([Present, Absent]);
            await changeOne(amira, { result: null });
            expect(await getResults()).toEqual([Excused, Absent]);
            expect((await getList(event.id, admin, organization)).isTaken).toBe(false);
        });

        test('Who registers or leaves afterwards does not change the attendance', async () => {
            const { organization, group, admin } = await init();
            const amira = await createMember(organization, group, 'Amira');
            const bram = await createMember(organization, group, 'Bram');
            const event = await createEvent(
                organization,
                [group],
                {},
                { startDate: new Date(Date.now() - 1000), endDate: new Date(Date.now() + day) },
            );
            const markAmira = async (options?: { recordEveryone: boolean }) =>
                await change(
                    event.id,
                    admin,
                    organization,
                    [
                        AttendanceChange.create({
                            memberId: amira.member.id,
                            result: AttendanceResult.Present,
                        }),
                    ],
                    options,
                );
            const getResults = async () =>
                (await getList(event.id, admin, organization)).attendances.map((a) => [
                    a.firstName,
                    a.result,
                ]);
            await markAmira();

            // Bram left before the event, as far as the audience is concerned
            bram.registration!.deactivatedAt = new Date(Date.now() - 2 * day);
            await bram.registration!.save();
            const chris = await createMember(organization, group, 'Chris', {
                registeredDaysAgo: 0,
            });
            expect(await getResults()).toEqual([
                ['Amira', AttendanceResult.Present],
                ['Bram', AttendanceResult.Absent],
                ['Chris', null],
            ]);
            expect(await getMemberAttendances(chris.member.id, admin, organization)).toEqual([]);
            expect(await getMemberAttendances(bram.member.id, admin, organization)).toEqual([
                expect.objectContaining({ result: AttendanceResult.Absent }),
            ]);

            // Another tap leaves it like that, unless the administrator opened the list again
            await markAmira();
            expect((await getResults())[2]).toEqual(['Chris', null]);
            await markAmira({ recordEveryone: true });
            expect(await getResults()).toEqual([
                ['Amira', AttendanceResult.Present],
                ['Bram', AttendanceResult.Absent],
                ['Chris', AttendanceResult.Absent],
            ]);
        });

        test.each([false, true])(
            'Starts again when everyone was unmarked (open to non-members: %s)',
            async (allowNonMembers) => {
                const { organization, group, admin } = await init();
                const amira = await createMember(organization, group, 'Amira');
                const bram = await createMember(organization, group, 'Bram');
                const event = await createEvent(organization, [group], { allowNonMembers });
                const mark = async (result: AttendanceResult | null) =>
                    await change(event.id, admin, organization, [
                        AttendanceChange.create({ memberId: amira.member.id, result }),
                    ]);
                await mark(AttendanceResult.Present);
                expect((await mark(null)).isEveryone).toBe(false);
                bram.registration!.deactivatedAt = new Date();
                await bram.registration!.save();

                // So the app knows that Bram is no longer in the list
                for (const { attendances, isEveryone } of [
                    await mark(AttendanceResult.Present),
                    await getList(event.id, admin, organization),
                ]) {
                    expect(isEveryone).toBe(true);
                    expect(attendances.map((a) => a.id)).toEqual([amira.member.id]);
                }
            },
        );

        test('Recording the same member at the same time keeps one row', async () => {
            const { organization, group, admin } = await init();
            const { member } = await createMember(organization, group, 'Amira');
            const event = await createEvent(organization, [group]);
            await Promise.all([
                change(event.id, admin, organization, [
                    AttendanceChange.create({
                        memberId: member.id,
                        result: AttendanceResult.Present,
                    }),
                ]),
                change(event.id, admin, organization, [
                    AttendanceChange.create({
                        memberId: member.id,
                        answer: AttendanceAnswer.Maybe,
                    }),
                ]),
            ]);
            expect(await Attendance.select().where('eventId', event.id).fetch()).toEqual([
                expect.objectContaining({
                    answer: AttendanceAnswer.Maybe,
                    result: AttendanceResult.Present,
                }),
            ]);
        });

        test('An administrator only sees and changes members of their own group', async () => {
            const { organization, group, admin } = await init();
            const other = await createGroup(organization, 'Alten');
            const amira = await createMember(organization, group, 'Amira');
            const bram = await createMember(organization, other, 'Bram');
            const event = await createEvent(organization, [group, other]);
            const limited = await new UserFactory({
                organization,
                permissions: permissions(
                    PermissionsResourceType.Groups,
                    group.id,
                    PermissionLevel.Full,
                ),
            }).create();

            expect(
                (await getList(event.id, limited, organization)).attendances.map((a) => a.id),
            ).toEqual([amira.member.id]);
            // Everyone is absent as soon as another administrator recorded the other group
            const present = { memberId: bram.member.id, result: AttendanceResult.Present };
            await change(event.id, admin, organization, [AttendanceChange.create(present)]);
            expect(await getList(event.id, limited, organization)).toMatchObject({
                isTaken: true,
                attendances: [{ id: amira.member.id, result: AttendanceResult.Absent }],
            });
            await expect(
                change(event.id, limited, organization, [
                    AttendanceChange.create({
                        memberId: bram.member.id,
                        result: AttendanceResult.Present,
                    }),
                ]),
            ).rejects.toThrow();
        });

        test('Filters members on their answer, only for one event the administrator can access', async () => {
            const { organization, group, admin } = await init();
            const amira = await createMember(organization, group, 'Amira');
            const bram = await createMember(organization, group, 'Bram');
            const event = await createEvent(organization, [group]);
            await answer(
                event.id,
                amira.user,
                organization,
                AttendanceAnswerRequest.create({
                    memberId: amira.member.id,
                    answer: AttendanceAnswer.Present,
                }),
            );

            const find = async (user: User, org: Organization, match: StamhoofdFilter) => {
                const request = Request.get({
                    path: '/members',
                    host: org.getApiHost(),
                    query: new LimitedFilteredRequest({
                        filter: { $not: { attendances: { $elemMatch: match } } },
                        limit: 10,
                    }),
                    headers: await headers(user),
                });
                const { body } = await testServer.test(new GetMembersEndpoint(), request);
                return body.results.members.map((m) => m.id);
            };
            const answered: StamhoofdFilter = { answer: { $neq: null } };

            expect(await find(admin, organization, { eventId: event.id, ...answered })).toEqual([
                bram.member.id,
            ]);
            await expect(find(admin, organization, answered)).rejects.toThrow(/one event id/);
            await expect(
                find(admin, organization, { eventId: { $neq: event.id }, ...answered }),
            ).rejects.toThrow(/one event id/);

            const other = await init();
            await expect(
                find(other.admin, other.organization, { eventId: event.id, ...answered }),
            ).rejects.toThrow(STExpect.simpleError({ code: 'permission_denied' }));
        });

        test('Finds members on a part of their nickname', async () => {
            const { organization, group, admin } = await init();
            const { member } = await createMember(organization, group, 'Amira');
            await createMember(organization, group, 'Bram');
            member.details.nickname = 'Zoë Bever';
            await member.save();
            const search = async (search: string) => {
                const request = Request.get({
                    path: '/members',
                    host: organization.getApiHost(),
                    query: new LimitedFilteredRequest({ search, limit: 10 }),
                    headers: await headers(admin),
                });
                const { body } = await testServer.test(new GetMembersEndpoint(), request);
                return body.results.members.map((m) => m.firstName);
            };
            expect(await search('bever')).toEqual(['Amira']);
            expect(await search('zoë')).toEqual(['Amira']);
            expect(await search('Amira')).toEqual(['Amira']);
            expect(await search('null')).toEqual([]);

            // Nicknames belong to attendance
            organization.privateMeta.featureFlags = [];
            await organization.save();
            expect(await search('bever')).toEqual([]);
            expect(await search('Amira')).toEqual(['Amira']);
        });

        test('Members can not read or change the list of administrators', async () => {
            const { organization, group } = await init();
            const { user, member } = await createMember(organization, group, 'Amira');
            const event = await createEvent(organization, [group]);
            await expect(getList(event.id, user, organization)).rejects.toThrow();
            await expect(
                change(event.id, user, organization, [
                    AttendanceChange.create({
                        memberId: member.id,
                        result: AttendanceResult.Present,
                    }),
                ]),
            ).rejects.toThrow();
        });

        test('Administrators find nothing either when the feature flag is off', async () => {
            const { organization, group, admin } = await init({ flag: false });
            const { member } = await createMember(organization, group, 'Amira');
            const event = await createEvent(organization, [group]);
            const present = AttendanceChange.create({
                memberId: member.id,
                result: AttendanceResult.Present,
            });
            await expect(getList(event.id, admin, organization)).rejects.toThrow(/not keep/);
            await expect(change(event.id, admin, organization, [present])).rejects.toThrow(
                /not keep/,
            );
            await expect(getTrust(member.id, admin, organization)).rejects.toThrow(/not use/);
            await expect(decideTrust(member.id, admin, organization, true)).rejects.toThrow(
                /not use/,
            );
        });

        test('Saves nothing when one of the changes is not valid', async () => {
            const { organization, group, admin } = await init();
            const amira = await createMember(organization, group, 'Amira');
            const bram = await createMember(organization, group, 'Bram');
            const event = await createEvent(organization, [group]);
            await expect(
                change(event.id, admin, organization, [
                    AttendanceChange.create({
                        memberId: amira.member.id,
                        result: AttendanceResult.Present,
                    }),
                    AttendanceChange.create({
                        memberId: bram.member.id,
                        result: AttendanceResult.Excused,
                        reason: 'a'.repeat(1001),
                    }),
                ]),
            ).rejects.toThrow('Reason is too long');
            expect(await Attendance.select().where('eventId', event.id).fetch()).toEqual([]);
        });

        test('The list has who registered for the event, and who was a member at that time', async () => {
            const { organization, group, admin } = await init();
            const eventGroup = await new GroupFactory({
                organization,
                type: GroupType.EventRegistration,
            }).create();
            const other = await createGroup(organization, 'Alten');
            const guest = await createMember(organization, other, 'Guest');
            await new RegistrationFactory({ member: guest.member, group: eventGroup }).create();
            await createMember(organization, group, 'Later', { registeredDaysAgo: 5 });
            const left = await createMember(organization, group, 'Left');
            left.registration!.deactivatedAt = new Date();
            await left.registration!.save();
            const event = await createEvent(
                organization,
                [group],
                {},
                {
                    group: eventGroup,
                    startDate: new Date(Date.now() - 10 * day),
                    endDate: new Date(Date.now() - 10 * day + 1000),
                },
            );
            expect(
                (await getList(event.id, admin, organization)).attendances.map((a) => [
                    a.firstName,
                    a.groups,
                ]),
            ).toEqual([
                ['Guest', []],
                ['Left', [group.settings.name.toString()]],
            ]);
        });

        test('Someone an administrator registered for the event can answer, until they are unsubscribed', async () => {
            const { organization, group, admin } = await init();
            const eventGroup = await new GroupFactory({
                organization,
                type: GroupType.EventRegistration,
            }).create();
            const guest = await createMember(
                organization,
                await createGroup(organization, 'Alten'),
                'Guest',
            );
            const registration = await new RegistrationFactory({
                member: guest.member,
                group: eventGroup,
            }).create();
            const event = await createEvent(organization, [group], {}, { group: eventGroup });
            const getNames = async () =>
                (await getList(event.id, admin, organization)).attendances.map((a) => a.firstName);

            const response = await answer(
                event.id,
                guest.user,
                organization,
                AttendanceAnswerRequest.create({
                    memberId: guest.member.id,
                    answer: AttendanceAnswer.Present,
                }),
            );
            expect(response.own).toMatchObject([{ answer: AttendanceAnswer.Present }]);
            expect(response.anonymousAnswers).toEqual([AttendanceAnswer.Present]);
            expect(await getNames()).toEqual(['Guest']);

            registration.deactivatedAt = new Date();
            await registration.save();
            expect(await getNames()).toEqual([]);
            expect((await getForMember(event.id, guest.user, organization)).own).toEqual([]);
        });

        test('Removing an answer also removes the reason', async () => {
            const { organization, group, admin } = await init();
            const { member } = await createMember(organization, group, 'Amira');
            const event = await createEvent(organization, [group]);
            const get = async (values: Partial<AttendanceChange>) => {
                await change(event.id, admin, organization, [
                    AttendanceChange.create({ memberId: member.id, ...values }),
                ]);
                const { answer, reason } = (await getList(event.id, admin, organization))
                    .attendances[0];
                return [answer, reason];
            };
            expect(await get({ answer: AttendanceAnswer.Absent, reason: 'Ziek' })).toEqual([
                AttendanceAnswer.Absent,
                'Ziek',
            ]);
            expect(await get({ answer: null })).toEqual([null, null]);
        });

        test('Everyone with a result stays in the list after leaving the group', async () => {
            const { organization, group, admin } = await init();
            const present = await createMember(organization, group, 'Present');
            const absent = await createMember(organization, group, 'Absent');
            const event = await createEvent(organization, [group]);
            await change(event.id, admin, organization, [
                AttendanceChange.create({
                    memberId: present.member.id,
                    result: AttendanceResult.Present,
                }),
                AttendanceChange.create({
                    memberId: absent.member.id,
                    answer: AttendanceAnswer.Absent,
                }),
            ]);
            for (const { registration } of [present, absent]) {
                registration!.deactivatedAt = new Date();
                await registration!.save();
            }
            const getNames = async () =>
                (await getList(event.id, admin, organization)).attendances.map((a) => a.firstName);
            expect(await getNames()).toEqual(['Absent', 'Present']);

            await change(event.id, admin, organization, [
                AttendanceChange.create({
                    memberId: present.member.id,
                    result: AttendanceResult.Excused,
                }),
            ]);
            expect(await getNames()).toEqual(['Absent', 'Present']);
        });

        test('The member view only counts events with recorded attendance that were meant for the member', async () => {
            const { organization, group, admin } = await init();
            const other = await createGroup(organization, 'Alten');
            const amira = await createMember(organization, group, 'Amira', {
                registeredDaysAgo: 60,
            });
            const bram = await createMember(organization, group, 'Bram', {
                registeredDaysAgo: 200,
            });
            const chris = await createMember(organization, other, 'Chris', {
                registeredDaysAgo: 200,
            });
            const past = (days: number) => ({
                startDate: new Date(Date.now() - days * day),
                endDate: new Date(Date.now() - days * day + 1000),
            });
            const recorded = await createEvent(organization, [group], {}, past(10));
            const beforeRegistration = await createEvent(organization, [group], {}, past(100));
            const otherGroup = await createEvent(organization, [other], {}, past(10));
            const notRecorded = await createEvent(organization, [group], {}, past(5));

            for (const [event, member] of [
                [recorded, bram.member],
                [beforeRegistration, bram.member],
                [otherGroup, chris.member],
            ] as const) {
                await change(event.id, admin, organization, [
                    AttendanceChange.create({
                        memberId: member.id,
                        result: AttendanceResult.Present,
                    }),
                ]);
            }
            await change(recorded.id, admin, organization, [
                AttendanceChange.create({
                    memberId: amira.member.id,
                    answer: AttendanceAnswer.Absent,
                    reason: 'Ziek',
                }),
            ]);

            expect(await getMemberAttendances(amira.member.id, admin, organization)).toEqual([
                expect.objectContaining({
                    id: recorded.id,
                    periodId: organization.periodId,
                    result: AttendanceResult.Excused,
                    reason: 'Ziek',
                }),
            ]);
            expect(notRecorded.id).toBeDefined();
        });
    });

    describe('Comparing members', () => {
        async function compare(
            members: { id: string }[],
            user: User,
            organization: Organization,
            page: Partial<LimitedFilteredRequest> = {},
        ) {
            const request = Request.post({
                path: '/organization/members/attendances',
                host: organization.getApiHost(),
                headers: await headers(user),
                body: CompareAttendancesRequest.create({
                    memberIds: members.map((m) => m.id),
                    page: new LimitedFilteredRequest({ limit: 40, ...page }),
                }),
            });
            return (await testServer.test(new CompareAttendancesEndpoint(), request)).body;
        }

        async function getTotals(
            members: { id: string }[],
            user: User,
            organization: Organization,
            filter: StamhoofdFilter = null,
        ) {
            const request = Request.post({
                path: '/organization/members/attendance-totals',
                host: organization.getApiHost(),
                headers: await headers(user),
                body: AttendanceTotalsRequest.create({
                    memberIds: members.map((m) => m.id),
                    request: new CountFilteredRequest({ filter }),
                }),
            });
            return (await testServer.test(new GetAttendanceTotalsEndpoint(), request)).body;
        }

        /** Two groups, with an event for both 10 days ago and one for only the first group 20 days ago */
        async function initEvents() {
            const { organization, group, admin } = await init();
            const other = await createGroup(organization, 'Alten');
            const { member: amira } = await createMember(organization, group, 'Amira');
            const { member: bram } = await createMember(organization, group, 'Bram');
            const { member: chris } = await createMember(organization, other, 'Chris');
            const record = async (
                groups: Group[],
                daysAgo: number,
                present: Member,
                meta: Partial<EventMeta> = {},
            ) => {
                const event = await createEvent(organization, groups, meta, {
                    startDate: new Date(Date.now() - daysAgo * day),
                    endDate: new Date(Date.now() - daysAgo * day + 1000),
                });
                await change(event.id, admin, organization, [
                    AttendanceChange.create({
                        memberId: present.id,
                        result: AttendanceResult.Present,
                    }),
                ]);
                return event;
            };
            const both = await record([group, other], 10, amira);
            const first = await record([group], 20, bram);
            return { organization, group, other, admin, amira, bram, chris, both, first, record };
        }

        const { Present, Absent } = AttendanceResult;

        test('Lists the last event first, with only the results of the given members', async () => {
            const { organization, admin, amira, bram, chris, both, first } = await initEvents();

            const { results, next } = await compare([amira, chris], admin, organization);
            expect(results.map((e) => [e.id, e.results])).toEqual([
                [
                    both.id,
                    new Map([
                        [amira.id, Present],
                        [chris.id, Absent],
                    ]),
                ],
                [first.id, new Map([[amira.id, Absent]])],
            ]);
            expect(next).toBeUndefined();

            // Not the event that was not meant for any of them
            expect((await compare([chris], admin, organization)).results.map((e) => e.id)).toEqual([
                both.id,
            ]);
            expect(await getTotals([amira, bram, chris], admin, organization)).toIncludeSameMembers(
                [
                    expect.objectContaining({ id: amira.id, present: 1, excused: 0, absent: 1 }),
                    expect.objectContaining({ id: bram.id, present: 1, excused: 0, absent: 1 }),
                    expect.objectContaining({ id: chris.id, present: 0, excused: 0, absent: 1 }),
                ],
            );
        });

        test('Loads every event once, page by page, also when they start together', async () => {
            const { organization, group, admin, amira, both, first, record } = await initEvents();
            const together = await record([group], 20, amira);
            together.startDate = first.startDate;
            await together.save();

            const ids: string[] = [];
            let page: LimitedFilteredRequest | undefined = new LimitedFilteredRequest({ limit: 1 });
            while (page) {
                const response = await compare([amira], admin, organization, page);
                ids.push(...response.results.map((e) => e.id));
                page = response.next;
                expect(ids.length).toBeLessThan(5);
            }
            expect(ids).toEqual([both.id, ...[first.id, together.id].sort()]);
        });

        test('Filters the events on their period and name', async () => {
            const { organization, admin, amira, both, first } = await initEvents();
            const previous = await new RegistrationPeriodFactory({
                organization,
                startDate: new Date(Date.now() - 600 * day),
                endDate: new Date(Date.now() - 301 * day),
            }).create();
            first.startDate = new Date(Date.now() - 400 * day);
            first.name = new TranslatedString('Kampweekend');
            await first.save();

            const cases: [StamhoofdFilter, string][] = [
                [{ periodId: { $in: [previous.id] } }, first.id],
                [{ periodId: { $in: [organization.periodId] } }, both.id],
                [{ name: { $contains: 'kamp' } }, first.id],
            ];
            for (const [filter, id] of cases) {
                const { results } = await compare([amira], admin, organization, { filter });
                expect(results.map((e) => e.id)).toEqual([id]);
                expect(await getTotals([amira], admin, organization, filter)).toMatchObject([
                    { total: 1 },
                ]);
            }
        });

        test('An administrator only gets results of members and events they can access', async () => {
            const { organization, group, amira, chris, both, first, record } = await initEvents();
            const hidden = await record([group], 5, amira, { visible: false });
            const limited = await new UserFactory({
                organization,
                permissions: permissions(
                    PermissionsResourceType.Groups,
                    group.id,
                    PermissionLevel.Read,
                ),
            }).create();

            const { results } = await compare([amira, chris], limited, organization);
            expect(results.map((e) => e.id)).toEqual([both.id, first.id]);
            expect(results.map((e) => e.id)).not.toContain(hidden.id);
            expect([...results[0].results.keys()]).toEqual([amira.id]);
            expect(await getTotals([amira, chris], limited, organization)).toMatchObject([
                { id: amira.id, total: 2 },
            ]);
            expect((await compare([chris], limited, organization)).results).toEqual([]);
            expect(await getTotals([chris], limited, organization)).toEqual([]);
        });

        test('Continues after hidden events, without showing that they exist', async () => {
            const { organization, group, amira, bram, both, first, record } = await initEvents();
            for (const daysAgo of [5, 6, 15, 30]) {
                await record([group], daysAgo, amira, { visible: false });
            }
            const limited = await new UserFactory({
                organization,
                permissions: permissions(
                    PermissionsResourceType.Groups,
                    group.id,
                    PermissionLevel.Read,
                ),
            }).create();

            const page = await compare([amira, bram], limited, organization, { limit: 1 });
            expect(page.results.map((e) => e.id)).toEqual([both.id]);
            const last = await compare([amira, bram], limited, organization, page.next);
            expect(last.results.map((e) => e.id)).toEqual([first.id]);
            expect(last.next).toBeUndefined();
        });

        test('Access to an event or its waiting list gives no access to the attendance of its members', async () => {
            const { organization, admin, amira, chris, both, other } = await initEvents();
            const waitingList = await new GroupFactory({
                organization,
                type: GroupType.WaitingList,
            }).create();
            const eventGroup = await new GroupFactory({
                organization,
                type: GroupType.EventRegistration,
                waitingListId: waitingList.id,
            }).create();
            const event = await createEvent(organization, null, {}, { group: eventGroup });
            for (const group of [eventGroup, waitingList]) {
                await new RegistrationFactory({ member: amira, group }).create();
            }
            const limited = await new UserFactory({
                organization,
                permissions: permissions(
                    PermissionsResourceType.Events,
                    event.id,
                    PermissionLevel.Full,
                ),
            }).create();

            expect((await compare([amira], admin, organization)).results).toHaveLength(2);
            expect((await compare([amira], limited, organization)).results).toEqual([]);
            expect(await getTotals([amira], limited, organization)).toEqual([]);
            await expect(getMemberAttendances(amira.id, limited, organization)).rejects.toThrow();
            await expect(getList(both.id, limited, organization)).rejects.toThrow(
                STExpect.simpleError({ code: 'permission_denied' }),
            );
            await expect(findAnswered(both.id, limited, organization)).rejects.toThrow(
                STExpect.simpleError({ code: 'permission_denied' }),
            );

            // With a group, only for the members of that group
            const withGroup = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    resources: new Map([
                        [
                            PermissionsResourceType.Events,
                            new Map([
                                [
                                    event.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Full }),
                                ],
                            ]),
                        ],
                        [
                            PermissionsResourceType.Groups,
                            new Map([
                                [
                                    other.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Full }),
                                ],
                            ]),
                        ],
                    ]),
                }),
            }).create();
            expect(
                (await getList(both.id, withGroup, organization)).attendances.map((a) => a.id),
            ).toEqual([chris.id]);
            for (const member of [amira, chris]) {
                await answerAs(admin, organization, both.id, member);
            }
            expect(await findAnswered(both.id, admin, organization)).toIncludeSameMembers([
                amira.id,
                chris.id,
            ]);
            expect(await findAnswered(both.id, withGroup, organization)).toEqual([chris.id]);
        });

        /** An administrator writes down an answer */
        async function answerAs(
            admin: User,
            organization: Organization,
            eventId: string,
            member: Member,
        ) {
            await change(eventId, admin, organization, [
                AttendanceChange.create({ memberId: member.id, answer: AttendanceAnswer.Maybe }),
            ]);
        }

        /** The members who answered, with the filter for members */
        async function findAnswered(eventId: string, user: User, organization: Organization) {
            const request = Request.get({
                path: '/members',
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: {
                        attendances: { $elemMatch: { eventId, answer: { $neq: null } } },
                    },
                    limit: 10,
                }),
                headers: await headers(user),
            });
            const { body } = await testServer.test(new GetMembersEndpoint(), request);
            return body.results.members.map((m) => m.id);
        }

        test('Contains the reasons, and who can change the results', async () => {
            const { organization, group, admin, amira, bram, both, first } = await initEvents();
            await change(first.id, admin, organization, [
                AttendanceChange.create({
                    memberId: amira.id,
                    answer: AttendanceAnswer.Absent,
                    result: AttendanceResult.Excused,
                    reason: 'Ziek',
                }),
            ]);
            const limited = await new UserFactory({
                organization,
                permissions: permissions(
                    PermissionsResourceType.Groups,
                    group.id,
                    PermissionLevel.Read,
                ),
            }).create();

            for (const [user, canEdit] of [
                [admin, true],
                [limited, false],
            ] as const) {
                const { results } = await compare([amira, bram], user, organization);
                expect(results.map((e) => [e.id, e.canEdit, e.reasons])).toEqual([
                    [both.id, canEdit, new Map()],
                    [first.id, canEdit, new Map([[amira.id, 'Ziek']])],
                ]);
            }
            expect(
                (await compare([bram], limited, organization)).results.map((e) => e.reasons),
            ).toEqual([new Map(), new Map()]);
            await expect(
                change(first.id, limited, organization, [
                    AttendanceChange.create({
                        memberId: amira.id,
                        result: AttendanceResult.Present,
                    }),
                ]),
            ).rejects.toThrow();
        });

        test('Never contains events of another organization', async () => {
            const { organization, amira } = await initEvents();
            const other = await init();

            expect((await compare([amira], other.admin, other.organization)).results).toEqual([]);
            expect(await getTotals([amira], other.admin, other.organization)).toMatchObject([
                { total: 0 },
            ]);
            await expect(compare([amira], other.admin, organization)).rejects.toThrow();
            await expect(getTotals([amira], other.admin, organization)).rejects.toThrow();
        });

        test('In a platform, each organization only sees its own events of a member of both', async () => {
            TestUtils.setEnvironment('userMode', 'platform');
            const createLocal = async () => {
                const organization = await new OrganizationFactory({}).create();
                organization.privateMeta.featureFlags = [attendanceFeatureFlag];
                await organization.save();
                const group = await createGroup(organization, 'Jins');
                const admin = await new UserFactory({
                    organization,
                    permissions: Permissions.create({ level: PermissionLevel.Full }),
                }).create();
                return { organization, group, admin };
            };
            const locals = [await createLocal(), await createLocal()];
            const lotte = await new MemberFactory({ firstName: 'Lotte' }).create();
            const eventIds: string[] = [];
            for (const { organization, group, admin } of locals) {
                const registration = await new RegistrationFactory({
                    member: lotte,
                    group,
                }).create();
                registration.registeredAt = new Date(Date.now() - 60 * day);
                await registration.save();
                const event = await createEvent(
                    organization,
                    [group],
                    {},
                    {
                        startDate: new Date(Date.now() - 2 * day),
                        endDate: new Date(Date.now() - day),
                    },
                );
                await change(event.id, admin, organization, [
                    AttendanceChange.create({
                        memberId: lotte.id,
                        result: AttendanceResult.Present,
                    }),
                ]);
                eventIds.push(event.id);
            }

            for (const [index, { organization, admin }] of locals.entries()) {
                const { results } = await compare([lotte], admin, organization);
                expect(results.map((e) => [e.id, e.canEdit])).toEqual([[eventIds[index], true]]);
                expect(await getTotals([lotte], admin, organization)).toMatchObject([
                    { id: lotte.id, total: 1 },
                ]);
                await expect(
                    compare([lotte], admin, locals[1 - index].organization),
                ).rejects.toThrow();
            }
        });

        test('Is not for members, organizations without the feature or too many members', async () => {
            const { organization, group, admin } = await init();
            const { member, user } = await createMember(organization, group, 'Amira');
            await expect(compare([member], user, organization)).rejects.toThrow();
            await expect(getTotals([member], user, organization)).rejects.toThrow();

            const many = Array.from({ length: 201 }, (_, i) => ({ id: i.toString() }));
            await expect(compare(many, admin, organization)).rejects.toThrow(/at most 200/);
            await expect(getTotals(many, admin, organization)).rejects.toThrow(/at most 200/);

            organization.privateMeta.featureFlags = [];
            await organization.save();
            await expect(compare([member], admin, organization)).rejects.toThrow(/not use/);
            await expect(getTotals([member], admin, organization)).rejects.toThrow(/not use/);
        });
    });

    describe('In a platform', () => {
        test('Only shows members of the organization of the event, also when they share a user', async () => {
            TestUtils.setEnvironment('userMode', 'platform');
            const createLocal = async () => {
                const organization = await new OrganizationFactory({}).create();
                organization.privateMeta.featureFlags = [attendanceFeatureFlag];
                await organization.save();
                const group = await createGroup(organization, 'Jins');
                return { organization, group };
            };
            const local = await createLocal();
            const other = await createLocal();
            const user = await new UserFactory({}).create();
            const createPlatformMember = async (firstName: string, group: Group, user: User) => {
                const member = await new MemberFactory({
                    user,
                    firstName,
                    lastName: 'Test',
                }).create();
                const registration = await new RegistrationFactory({ member, group }).create();
                registration.registeredAt = new Date(Date.now() - 100 * day);
                await registration.save();
                return member;
            };
            const lotte = await createPlatformMember('Lotte', local.group, user);
            await createPlatformMember('Mats', other.group, user);
            const bram = await createPlatformMember(
                'Bram',
                local.group,
                await new UserFactory({}).create(),
            );
            const event = await createEvent(local.organization, [local.group, other.group]);

            const { own } = await getForMember(event.id, user, local.organization);
            expect(own.map((o) => o.memberId)).toEqual([lotte.id]);
            await setVisible(lotte, true);
            const response = await answer(
                event.id,
                user,
                local.organization,
                AttendanceAnswerRequest.create({
                    memberId: lotte.id,
                    answer: AttendanceAnswer.Present,
                }),
            );
            expect(response).toMatchObject({
                visibility: AttendeesVisibility.Visible,
                attendees: [expect.objectContaining({ name: 'Lotte' })],
            });

            const createAdmin = async (organization: Organization) =>
                await new UserFactory({
                    organization,
                    permissions: Permissions.create({ level: PermissionLevel.Full }),
                }).create();

            // An administrator who signs in as the parent sees no more of the other organization
            for (const [organization, visibility] of [
                [local.organization, AttendeesVisibility.Visible],
                [other.organization, AttendeesVisibility.Hidden],
            ] as const) {
                const session = await SessionService.createImpersonationSession(
                    await createAdmin(organization),
                    user,
                );
                const request = Request.get({
                    path: `/events/${event.id}/attendance`,
                    host: local.organization.getApiHost(),
                    headers: { authorization: 'Bearer ' + session.accessToken },
                });
                const { body } = await testServer.test(
                    new GetMemberEventAttendanceEndpoint(),
                    request,
                );
                expect(body.visibility).toBe(visibility);
                expect(body.attendees).toHaveLength(
                    visibility === AttendeesVisibility.Visible ? 1 : 0,
                );
            }

            const list = await getList(
                event.id,
                await createAdmin(local.organization),
                local.organization,
            );
            // An administrator with some access here and full access elsewhere can't look at shared members there
            const both = await createAdmin(other.organization);
            both.permissions!.organizationPermissions.set(
                local.organization.id,
                permissions(
                    PermissionsResourceType.Groups,
                    (await createGroup(local.organization, 'Andere')).id,
                    PermissionLevel.Full,
                ),
            );
            await both.save();
            expect((await getList(event.id, both, local.organization)).attendances).toEqual([]);
            const request = Request.get({
                path: '/members',
                host: other.organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: {
                        attendances: { $elemMatch: { eventId: event.id, answer: { $neq: null } } },
                    },
                    limit: 10,
                }),
                headers: await headers(both),
            });
            await expect(testServer.test(new GetMembersEndpoint(), request)).rejects.toThrow(
                STExpect.simpleError({ code: 'permission_denied' }),
            );
            expect(list.attendances.map((a) => a.id)).toEqual([bram.id, lotte.id]);
            await expect(
                getList(event.id, await createAdmin(other.organization), other.organization),
            ).rejects.toThrow();
        });

        test('Only access to the organization of the event counts in the admin app', async () => {
            TestUtils.setEnvironment('userMode', 'platform');
            const createLocal = async () => {
                const tag = await new OrganizationTagFactory({}).create();
                const organization = await new OrganizationFactory({ tags: [tag.id] }).create();
                organization.privateMeta.featureFlags = [attendanceFeatureFlag];
                await organization.save();
                return { tag, organization, group: await createGroup(organization, 'Jins') };
            };
            const local = await createLocal();
            const other = await createLocal();
            const lotte = await new MemberFactory({ firstName: 'Lotte' }).create();
            for (const { group } of [local, other]) {
                const registration = await new RegistrationFactory({
                    member: lotte,
                    group,
                }).create();
                registration.registeredAt = new Date(Date.now() - 100 * day);
                await registration.save();
            }
            const event = await createEvent(local.organization, [local.group]);

            const getNames = async (
                tagId: string | null,
                groupId: string | null,
                level = PermissionLevel.Full,
            ) => {
                const { OrganizationTags, Groups } = PermissionsResourceType;
                const user = await new UserFactory({
                    globalPermissions: tagId ? permissions(OrganizationTags, tagId, level) : null,
                }).create();
                if (groupId) {
                    user.permissions ??= UserPermissions.create({});
                    user.permissions.organizationPermissions.set(
                        local.organization.id,
                        permissions(Groups, groupId, PermissionLevel.Full),
                    );
                    await user.save();
                }
                const request = Request.get({
                    path: `/organization/events/${event.id}/attendances`,
                    host: '',
                    headers: await headers(user),
                });
                const { body } = await testServer.test(new GetEventAttendancesEndpoint(), request);
                return body.attendances.map((a) => a.firstName);
            };
            const unrelated = await createGroup(local.organization, 'Andere');
            expect(await getNames(other.tag.id, unrelated.id)).toEqual([]);
            expect(await getNames(other.tag.id, local.group.id)).toEqual(['Lotte']);
            expect(await getNames(null, local.group.id)).toEqual(['Lotte']);
            for (const level of [PermissionLevel.Read, PermissionLevel.Full]) {
                expect(await getNames(local.tag.id, null, level)).toEqual(['Lotte']);
            }
        });
    });

    describe('Maintenance', () => {
        test.each([
            // Only the double was unsubscribed
            [null, 3, 'base', null],
            [3, null, 'other', null],
            [null, 3, 'nobody', 3],
            [3, null, 'nobody', 3],
            [3, null, 'base', 3],
            [null, 3, 'other', 3],
            // Registered again after it
            [3, null, 'both recently', 3],
            [null, 3, 'both recently', 3],
            // Except when the other one is trusted already
            [3, null, 'both', null],
            [null, 3, 'both', null],
            // The last time counts
            [2, 3, 'nobody', 2],
            [3, 2, 'nobody', 2],
            // Except for a double, when the other one registered again
            [200, 3, 'base', 200],
            [3, 200, 'other', 200],
        ])(
            'Merging keeps the right unsubscribe (%s and %s days ago, registered: %s)',
            async (baseDaysAgo, otherDaysAgo, registered, expected) => {
                const { organization, group } = await init();
                const isBoth = registered.startsWith('both');
                const options = { registeredDaysAgo: registered === 'both recently' ? 30 : 100 };
                const base = await createMember(
                    organization,
                    isBoth || registered === 'base' ? group : null,
                    'Amira',
                    options,
                );
                const other = await createMember(
                    organization,
                    isBoth || registered === 'other' ? group : null,
                    'Amira',
                    options,
                );
                for (const [{ member }, daysAgo] of [
                    [base, baseDaysAgo],
                    [other, otherDaysAgo],
                ] as const) {
                    if (daysAgo === null) {
                        continue;
                    }
                    const row = new MemberTrust();
                    row.organizationId = organization.id;
                    row.memberId = member.id;
                    row.status = MemberTrustStatus.Unsubscribed;
                    row.reason = MemberTrustReason.Admin;
                    row.changedAt = new Date(Date.now() - daysAgo * day);
                    await row.save();
                }
                await MemberTrustService.merge(base.member.id, other.member.id);
                const rows = await MemberTrust.select()
                    .where('memberId', [base.member.id, other.member.id])
                    .fetch();
                expect(
                    rows.map((r) => [
                        r.memberId,
                        Math.round((Date.now() - r.changedAt.getTime()) / day),
                    ]),
                ).toEqual(expected === null ? [] : [[base.member.id, expected]]);
            },
        );

        test.each([
            {
                name: 'the reason of an administrator, when the double answered later',
                base: { result: AttendanceResult.Excused, reason: 'Ziek' },
                other: { answer: AttendanceAnswer.Present },
            },
            {
                name: 'the only reason, when both have the same result',
                base: { result: AttendanceResult.Excused },
                other: { result: AttendanceResult.Excused, reason: 'Ziek' },
            },
        ])('Merging members keeps $name', async ({ base, other }) => {
            const { organization, group } = await init();
            const event = await createEvent(organization, [group]);
            const members = [
                await createMember(organization, group, 'Amira'),
                await createMember(organization, group, 'Amira'),
            ];
            for (const [index, values] of [base, other].entries()) {
                const row = new Attendance();
                Object.assign(row, { eventId: event.id, memberId: members[index].member.id });
                Object.assign(row, 'answer' in values ? { answeredAt: new Date() } : {}, values);
                await row.save();
            }
            await AttendanceService.merge(members[0].member.id, members[1].member.id);
            const rows = await Attendance.select().where('eventId', event.id).fetch();
            expect(rows).toEqual([
                expect.objectContaining({
                    memberId: members[0].member.id,
                    result: AttendanceResult.Excused,
                    reason: 'Ziek',
                }),
            ]);
        });

        test('Merging a member of before the release keeps that an administrator confirmed the double', async () => {
            const { organization, group, admin } = await init();
            const { member: base } = await createMember(organization, group, 'Amira');
            const { member: other } = await createMember(organization, group, 'Amira');
            const row = new MemberTrust();
            Object.assign(row, {
                memberId: base.id,
                organizationId: organization.id,
                status: MemberTrustStatus.Trusted,
                reason: MemberTrustReason.Existing,
                changedAt: new Date(),
            });
            await row.save();
            await decideTrust(other.id, admin, organization, true);
            await MemberTrustService.merge(base.id, other.id);
            expect(
                await MemberTrust.select().where('memberId', [base.id, other.id]).fetch(),
            ).toEqual([
                expect.objectContaining({
                    memberId: base.id,
                    status: MemberTrustStatus.Trusted,
                    reason: MemberTrustReason.Admin,
                }),
            ]);
        });

        test('A reason of an administrator stays when the member only changes their answer', async () => {
            const { organization, group, admin } = await init();
            const event = await createEvent(organization, [group]);
            const { user, member } = await createMember(organization, group, 'Amira');
            const respond = async (answered: AttendanceAnswer, reason?: string) =>
                await answer(
                    event.id,
                    user,
                    organization,
                    AttendanceAnswerRequest.create({
                        memberId: member.id,
                        answer: answered,
                        reason,
                    }),
                );
            const getReason = async () =>
                (await Attendance.select().where('memberId', member.id).first(true)).reason;
            await respond(AttendanceAnswer.Absent, 'Ziek');
            await respond(AttendanceAnswer.Maybe);
            expect(await getReason()).toBe('Ziek');

            await change(event.id, admin, organization, [
                AttendanceChange.create({ memberId: member.id, reason: 'Blessure' }),
            ]);
            await respond(AttendanceAnswer.Absent);
            expect(await getReason()).toBe('Blessure');
        });

        test('Merging with a new registration does not bring back the trust of before an unsubscribe', async () => {
            const { organization, group, admin } = await init();
            const old = await createMember(organization, group, 'Amira', {
                registeredDaysAgo: 200,
            });
            const event = await createEvent(organization, [group]);
            old.registration!.deactivatedAt = new Date(Date.now() - 30 * day);
            await old.registration!.save();
            await MemberTrustService.onUnsubscribedByAdmin(
                [old.member.id],
                organization.id,
                admin.id,
            );
            const { user, member } = await createMember(organization, group, 'Amira', {
                registeredDaysAgo: 1,
            });

            await mergeTwoMembers(member, (await Member.getByID(old.member.id))!);
            expect((await getForMember(event.id, user, organization)).visibility).toBe(
                AttendeesVisibility.NotTrusted,
            );
        });

        test('Merging members keeps the recorded result, the last answer and a declined trust', async () => {
            const { organization, group, admin } = await init();
            const base = await createMember(organization, group, 'Amira');
            const other = await createMember(organization, group, 'Amira');
            const [first, second] = [
                await createEvent(organization, [group]),
                await createEvent(organization, [group]),
            ];
            await change(first.id, admin, organization, [
                AttendanceChange.create({
                    memberId: base.member.id,
                    answer: AttendanceAnswer.Maybe,
                }),
                AttendanceChange.create({
                    memberId: other.member.id,
                    result: AttendanceResult.Present,
                }),
            ]);
            await change(second.id, admin, organization, [
                AttendanceChange.create({
                    memberId: other.member.id,
                    answer: AttendanceAnswer.Present,
                }),
            ]);
            base.member.details.nickname = 'Mira';
            other.member.details.showInAttendances = BooleanStatus.create({ value: true });
            await other.member.save();
            await decideTrust(base.member.id, admin, organization, true);
            await decideTrust(other.member.id, admin, organization, false);

            await mergeTwoMembers(base.member, (await Member.getByID(other.member.id))!);

            expect(base.member.details).toMatchObject({
                nickname: 'Mira',
                showInAttendances: { value: true },
            });
            const rows = await Attendance.select().where('memberId', base.member.id).fetch();
            expect(rows).toHaveLength(2);
            expect(rows.find((r) => r.eventId === first.id)).toMatchObject({
                answer: AttendanceAnswer.Maybe,
                result: AttendanceResult.Present,
            });
            expect(rows.find((r) => r.eventId === second.id)).toMatchObject({
                answer: AttendanceAnswer.Present,
            });
            expect(await MemberTrust.select().where('memberId', base.member.id).fetch()).toEqual([
                expect.objectContaining({
                    status: MemberTrustStatus.Declined,
                    reason: MemberTrustReason.Admin,
                }),
            ]);
        });
    });
});
