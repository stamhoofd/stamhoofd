import { SimpleError } from '@stamhoofd/common-errors';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { MemberDetails, MemberWithRegistrationsBlob, Organization, Platform, PlatformFamily, PlatformMember } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import type { Mock } from 'vitest';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import JudicialRecordNotAdmittedView from './JudicialRecordNotAdmittedView.vue';

afterEach(() => {
    vi.restoreAllMocks();
});

function createMember() {
    const platform = Platform.create({});
    const organization = Organization.create({ name: 'Testgroep' });
    const family = new PlatformFamily({ platform, contextOrganization: organization });

    const member = new PlatformMember({
        family,
        member: MemberWithRegistrationsBlob.create({
            organizationId: organization.id,
            details: MemberDetails.create({
                firstName: 'Lotte',
                lastName: 'Peeters',
                birthDay: new Date(Date.UTC(1990, 3, 5)),
            }),
        }),
    });
    family.add(member);

    return member;
}

function renderView({ removeHandler = vi.fn<() => Promise<void>>().mockResolvedValue(undefined) }: { removeHandler?: Mock<() => Promise<void>> } = {}) {
    const dismiss = vi.fn().mockResolvedValue(undefined);
    const removedHandler = vi.fn().mockResolvedValue(undefined);

    render(JudicialRecordNotAdmittedView, {
        props: { member: createMember(), removeHandler, removedHandler },
        global: {
            provide: {
                $context: { organization: Organization.create({ name: 'Testgroep' }) },
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_dismiss: dismiss,
                reactive_navigation_present: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_show: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_push: vi.fn().mockResolvedValue(undefined),
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                    STAMHOOFD: (globalThis as any).STAMHOOFD,
                    $isMobile: false,
                    $isPhone: false,
                } as any,
            },
        },
    });

    return { dismiss, removeHandler, removedHandler };
}

function button(testId: string) {
    return document.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`)!;
}

/** The remove button only becomes available after a short delay, so the reviewer reads the screen first. */
async function waitUntilRemovable() {
    await expect.poll(() => button('judicial-record-remove').disabled, { timeout: 4_000 }).toBe(false);
}

test('talks about the member by name', () => {
    renderView();

    expect(document.body.textContent).toContain('Lotte niet toelaten?');
    expect(document.body.textContent).toContain('Bespreek de beslissing met Lotte');
});

test.each(['organization', 'platform'] as const)('uses the right name in %s mode', (mode) => {
    TestUtils.setEnvironment('userMode', mode);
    renderView();

    const text = document.body.textContent;
    expect(text).toContain(mode === 'organization' ? 'binnen Testgroep' : 'binnen #koepel');
    expect(text).toContain('verwijdert #platform het uittreksel volledig');
    expect(text).toContain('#platform beschouwt het uittreksel');
    expect(text).toContain('er komt nooit ‘Goedgekeurd’');
});

test('only lets the extract be removed after a delay', async () => {
    const { removeHandler } = renderView();

    expect(button('judicial-record-remove').disabled).toBe(true);
    button('judicial-record-remove').click();
    expect(removeHandler).not.toHaveBeenCalled();

    await waitUntilRemovable();
});

test('removes the extract, closes, and then lets the review move on', async () => {
    const { dismiss, removeHandler, removedHandler } = renderView();
    await waitUntilRemovable();

    button('judicial-record-remove').click();

    await expect.poll(() => removedHandler).toHaveBeenCalled();
    expect(removeHandler).toHaveBeenCalledTimes(1);
    expect(dismiss).toHaveBeenCalled();
});

test('shows why the backend refused, and stays open so the reviewer can finish later', async () => {
    const show = vi.spyOn(Toast.prototype, 'show').mockReturnThis();
    const { dismiss, removedHandler } = renderView({
        removeHandler: vi.fn<() => Promise<void>>().mockRejectedValue(new SimpleError({
            code: 'judicial_record_still_required',
            message: 'Still required',
            human: 'Lotte heeft nog een functie waarvoor een uittreksel vereist is.',
        })),
    });
    await waitUntilRemovable();

    button('judicial-record-remove').click();

    await expect.poll(() => show).toHaveBeenCalled();
    expect(dismiss).not.toHaveBeenCalled();
    expect(removedHandler).not.toHaveBeenCalled();
});

test('finishing later closes without removing anything', async () => {
    const { dismiss, removeHandler } = renderView();

    button('judicial-record-finish-later').click();

    await expect.poll(() => dismiss).toHaveBeenCalled();
    expect(removeHandler).not.toHaveBeenCalled();
});
