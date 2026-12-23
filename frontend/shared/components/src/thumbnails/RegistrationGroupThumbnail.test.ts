import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { File, Group, GroupSettings, GroupType, Image, Organization, OrganizationMetaData, Platform, Resolution, TranslatedString } from '@stamhoofd/structures';
import logoUrl from '@stamhoofd/assets/images/logo/logo-small.png?url';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import RegistrationGroupThumbnail from './RegistrationGroupThumbnail.vue';

const file = new File({ id: 'logo', server: location.origin, path: logoUrl.replace(/^\//, ''), size: 1000 });
const logo = Image.create({ source: file, resolutions: [new Resolution({ file, width: 250, height: 250 })] });

function createGroup(type = GroupType.Membership, coverPhoto: Image | null = null) {
    return Group.create({ type, settings: GroupSettings.create({ name: TranslatedString.create('Jong Givers'), coverPhoto }) });
}

function renderThumbnail(props: InstanceType<typeof RegistrationGroupThumbnail>['$props']) {
    return render(RegistrationGroupThumbnail, {
        props,
        global: { provide: { $context: new SessionContext(null, Platform.create({})) } },
    }).container;
}

test('fills the square with a cover photo', () => {
    const organization = Organization.create({ meta: OrganizationMetaData.create({ squareLogo: logo }) });
    const cover = Image.create({ source: new File({ id: 'cover', server: location.origin, path: logoUrl.replace(/^\//, '') + '?cover', size: 1000 }) });
    const container = renderThumbnail({ group: createGroup(GroupType.Membership, cover), organization });

    expect(container.querySelector('img')?.getAttribute('src')).toBe(cover.getPublicPath());
    expect(container.querySelector('.st-thumbnail')?.getAttribute('data-fit')).toBe('cover');
});

test('shows the whole logo of the organization of a group without a photo', () => {
    const organization = Organization.create({ meta: OrganizationMetaData.create({ squareLogo: logo }) });
    const container = renderThumbnail({ group: createGroup(), organization });

    expect(container.querySelector('img')?.getAttribute('src')).toBe(logo.getPublicPath());
    expect(container.querySelector('.st-thumbnail')?.getAttribute('data-fit')).toBe('full');
});

test('shows the letters of a group when its organization has no logo either', () => {
    const container = renderThumbnail({ group: createGroup(), organization: Organization.create({ name: 'Scouts' }) });

    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('[data-initials]')?.getAttribute('data-initials')).toBe('JG');
});

test('shows a count or progress in the corner of a group without a badge', () => {
    expect(renderThumbnail({ group: createGroup(), badge: null, count: 3 }).querySelector('.st-count-badge')?.textContent).toBe('3');
    expect(renderThumbnail({ group: createGroup(), badge: null, progress: 0.5 }).querySelector('.st-progress-ring')).not.toBeNull();
});

test('a waiting list has a clock, unless another badge or none is set', () => {
    const group = createGroup(GroupType.WaitingList);

    expect(renderThumbnail({ group }).querySelector('.badge .icon')?.classList.contains('clock')).toBe(true);
    expect(renderThumbnail({ group, badge: { icon: 'sync' } }).querySelector('.badge .icon')?.classList.contains('sync')).toBe(true);
    expect(renderThumbnail({ group, badge: null }).querySelector('.badge')).toBeNull();
    expect(renderThumbnail({ group: createGroup() }).querySelector('.badge')).toBeNull();
});
