import { SimpleError } from '@stamhoofd/common-errors';
import type { PlatformMember } from '@stamhoofd/structures';
import { File, Image } from '@stamhoofd/structures';
import { ProfilePictureConsent } from '@stamhoofd/structures/members/ProfilePictureConsent.js';
import { OwnAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { createTaxCertificateMember } from '#members/testing/createTaxCertificateMember.ts';
import AttendanceVisibilityView from './AttendanceVisibilityView.vue';

const save = vi.hoisted(() => vi.fn());
vi.mock('#members/PlatformFamilyManager.ts', () => ({ usePlatformFamilyManager: () => ({ save }) }));

const image = Image.create({ source: new File({ id: 'a', server: 'https://example.com', path: 'a', size: 1 }) });

function renderView({ canChangePicture = false, nickname = null as string | null, picture = null as Image | null, needsPictureConsent = false, isEditing = false, showInAttendances = null as boolean | null, pictureConsent = null as boolean | null } = {}) {
    const { member, organization } = createTaxCertificateMember();
    Object.assign(member.member.details, { firstName: 'Mats', nickname, profilePicture: picture, profilePictureConsent: picture && pictureConsent !== null ? ProfilePictureConsent.create({ pictureId: picture.id, value: pictureConsent }) : null });
    const pop = vi.fn().mockResolvedValue(undefined);
    const onSaved = vi.fn().mockResolvedValue(undefined);
    save.mockReset();
    save.mockResolvedValue(undefined);
    const screen = render(AttendanceVisibilityView, {
        props: { member, attendance: OwnAttendance.create({ eventId: 'event', memberId: member.id, picture, needsPictureConsent, showInAttendances }), canChangePicture, isEditing, onSaved },
        global: {
            provide: { reactive_navigation_pop: pop, $context: { organization } },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
            directives: { tooltip: {} },
        },
    });
    const getSaved = () => (save.mock.calls[0][0] as PlatformMember[])[0].patchedMember.details;
    return { screen, member, pop, onSaved, getSaved };
}

test('shows the first name until a nickname is filled in', async () => {
    const { screen, pop, onSaved, getSaved } = renderView();
    const nickname = screen.getByTestId('attendance-nickname-input');
    await expect.element(nickname).toHaveAttribute('placeholder', 'Mats');
    await nickname.fill(' Bever ');
    await screen.getByTestId('attendance-name').click();

    await vi.waitFor(() => expect(pop).toHaveBeenCalledOnce());
    expect(onSaved).toHaveBeenCalledOnce();
    expect(getSaved()).toMatchObject({ nickname: 'Bever', showInAttendances: { value: true } });
});

test('stays anonymous without a nickname', async () => {
    const { screen, pop, getSaved } = renderView();
    await screen.getByTestId('attendance-anonymous').click();
    await vi.waitFor(() => expect(pop).toHaveBeenCalledOnce());
    expect(getSaved()).toMatchObject({ nickname: null, showInAttendances: { value: false } });
});

test('keeps what was filled in, and does not change the member, when saving fails', async () => {
    const { screen, member, pop } = renderView({ nickname: 'Bever' });
    save.mockRejectedValue(new SimpleError({ code: 'invalid_field', message: 'Geen toegang' }));
    await screen.getByTestId('attendance-nickname-input').fill('Otter');
    await screen.getByTestId('attendance-name').click();

    await expect.element(screen.getByText('Geen toegang')).toBeVisible();
    await expect.element(screen.getByTestId('attendance-nickname-input')).toHaveValue('Otter');
    expect(pop).not.toHaveBeenCalled();
    expect(member.patchedMember.details).toMatchObject({ nickname: 'Bever', showInAttendances: null });
});

test('only asks for a picture where profile pictures are turned on', async () => {
    const { screen } = renderView();
    await expect.element(screen.getByTestId('profile-picture-input')).not.toBeInTheDocument();
    await screen.unmount();
    await expect.element(renderView({ canChangePicture: true }).screen.getByTestId('profile-picture-input')).toBeVisible();
});

test.each([
    ['attendance-picture', { showInAttendances: { value: true }, profilePictureConsent: { pictureId: image.id, value: true } }],
    ['attendance-name', { showInAttendances: { value: true }, profilePictureConsent: { pictureId: image.id, value: false } }],
    ['attendance-anonymous', { showInAttendances: { value: false }, profilePictureConsent: null }],
])('with a picture, %s is a separate choice', async (button, saved) => {
    const { screen, pop, getSaved } = renderView({ canChangePicture: true, picture: image });
    await screen.getByTestId(button).click();
    await vi.waitFor(() => expect(pop).toHaveBeenCalledOnce());
    expect(getSaved()).toMatchObject(saved);
});

test('only asks about the picture after it was replaced', async () => {
    const { screen, pop, getSaved } = renderView({ canChangePicture: true, picture: image, needsPictureConsent: true });
    await expect.element(screen.getByTestId('attendance-anonymous')).not.toBeInTheDocument();
    await screen.getByTestId('attendance-name').click();
    await vi.waitFor(() => expect(pop).toHaveBeenCalledOnce());
    expect(getSaved()).toMatchObject({ showInAttendances: { value: true }, profilePictureConsent: { pictureId: image.id, value: false } });
});

test('someone who changes their choice can become anonymous, also when the picture is new', async () => {
    const { screen, getSaved, pop } = renderView({ canChangePicture: true, picture: image, needsPictureConsent: true, showInAttendances: true, isEditing: true });
    await screen.getByTestId('attendance-anonymous').click();
    await vi.waitFor(() => expect(pop).toHaveBeenCalledOnce());
    expect(getSaved()).toMatchObject({ showInAttendances: { value: false } });
});

test.each([
    [{ showInAttendances: null }, 'attendance-picture'],
    [{ showInAttendances: false }, 'attendance-anonymous'],
    [{ showInAttendances: true, pictureConsent: false }, 'attendance-name'],
    [{ showInAttendances: true, pictureConsent: true }, 'attendance-picture'],
])('highlights the current choice: %o', async (options, button) => {
    const { screen } = renderView({ canChangePicture: true, picture: image, isEditing: true, ...options });
    await expect.element(screen.getByTestId(button)).toHaveClass('primary');
    expect(screen.container.querySelectorAll('.primary')).toHaveLength(1);
});

test('stays open while the choice is being saved', async () => {
    const { screen, pop } = renderView({ isEditing: true, showInAttendances: true });
    let finish = () => {};
    save.mockReturnValue(new Promise<void>((resolve) => {
        finish = resolve;
    }));
    const view = screen.container.querySelector('[data-testid="attendance-visibility-view"]') as any;
    const { shouldNavigateAway } = view.__vueParentComponent.exposed;
    await expect(shouldNavigateAway()).resolves.toBe(true);
    await screen.getByTestId('attendance-anonymous').click();
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
    await expect(shouldNavigateAway()).resolves.toBe(false);
    finish();
    await vi.waitFor(() => expect(pop).toHaveBeenCalledOnce());
});

test('a picture that was replaced since is not the current choice', async () => {
    const { screen } = renderView({ isEditing: true, showInAttendances: true, picture: image, pictureConsent: true, needsPictureConsent: true });
    await expect.element(screen.getByTestId('attendance-name')).toHaveClass('primary');
});
