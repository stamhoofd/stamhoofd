import { SimpleError } from '@stamhoofd/common-errors';
import type { PlatformMember } from '@stamhoofd/structures';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { createTaxCertificateMember } from '#members/testing/createTaxCertificateMember.ts';
import AttendanceVisibilityView from './AttendanceVisibilityView.vue';

const save = vi.hoisted(() => vi.fn());
vi.mock('#members/PlatformFamilyManager.ts', () => ({ usePlatformFamilyManager: () => ({ save }) }));

function renderView({ canChangePicture = false, nickname = null as string | null } = {}) {
    const { member, organization } = createTaxCertificateMember();
    Object.assign(member.member.details, { firstName: 'Mats', nickname });
    const pop = vi.fn().mockResolvedValue(undefined);
    const onSaved = vi.fn().mockResolvedValue(undefined);
    save.mockReset();
    save.mockResolvedValue(undefined);
    const screen = render(AttendanceVisibilityView, {
        props: { member, isSelf: false, canChangePicture, onSaved },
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
    await screen.getByTestId('attendance-visible').click();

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
    await screen.getByTestId('attendance-visible').click();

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
