import type { Organization } from '@stamhoofd/models';
import {
    EventFactory,
    Group,
    GroupFactory,
    MemberFactory,
    OrganizationFactory,
    Registration,
    RegistrationFactory,
} from '@stamhoofd/models';
import { EventMeta, GroupType } from '@stamhoofd/structures';
import { splitSharedEventWaitingLists } from './1796141686-split-shared-event-waiting-lists.js';

describe('migration.split-shared-event-waiting-lists', () => {
    let organization: Organization;

    beforeAll(async () => {
        organization = await new OrganizationFactory({}).create();
    });

    async function createEventWithWaitingList(waitingList: Group, minAge: number, maxAge: number) {
        const group = await new GroupFactory({
            organization,
            type: GroupType.EventRegistration,
            waitingListId: waitingList.id,
        }).create();

        const event = await new EventFactory({
            organization,
            meta: EventMeta.create({ minAge, maxAge }),
            group,
        }).create();

        return { group, event };
    }

    test('gives every event its own copy of a shared waiting list', async () => {
        const waitingList = await new GroupFactory({
            organization,
            type: GroupType.WaitingList,
        }).create();
        const kleuters = await createEventWithWaitingList(waitingList, 2, 6);
        const kinderen = await createEventWithWaitingList(waitingList, 7, 10);

        // The event that was saved last owns the waiting list
        const before = (await Group.getByID(waitingList.id))!;
        expect(before.eventId).toBe(kinderen.event.id);

        // Restrictions that match neither event, so the test can tell that the migration restores them
        before.settings.minAge = 15;
        before.settings.maxAge = 18;
        await before.save();

        await splitSharedEventWaitingLists();

        // The event that owned the waiting list keeps it
        const kinderenGroup = (await Group.getByID(kinderen.group.id))!;
        expect(kinderenGroup.waitingListId).toBe(waitingList.id);
        const original = (await Group.getByID(waitingList.id))!;
        expect(original.eventId).toBe(kinderen.event.id);
        expect(original.settings.minAge).toBe(7);
        expect(original.settings.maxAge).toBe(10);

        // The other event gets a copy with its own restrictions
        const kleutersGroup = (await Group.getByID(kleuters.group.id))!;
        expect(kleutersGroup.waitingListId).not.toBeNull();
        expect(kleutersGroup.waitingListId).not.toBe(waitingList.id);

        const copy = (await Group.getByID(kleutersGroup.waitingListId!))!;
        expect(copy.type).toBe(GroupType.WaitingList);
        expect(copy.eventId).toBe(kleuters.event.id);
        expect(copy.periodId).toBe(kleuters.group.periodId);
        expect(copy.settings.minAge).toBe(2);
        expect(copy.settings.maxAge).toBe(6);
        expect(copy.settings.name.toString()).toContain(kleuters.event.name.toString());
    });

    test('lets one event keep the waiting list when it belongs to none of them', async () => {
        const waitingList = await new GroupFactory({
            organization,
            type: GroupType.WaitingList,
        }).create();
        const kleuters = await createEventWithWaitingList(waitingList, 2, 6);
        const kinderen = await createEventWithWaitingList(waitingList, 7, 10);

        // For example when the event that owned the waiting list was deleted
        const list = (await Group.getByID(waitingList.id))!;
        list.eventId = null;
        await list.save();

        await splitSharedEventWaitingLists();

        const groups = [
            { ...kleuters, minAge: 2, updated: (await Group.getByID(kleuters.group.id))! },
            { ...kinderen, minAge: 7, updated: (await Group.getByID(kinderen.group.id))! },
        ];
        const keepers = groups.filter((g) => g.updated.waitingListId === waitingList.id);
        expect(keepers).toHaveLength(1);

        for (const g of groups) {
            const ownList = (await Group.getByID(g.updated.waitingListId!))!;
            expect(ownList.eventId).toBe(g.event.id);
            expect(ownList.settings.minAge).toBe(g.minAge);
        }
    });

    test('splits a shared waiting list with only deactivated registrations', async () => {
        const waitingList = await new GroupFactory({
            organization,
            type: GroupType.WaitingList,
        }).create();
        const first = await createEventWithWaitingList(waitingList, 2, 6);
        const second = await createEventWithWaitingList(waitingList, 7, 10);

        const member = await new MemberFactory({ organization }).create();
        const registration = await new RegistrationFactory({ member, group: waitingList }).create();
        registration.deactivatedAt = new Date();
        await registration.save();

        await splitSharedEventWaitingLists();

        expect((await Group.getByID(first.group.id))!.waitingListId).not.toBe(waitingList.id);

        // The deactivated registration stays on the waiting list of the event that keeps it
        expect((await Group.getByID(second.group.id))!.waitingListId).toBe(waitingList.id);
        expect((await Registration.getByID(registration.id))!.groupId).toBe(waitingList.id);
    });

    test('skips a shared waiting list with registrations', async () => {
        const waitingList = await new GroupFactory({
            organization,
            type: GroupType.WaitingList,
        }).create();
        const first = await createEventWithWaitingList(waitingList, 2, 6);
        const second = await createEventWithWaitingList(waitingList, 7, 10);

        const member = await new MemberFactory({ organization }).create();
        await new RegistrationFactory({ member, group: waitingList }).create();

        await splitSharedEventWaitingLists();

        expect((await Group.getByID(first.group.id))!.waitingListId).toBe(waitingList.id);
        expect((await Group.getByID(second.group.id))!.waitingListId).toBe(waitingList.id);
    });

    test('leaves a waiting list used by one event unchanged', async () => {
        const waitingList = await new GroupFactory({
            organization,
            type: GroupType.WaitingList,
        }).create();
        const { group, event } = await createEventWithWaitingList(waitingList, 2, 6);

        await splitSharedEventWaitingLists();

        expect((await Group.getByID(group.id))!.waitingListId).toBe(waitingList.id);
        expect((await Group.getByID(waitingList.id))!.eventId).toBe(event.id);
        expect(
            await Group.select()
                .where('eventId', event.id)
                .where('type', GroupType.WaitingList)
                .count(),
        ).toBe(1);
    });
});
