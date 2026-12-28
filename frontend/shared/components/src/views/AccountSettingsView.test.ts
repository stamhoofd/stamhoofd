import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { LoginMethod, LoginMethodConfig, Platform, UserWithMembers } from '@stamhoofd/structures';
import { afterEach, expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';

import AccountSettingsView from './AccountSettingsView.vue';

afterEach(() => vi.restoreAllMocks());

test.each([
    ['is emptied', ''],
    ['holds an address on a blocked domain', 'user@blocked.example'],
])('keeps the email field usable while it %s', async (_, value) => {
    const platform = Platform.create({});
    platform.config.loginMethods.set(LoginMethod.Password, LoginMethodConfig.create({ blocklist: ['blocked.example'] }));
    const context = new SessionContext(null, platform);
    context.user = UserWithMembers.create({ email: 'user@example.com', hasPassword: true });
    vi.spyOn(context, 'fetchUser').mockResolvedValue(undefined as any);

    const errorHandler = vi.fn();
    const result = render(AccountSettingsView, {
        global: {
            provide: {
                $context: context,
                $platform: platform,
                reactive_navigation_pop: vi.fn(),
                reactive_navigation_dismiss: vi.fn(),
                reactive_navigation_present: vi.fn(),
                reactive_navigation_show: vi.fn(),
            },
            config: {
                globalProperties: { $t: (key: string) => key, $context: context, $isMobile: false } as any,
                errorHandler,
            },
            directives: { tooltip: {}, autofocus: {} },
        },
    });

    const input = () => result.container.querySelector<HTMLInputElement>('[data-testid=email-input]')!;
    await expect.poll(() => input()?.disabled).toBe(false);

    await userEvent.fill(input(), value);
    await expect.poll(() => input().value).toBe(value);
    expect(errorHandler).not.toHaveBeenCalled();
    expect(input().disabled).toBe(false);

    await userEvent.fill(input(), 'new@example.com');
    await expect.poll(() => input().value).toBe('new@example.com');
    expect(input().disabled).toBe(false);
});
