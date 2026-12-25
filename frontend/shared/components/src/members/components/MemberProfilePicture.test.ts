import { MemberDetails, MemberWithRegistrationsBlob, Platform, PlatformFamily, PlatformMember } from '@stamhoofd/structures';
import { render } from 'vitest-browser-vue';
import { expect, test } from 'vitest';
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
