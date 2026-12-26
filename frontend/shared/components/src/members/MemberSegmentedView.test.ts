import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus';
import { MemberDetails, MemberWithRegistrationsBlob, Platform, PlatformFamily, PlatformMember } from '@stamhoofd/structures';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, expect, test, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { memberViewLoadersKey } from '#members/memberViewLoaders.ts';
import MemberSegmentedView from './MemberSegmentedView.vue';

const getActions = vi.hoisted(() => vi.fn());
vi.mock('./classes/MemberActionBuilder', () => ({ useMemberActions: () => () => ({ getActions }) }));
vi.mock('./composables/useEditMember', () => ({ useEditMember: () => vi.fn() }));
vi.mock('../fetchers/useMembersObjectFetcher', () => ({ useMembersObjectFetcher: () => ({}) }));

enableAutoUnmount(afterEach);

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

function mountView(member: PlatformMember) {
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
