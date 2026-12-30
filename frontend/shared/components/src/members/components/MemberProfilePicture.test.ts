import { BooleanStatus, File, Image, MemberDetails, MemberWithRegistrationsBlob, Platform, PlatformFamily, PlatformMember } from '@stamhoofd/structures';
import { attendanceFeatureFlag } from '@stamhoofd/structures/helpers/attendanceFeature.js';
import { render } from 'vitest-browser-vue';
import { expect, test, vi } from 'vitest';
import { h, nextTick, ref } from 'vue';
import MemberProfilePicture from './MemberProfilePicture.vue';

test.each([[true, 1], [false, 0]])('the picture is a button only when the member can be edited (%s)', (editable, buttons) => {
    const platform = Platform.create({});
    const family = new PlatformFamily({ platform });
    const member = new PlatformMember({
        family,
        member: MemberWithRegistrationsBlob.create({ details: MemberDetails.create({ firstName: 'Lotte', lastName: 'Peeters' }) }),
    });
    family.add(member);

    const { container } = render(MemberProfilePicture, {
        props: { member, editable },
        global: {
            directives: { tooltip: {} },
            provide: { $context: { organization: null, platform, user: null }, stamhoofd_app: 'dashboard' },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
        },
    });

    expect(container.querySelector('[data-initials]')).not.toBeNull();
    expect(container.querySelectorAll('button')).toHaveLength(buttons);
});

const picture = Image.create({ source: new File({ id: 'a', server: 'https://example.com', path: 'a', size: 1 }) });
const visible = BooleanStatus.create({ value: true });

test.each([
    ['a parent', {}, true],
    ['an administrator', { app: 'dashboard' }, false],
    ['an administrator who looks at the account', { user: { impersonatedBy: { id: 'admin', email: 'admin@example.com' } } }, false],
    ['a parent of an anonymous member', { showInAttendances: null }, false],
    ['a parent without a picture', { profilePicture: null }, false],
    ['a parent without attendance', { flags: [] }, false],
])('whether %s can choose who sees the picture', (_, { app = 'registration', user = null, flags = [attendanceFeatureFlag], showInAttendances = visible, profilePicture = picture }: { app?: string; user?: object | null; flags?: string[]; showInAttendances?: BooleanStatus | null; profilePicture?: Image | null }, expected) => {
    const platform = Platform.create({});
    platform.config.featureFlags = flags;
    const family = new PlatformFamily({ platform });
    const member = new PlatformMember({
        family,
        member: MemberWithRegistrationsBlob.create({ details: MemberDetails.create({ firstName: 'Lotte', lastName: 'Peeters', profilePicture, showInAttendances }) }),
    });
    family.add(member);

    const picker = vi.fn((_: { menu: boolean; menuItems: unknown[] }) => null);
    render(MemberProfilePicture, {
        props: { member, editable: true },
        global: {
            directives: { tooltip: {} },
            stubs: { ProfilePictureButton: { props: ['menu', 'menuItems'], render(this: any) { return picker({ menu: this.menu, menuItems: this.menuItems }); } } },
            provide: { $context: { organization: null, platform, user }, stamhoofd_app: app },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
        },
    });

    const { menu, menuItems } = picker.mock.calls[0][0];
    expect([menu, menuItems.length]).toEqual([expected, expected ? 1 : 0]);
});

test.each([
    ['a submenu with a picture', { profilePicture: picture }, { name: 'Profielfoto', items: ['Andere foto kiezen', 'Bijsnijden', 'Foto verwijderen'] }],
    ['one action without a picture', { profilePicture: null }, { name: 'Profielfoto toevoegen', items: undefined }],
    ['nothing when the member can not be edited', { profilePicture: picture, editable: false }, null],
])('the menu of the view gets %s', async (_, { profilePicture, editable = true }: { profilePicture: Image | null; editable?: boolean }, expected) => {
    const platform = Platform.create({});
    const family = new PlatformFamily({ platform });
    const member = new PlatformMember({
        family,
        member: MemberWithRegistrationsBlob.create({ details: MemberDetails.create({ firstName: 'Lotte', lastName: 'Peeters', profilePicture }) }),
    });
    family.add(member);
    const component = ref<InstanceType<typeof MemberProfilePicture> | null>(null);

    render(() => h(MemberProfilePicture, { ref: component, member, editable }), {
        global: {
            directives: { tooltip: {} },
            provide: { $context: { organization: null, platform, user: null }, stamhoofd_app: 'dashboard' },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
        },
    });
    await nextTick();

    const action = component.value!.viewAction;
    expect(action && { name: action.name, items: action.childMenu?.items.flat().map(item => item.name) }).toEqual(expected);
});
