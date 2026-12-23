import { MemberDetails, MemberWithRegistrationsBlob, Organization, Platform, PlatformFamily, PlatformMember } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import MemberThumbnail from './MemberThumbnail.vue';

const family = new PlatformFamily({ platform: Platform.create({}), contextOrganization: Organization.create({}) });
const member = new PlatformMember({
    family,
    member: MemberWithRegistrationsBlob.create({ details: MemberDetails.create({ firstName: 'Anne Marie', lastName: 'Peeters' }) }),
});

test('shows the letters of the first name of a member without registrations', () => {
    const container = render(MemberThumbnail, { props: { member } }).container;

    expect(container.querySelector('[data-initials]')?.getAttribute('data-initials')).toBe('AM');
    expect(container.querySelector('.badge')).toBeNull();
});

test('a badge is small and gray, unless it has a variant', () => {
    const gray = render(MemberThumbnail, { props: { member, badge: { icon: 'clock' } } }).container;
    expect(gray.querySelector('.badge .icon')?.getAttribute('data-badge-color')).toBe('gray');
    expect(gray.querySelector('.badge')?.getAttribute('data-size')).toBe('small');

    const red = render(MemberThumbnail, { props: { member, badge: { icon: 'canceled', variant: 'error' } } }).container;
    expect(red.querySelector('.badge .icon')?.getAttribute('data-variant')).toBe('error');
});
