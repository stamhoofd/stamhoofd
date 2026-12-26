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

test('formats a query string that keeps Rison readable and reads back to the same values', async () => {
    vi.stubGlobal('window', { location: new URL('https://stamhoofd.app/') });
    const { formatSearchParams } = await import('./UrlHelper.js');

    const filter = `('$and':!((city:('$contains':'Gent & Brugge')),(name:'it!'s 100% =#+?/@ café 🙂')))`;
    const query = new URLSearchParams([['filter', filter], ['email', 'jan@stamhoofd.be'], ['a b', 'c+d']]);
    const formatted = formatSearchParams(query);

    expect(formatted).toBe(`filter=('$and':!((city:('$contains':'Gent+%26+Brugge')),(name:'it!'s+100%25+%3D%23%2B%3F/@+caf%C3%A9+%F0%9F%99%82')))&email=jan@stamhoofd.be&a+b=c%2Bd`);
    expect([...new URLSearchParams(formatted)]).toEqual([...query]);
    expect([...new URL('https://stamhoofd.app/leden?' + formatted).searchParams]).toEqual([...query]);
});

test.each([
    { path: '/nl-BE/webshop', parts: ['webshop'] },
    { path: '/nl/webshop', parts: ['webshop'] },
    { path: '/31-12', parts: ['31-12'] },
    { path: '/nl-BE/31-12', parts: ['31-12'] },
])('only removes a locale from $path', async ({ path, parts }) => {
    const location = new URL('https://shop.stamhoofd.app' + path);
    vi.stubGlobal('window', { location });
    const { UrlHelper } = await import('./UrlHelper.js');

    expect(new UrlHelper(location.href).getParts()).toEqual(parts);
});
