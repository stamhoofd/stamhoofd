import logoUrl from '@stamhoofd/assets/images/logo/logo-small.png?url';
import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Event, EventMeta, File, Group, GroupSettings, GroupType, Image, Platform, TranslatedString } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import RegistrationInvitationThumbnail from './RegistrationInvitationThumbnail.vue';

const group = Group.create({ settings: GroupSettings.create({ name: TranslatedString.create('Jong Givers') }) });
const global = { provide: { $context: new SessionContext(null, Platform.create({})) } };

test('shows the cover photo of the event', () => {
    const coverPhoto = Image.create({ source: new File({ id: 'cover', server: location.origin, path: logoUrl.replace(/^\//, ''), size: 1000 }) });
    const event = Event.create({ group, meta: EventMeta.create({ coverPhoto }) });
    const container = render(RegistrationInvitationThumbnail, { props: { group, event }, global }).container;

    expect(container.querySelector('img')?.getAttribute('src')).toBe(coverPhoto.getPublicPath());
    expect(container.querySelector('.badge .icon')?.classList.contains('email-filled')).toBe(true);
});

test('shows the thumbnail of the group for an event without a cover photo', () => {
    const container = render(RegistrationInvitationThumbnail, { props: { group, event: Event.create({ group }) }, global }).container;

    expect(container.querySelector('[data-initials]')?.getAttribute('data-initials')).toBe('JG');
    expect(container.querySelector('.badge .icon')?.classList.contains('email-filled')).toBe(true);
});

test('a waiting list has the envelope of the invitation instead of a clock', () => {
    const waitingList = Group.create({ type: GroupType.WaitingList, settings: group.settings });
    const container = render(RegistrationInvitationThumbnail, { props: { group: waitingList }, global }).container;

    expect([...container.querySelectorAll('.badge .icon')].map(icon => icon.classList.contains('email-filled'))).toEqual([true]);
});
