import { afterEach, expect, test, vi } from 'vitest';

afterEach(() => {
    vi.unstubAllGlobals();
});

test.each(['capacitor://stamhoofd.app', 'https://stamhoofd.app'])(
    'builds an HTTPS dashboard URL from %s',
    async (origin) => {
        const location = new URL(`${origin}/beheerders/scouts/instellingen/betaalmethodes?tab=stripe#onboarding`);
        vi.stubGlobal('window', { location });
        const { UrlHelper } = await import('./UrlHelper.js');
        const helper = new UrlHelper(location.href);
        const searchParams = helper.getSearchParams();
        searchParams.append('recheck-stripe-account', 'account-id');

        helper.setDomain('dashboard.stamhoofd.be');
        searchParams.set('tab', 'stripe-details');

        expect(helper.getFullHref()).toBe('https://dashboard.stamhoofd.be/beheerders/scouts/instellingen/betaalmethodes?tab=stripe-details&recheck-stripe-account=account-id#onboarding');
    },
);

test('preserves the port and live search parameters when changing an HTTPS host', async () => {
    const location = new URL('https://stamhoofd.app:8443/settings');
    vi.stubGlobal('window', { location });
    const { UrlHelper } = await import('./UrlHelper.js');
    const helper = new UrlHelper(location.href);
    const searchParams = helper.getSearchParams();

    helper.setDomain('dashboard.stamhoofd.be');
    searchParams.set('tab', 'stripe');

    expect(helper.getFullHref()).toBe('https://dashboard.stamhoofd.be:8443/settings?tab=stripe');
});
