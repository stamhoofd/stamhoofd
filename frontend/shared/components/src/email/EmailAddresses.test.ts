import { EmailInformation } from '@stamhoofd/structures';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import EmailAddresses from './EmailAddresses.vue';

function renderAddresses(emails: string[], { hasFullAccess = true } = {}) {
    const blocked = EmailInformation.create({ email: 'geblokkeerd@demovereniging.be', hardBounce: true });
    return render(EmailAddresses, {
        props: { emails },
        global: {
            provide: {
                $context: {
                    organization: null,
                    auth: { hasFullAccess: () => hasFullAccess, hasPlatformFullAccess: () => false },
                    authenticatedServer: { request: vi.fn().mockResolvedValue({ data: [blocked] }) },
                },
                reactive_navigation_present: vi.fn(),
            },
            directives: { tooltip: {} },
        },
    });
}

test('shows an address that was filled in twice once', async () => {
    const screen = renderAddresses(['an@demovereniging.be', 'tom@demovereniging.be', 'an@demovereniging.be']);

    await expect.element(screen.getByText('tom@demovereniging.be')).toBeVisible();
    expect(screen.container.querySelectorAll('.email-address')).toHaveLength(2);
});

test.each([true, false])('warns about a blocked address, with a button to manage it: %s', async (hasFullAccess) => {
    const { container } = renderAddresses(['an@demovereniging.be', 'geblokkeerd@demovereniging.be'], { hasFullAccess });

    await expect.poll(() => container.querySelectorAll('.icon.warning').length, { timeout: 5000 }).toBe(1);
    const [, blocked] = [...container.querySelectorAll('.email-address')];
    expect(blocked!.querySelector('.icon.warning')).not.toBeNull();
    expect(blocked!.querySelector('.icon.warning')!.closest('button') !== null).toBe(hasFullAccess);
});
