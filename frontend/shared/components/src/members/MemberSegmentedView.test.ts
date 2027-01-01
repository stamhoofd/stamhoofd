import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus';
import { Group, GroupSettings, GroupType, MemberDetails, MemberWithRegistrationsBlob, Organization, OrganizationPrivateMetaData, Platform, PlatformFamily, PlatformMember, Registration, RegistrationPeriodBase, TranslatedString } from '@stamhoofd/structures';
import { MemberTrustDetails } from '@stamhoofd/structures/attendance/MemberTrust.js';
import { attendanceFeatureFlag } from '@stamhoofd/structures/helpers/attendanceFeature.js';
import NewMemberNotice from '../attendance/NewMemberNotice.vue';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { memberViewLoadersKey } from '#members/memberViewLoaders.ts';
import MemberSegmentedView from './MemberSegmentedView.vue';

const getActions = vi.hoisted(() => vi.fn());
const buildActions = vi.hoisted(() => vi.fn());
const deleteRegistration = vi.hoisted(() => vi.fn());
vi.mock('./classes/MemberActionBuilder', () => ({ useMemberActions: () => buildActions }));
vi.mock('./composables/useEditMember', () => ({ useEditMember: () => vi.fn() }));
vi.mock('../fetchers/useMembersObjectFetcher', () => ({ useMembersObjectFetcher: () => ({}) }));

enableAutoUnmount(afterEach);
beforeEach(() => {
    buildActions.mockReset().mockReturnValue({ getActions, deleteRegistration });
});

function createMember(firstName: string) {
    const family = new PlatformFamily({ platform: Platform.create({}) });
    const member = new PlatformMember({
        family,
        member: MemberWithRegistrationsBlob.create({
            details: MemberDetails.create({ firstName, lastName: 'Peeters' }),
        }),
    });
    family.add(member);
    return member;
}

function mountView(member: PlatformMember, context: object = {}) {
    const pop = vi.fn().mockResolvedValue(undefined);
    const present = vi.fn().mockResolvedValue(undefined);
    const empty = defineComponent(() => () => null);

    const wrapper = mount(MemberSegmentedView, {
        props: { member },
        global: {
            stubs: { SegmentedView: true },
            // Registered globally in the apps
            components: { STNavigationBar: defineComponent((_, { slots }) => () => h('div', slots.right?.())) },
            directives: { tooltip: {}, longPress: {} },
            provide: {
                $context: {
                    auth: { hasAccessRight: () => false, canAccessPlatformMember: () => false },
                    organization: null,
                    platform: Platform.create({}),
                    ...context,
                },
                [memberViewLoadersKey as symbol]: {
                    member: async () => ({ default: empty }),
                    details: async () => ({ default: empty }),
                    messages: async () => ({ default: empty }),
                },
                reactive_navigation_pop: pop,
                reactive_navigation_present: present,
                reactive_navigation_show: vi.fn().mockResolvedValue(undefined),
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                    STAMHOOFD: (globalThis as any).STAMHOOFD,
                } as any,
            },
        },
    });

    return { wrapper, pop, present };
}

test('closes when the member it shows is deleted', async () => {
    const member = createMember('Lotte');
    const { pop } = mountView(member);

    await GlobalEventBus.sendEvent('members-deleted', [createMember('Emma'), member]);

    expect(pop).toHaveBeenCalledExactlyOnceWith({ force: true });
});

test('stays open when another member is deleted', async () => {
    const { pop } = mountView(createMember('Lotte'));

    await GlobalEventBus.sendEvent('members-deleted', [createMember('Emma')]);

    expect(pop).not.toHaveBeenCalled();
});

test('opens the menu when its actions still have to load', async () => {
    // The browser clears the target of the click by then
    getActions.mockImplementation(() => new Promise(resolve => setTimeout(() => resolve([]), 20)));
    const { wrapper, present } = mountView(createMember('Lotte'));

    await wrapper.find('.button.icon.more').trigger('click');

    await vi.waitFor(() => expect(present).toHaveBeenCalledOnce());
});

test('unsubscribing a new member only ends the current registrations at this organization that the administrator can change', async () => {
    const organization = Organization.create({ name: 'Koor', privateMeta: OrganizationPrivateMetaData.create({ featureFlags: [attendanceFeatureFlag] }) });
    const other = Organization.create({ name: 'Fanfare' });
    const day = 24 * 60 * 60 * 1000;
    const member = createMember('Amira');
    const register = (name: string, { organizationId, periodId }: { organizationId: string; periodId: string }, daysLeft: number) => {
        const period = RegistrationPeriodBase.create({ id: periodId, startDate: new Date(Date.now() - 300 * day), endDate: new Date(Date.now() + daysLeft * day) });
        const group = Group.create({ organizationId, periodId, type: GroupType.Membership, settings: GroupSettings.create({ name: TranslatedString.create(name), startDate: period.startDate, endDate: new Date(Date.now() - day), period }) });
        member.member.registrations.push(Registration.create({ organizationId, group, groupId: group.id, memberId: member.id, registeredAt: new Date(), groupPrice: group.settings.prices[0] }));
    };
    register('Fanfare', { organizationId: other.id, periodId: other.period.period.id }, 60);
    register('Vorig werkjaar', { organizationId: organization.id, periodId: 'previous' }, -60);
    // The organization already uses the next period, but this one did not end yet
    register('Jeugdkoor', { organizationId: organization.id, periodId: 'ending' }, 60);
    register('Bestuur', { organizationId: organization.id, periodId: 'ending' }, 60);
    const { wrapper } = mountView(member, {
        organization,
        auth: { hasAccessRight: () => false, canAccessPlatformMember: () => true, canAccessMemberOfOrganization: () => true, canAccessRegistration: ({ group }: Registration) => group.settings.name.toString() !== 'Bestuur' },
        authenticatedServer: { request: vi.fn().mockResolvedValue({ data: MemberTrustDetails.create({ registeredAt: new Date() }) }) },
    });
    await vi.waitFor(() => expect(wrapper.findComponent(NewMemberNotice).exists()).toBe(true));

    wrapper.findComponent(NewMemberNotice).vm.$emit('unsubscribe');
    await vi.waitFor(() => expect(deleteRegistration).toHaveBeenCalledExactlyOnceWith([member]));
    const { groups } = buildActions.mock.lastCall![0] as { groups: Group[] };
    expect(groups.map(g => g.settings.name.toString())).toEqual(['Jeugdkoor']);
});
