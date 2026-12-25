import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import type { PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { MemberDetails, MembersBlob, MemberWithRegistrationsBlob, Organization, Platform, PlatformFamily, PlatformMember } from '@stamhoofd/structures';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import ViewMemberUnverifiedBox from './ViewMemberUnverifiedBox.vue';

afterEach(() => {
    vi.restoreAllMocks();
});

function renderBox({ hasFullAccess = true } = {}) {
    const platform = Platform.create({});
    const organization = Organization.create({});
    const family = new PlatformFamily({ platform, contextOrganization: organization });
    const blob = MemberWithRegistrationsBlob.create({
        details: MemberDetails.create({
            firstName: 'Lotte',
            unverifiedEmails: ['oma@demovereniging.be', 'oma@demovereniging.be'],
            unverifiedPhones: ['+32 476 78 90 12'],
        }),
    });
    const member = new PlatformMember({ family, member: blob });
    family.add(member);

    const request = vi.fn().mockResolvedValue({ data: MembersBlob.create({ members: [blob], organizations: [] }) });
    const screen = render(ViewMemberUnverifiedBox, {
        props: { member },
        global: {
            provide: {
                $context: { platform, organization, user: null, auth: { hasFullAccess: () => hasFullAccess }, authenticatedServer: { request } },
            },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
        },
    });
    return { screen, request, member };
}

test('shows every value once, and only someone with full access can delete it', () => {
    const { screen } = renderBox({ hasFullAccess: false });

    expect(screen.container.querySelectorAll('dt')).toHaveLength(2);
    expect(screen.container.querySelector('.icon.trash')).toBeNull();
});

test('deletes a value after a confirmation', async () => {
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(false);
    const { screen, request, member } = renderBox();
    const button = screen.container.querySelector<HTMLButtonElement>('.icon.trash')!;

    button.click();
    await expect.poll(() => confirm.mock.calls.length).toBe(1);
    expect(request).not.toHaveBeenCalled();

    confirm.mockResolvedValue(true);
    button.click();
    await expect.poll(() => request.mock.calls.length).toBe(1);
    const patches = request.mock.calls[0]![0].body as PatchableArrayAutoEncoder<MemberWithRegistrationsBlob>;
    const [patch] = patches.getPatches();
    expect(patch!.id).toBe(member.id);
    // Also the second copy of the same address
    expect((patch!.details as any).unverifiedEmails.applyTo(['oma@demovereniging.be', 'opa@demovereniging.be', 'oma@demovereniging.be'])).toEqual(['opa@demovereniging.be']);
});
