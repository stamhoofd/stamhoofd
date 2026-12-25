import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus';
import { MemberDetails, MemberWithRegistrationsBlob, Platform, PlatformFamily, PlatformMember } from '@stamhoofd/structures';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, expect, test, vi } from 'vitest';
import { defineComponent } from 'vue';
import { memberViewLoadersKey } from '#members/memberViewLoaders.ts';
import MemberSegmentedView from './MemberSegmentedView.vue';

vi.mock('./classes/MemberActionBuilder', () => ({ useMemberActions: () => vi.fn() }));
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
    const empty = defineComponent(() => () => null);

    mount(MemberSegmentedView, {
        props: { member },
        global: {
            stubs: { SegmentedView: true },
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
                reactive_navigation_present: vi.fn().mockResolvedValue(undefined),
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

    return pop;
}

test('closes when the member it shows is deleted', async () => {
    const member = createMember('Lotte');
    const pop = mountView(member);

    await GlobalEventBus.sendEvent('members-deleted', [createMember('Emma'), member]);

    expect(pop).toHaveBeenCalledExactlyOnceWith({ force: true });
});

test('stays open when another member is deleted', async () => {
    const pop = mountView(createMember('Lotte'));

    await GlobalEventBus.sendEvent('members-deleted', [createMember('Emma')]);

    expect(pop).not.toHaveBeenCalled();
});
