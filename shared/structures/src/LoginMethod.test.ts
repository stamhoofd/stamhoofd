import { describe, expect, it } from 'vitest';

import { LoginMethodConfig } from './LoginMethod.js';

describe('LoginMethodConfig.isEnabledForEmail', () => {
    it('matches the domain with the lists, without looking at capitals', () => {
        const blocked = LoginMethodConfig.create({ blocklist: ['Example.com'] });
        expect(blocked.isEnabledForEmail('user@EXAMPLE.com')).toBe(false);
        expect(blocked.isEnabledForEmail('user@other.com')).toBe(true);

        const allowed = LoginMethodConfig.create({ allowlist: ['Example.com'] });
        expect(allowed.isEnabledForEmail('user@EXAMPLE.com')).toBe(true);
        expect(allowed.isEnabledForEmail('user@other.com')).toBe(false);
    });

    it.each(['', 'user', 'user@'])('refuses "%s", which has no domain', (email) => {
        expect(LoginMethodConfig.create({}).isEnabledForEmail(email)).toBe(false);
    });

    it('refuses an address with more than one at sign, as its domain is ambiguous', () => {
        const blocked = LoginMethodConfig.create({ blocklist: ['example.com'] });
        expect(blocked.isEnabledForEmail('user@other.com@example.com')).toBe(false);

        const allowed = LoginMethodConfig.create({ allowlist: ['example.com'] });
        expect(allowed.isEnabledForEmail('user@example.com@outside.com')).toBe(false);
    });
});
