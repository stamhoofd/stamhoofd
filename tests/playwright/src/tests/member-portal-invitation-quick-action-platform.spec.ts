// test should always be imported first
import { setup, test } from '../test-fixtures/platform.js';
setup();

// other imports
import { expect } from '@playwright/test';
import { EventFactory, GroupFactory, MemberFactory, OrganizationFactory, RegistrationFactory, RegistrationInvitationFactory } from '@stamhoofd/models';
import { EventMeta, GroupType } from '@stamhoofd/structures';
import { WorkerData } from '../helpers/index.js';

test.describe('Member portal - invitation quick action @member-portal-invitation-quick-action', () => {
    test.afterEach(async () => {
        await WorkerData.databaseHelper.clearMembers();
    });

    test('shows a quick action for an invitation to a national activity', async ({ page, pages }) => {
        const runId = `${WorkerData.id}-${Date.now()}`;

        // The group of a national activity belongs to the organizer, the event itself has no organization
        const organizer = await new OrganizationFactory({ name: `Organisator ${runId}` }).create();
        const waitingList = await new GroupFactory({ organization: organizer, type: GroupType.WaitingList }).create();
        const group = await new GroupFactory({ organization: organizer, type: GroupType.EventRegistration, waitingListId: waitingList.id }).create();
        group.settings.registrationEndDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
        await group.save();

        const event = await new EventFactory({
            name: `Nationale activiteit ${runId}`,
            group,
            meta: EventMeta.create({ visible: true }),
        }).create();
        expect(event.organizationId).toBeNull();

        const member = await new MemberFactory({ firstName: 'Uitgenodigd', lastName: 'Lid', user: WorkerData.user }).create();
        await new RegistrationFactory({ member, group: waitingList }).create();
        await new RegistrationInvitationFactory({ member, group, organization: organizer }).create();

        await pages.memberPortal.goto();

        const quickAction = page.getByTestId('quick-action').filter({ hasText: event.name.toString() });
        await expect(quickAction).toHaveCount(1);
        await expect(quickAction).toContainText('Uitnodiging');
    });
});
