import type { Page } from '@playwright/test';

/**
 * Give this page a software authenticator, so the passkey flows can run unattended:
 * Chromium answers navigator.credentials itself instead of handing the ceremony to the
 * operating system. It behaves like a phone that is already unlocked, and it keeps the
 * passkeys it creates across navigations of this page.
 *
 * A page has at most one internal authenticator: use `usb` for a second one.
 *
 * Chromium only, which is the only browser these tests run in.
 */
export async function installVirtualAuthenticator(page: Page, { hasPrf = false, transport = 'internal' as 'internal' | 'usb' } = {}) {
    const client = await page.context().newCDPSession(page);
    await client.send('WebAuthn.enable');
    const { authenticatorId } = await client.send('WebAuthn.addVirtualAuthenticator', {
        options: {
            protocol: 'ctap2',
            transport,
            hasResidentKey: true,
            hasPrf,
            hasUserVerification: true,
            isUserVerified: true,
            automaticPresenceSimulation: true,
        },
    });

    return {
        /** Whether somebody touches this authenticator when a page asks it. */
        async setTouched(enabled: boolean) {
            await client.send('WebAuthn.setAutomaticPresenceSimulation', { authenticatorId, enabled });
        },
    };
}
