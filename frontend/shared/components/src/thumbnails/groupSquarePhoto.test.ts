import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { DefaultAgeGroup, File, Group, GroupSettings, Image, MemberDetails, MemberWithRegistrationsBlob, Organization, Platform, PlatformConfig, PlatformFamily, PlatformMember, Registration, Resolution, TranslatedString } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import type { Component } from 'vue';
import { h } from 'vue';
import logoUrl from '@stamhoofd/assets/images/logo/logo-small.png?url';
import { getGroupSquarePhoto } from './groupSquarePhoto';
import GroupThumbnail from './GroupThumbnail.vue';
import MemberThumbnail from './MemberThumbnail.vue';
import RegistrationGroupThumbnail from './RegistrationGroupThumbnail.vue';

/** A bundled image, so it loads in the browser. */
function createImage(path: string) {
    const file = new File({ id: path, server: location.origin, path, size: 1000 });
    return Image.create({ source: file, resolutions: [new Resolution({ file, width: 250, height: 250 })] });
}

const logoPath = logoUrl.replace(/^\//, '');
const defaultAgeGroupPhoto = createImage(logoPath);
const withPhoto = DefaultAgeGroup.create({ names: ['Kapoenen'], squarePhoto: defaultAgeGroupPhoto });
const withoutPhoto = DefaultAgeGroup.create({ names: ['Welpen'] });
const platform = Platform.create({ config: PlatformConfig.create({ defaultAgeGroups: [withPhoto, withoutPhoto] }) });

function createGroup({ defaultAgeGroupId = null, squarePhoto = null }: { defaultAgeGroupId?: string | null; squarePhoto?: Image | null }) {
    return Group.create({ defaultAgeGroupId, settings: GroupSettings.create({ name: TranslatedString.create('Kapoenen'), squarePhoto }) });
}

describe('getGroupSquarePhoto', () => {
    test('uses the square photo of the default age group of a group without one', () => {
        expect(getGroupSquarePhoto(createGroup({ defaultAgeGroupId: withPhoto.id }), platform)).toBe(defaultAgeGroupPhoto);
    });

    test('keeps the square photo of the group itself', () => {
        const photo = createImage('eigen-foto.png');
        expect(getGroupSquarePhoto(createGroup({ defaultAgeGroupId: withPhoto.id, squarePhoto: photo }), platform)).toBe(photo);
    });

    test('is null without a default age group, or when the default age group has none', () => {
        expect(getGroupSquarePhoto(createGroup({}), platform)).toBeNull();
        expect(getGroupSquarePhoto(createGroup({ defaultAgeGroupId: withoutPhoto.id }), platform)).toBeNull();
        expect(getGroupSquarePhoto(createGroup({ defaultAgeGroupId: 'deleted' }), platform)).toBeNull();
    });
});

describe('avatars of a group without a square photo', () => {
    function renderAvatar(component: Component, group: Group) {
        return render(() => h('div', { style: 'width: 40px' }, [h(component, { group })]), {
            global: {
                provide: { $context: new SessionContext(null, platform) },
                directives: { color: {}, tooltip: {} },
            },
        }).container;
    }

    test.each([
        ['GroupThumbnail', GroupThumbnail],
        ['RegistrationGroupThumbnail', RegistrationGroupThumbnail],
    ])('%s shows the square photo of the default age group', async (_, component) => {
        const container = renderAvatar(component, createGroup({ defaultAgeGroupId: withPhoto.id }));
        await expect.poll(() => container.querySelector('img')?.getAttribute('src')).toBe(location.origin + '/' + logoPath);
    });

    test.each([
        ['GroupThumbnail', GroupThumbnail],
        ['RegistrationGroupThumbnail', RegistrationGroupThumbnail],
    ])('%s shows the letters of a group whose default age group has no square photo', (_, component) => {
        const container = renderAvatar(component, createGroup({ defaultAgeGroupId: withoutPhoto.id }));
        expect(container.querySelector('img')).toBeNull();
        expect(container.querySelector('[data-initials]')?.getAttribute('data-initials')).toBe('K');
    });

    test('MemberThumbnail shows the square photo of the default age group of the only group of a member', async () => {
        const organization = Organization.create({});
        const group = createGroup({ defaultAgeGroupId: withPhoto.id });
        group.organizationId = organization.id;
        group.periodId = organization.period.period.id;
        const family = new PlatformFamily({ platform, contextOrganization: organization });
        const member = new PlatformMember({
            family,
            member: MemberWithRegistrationsBlob.create({
                details: MemberDetails.create({ firstName: 'Anne', lastName: 'Peeters' }),
                registrations: [Registration.create({ group, groupPrice: group.settings.prices[0], organizationId: organization.id, registeredAt: new Date() })],
            }),
        });
        family.add(member);

        const container = render(() => h('div', { style: 'width: 40px' }, [h(MemberThumbnail, { member, badge: { icon: 'canceled' } })])).container;
        await expect.poll(() => container.querySelector('img')?.getAttribute('src')).toBe(location.origin + '/' + logoPath);
        expect(container.querySelector('.st-thumbnail')?.getAttribute('data-fit')).toBe('full');
        expect(container.querySelector('.badge')?.getAttribute('data-size')).toBe('medium');
    });
});
