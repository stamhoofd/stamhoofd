import { LoginHelper } from '@stamhoofd/frontend-application/LoginHelper';
import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Platform, UserWithMembers } from '@stamhoofd/structures';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import ChangePasswordView from './ChangePasswordView.vue';

afterEach(() => vi.restoreAllMocks());

function renderView(hasPassword: boolean) {
    const context = new SessionContext(null, Platform.create({}));
    context.user = UserWithMembers.create({ email: 'gebruiker@test.invalid', hasPassword });

    return render(ChangePasswordView, {
        global: {
            provide: { $context: context, reactive_navigation_pop: vi.fn(), reactive_navigation_dismiss: vi.fn(), reactive_navigation_present: vi.fn() },
            stubs: { PasswordStrength: true },
            config: { globalProperties: { $t: (key: string) => key, $context: context } as any },
        },
    });
}

test('the save button shows the loading state and the password is only changed once', async () => {
    let finish!: () => void;
    const changePassword = vi.spyOn(LoginHelper, 'changePassword').mockReturnValue(new Promise((resolve) => {
        finish = () => resolve({});
    }));
    const result = renderView(true);
    const form = result.container.querySelector('form')!;

    for (const input of result.container.querySelectorAll<HTMLInputElement>('input[type=password]')) {
        input.value = 'een-lang-wachtwoord';
        input.dispatchEvent(new Event('input'));
    }
    form.requestSubmit();

    await expect.poll(() => result.container.querySelector('button[type=submit][aria-busy=true]')).not.toBeNull();

    form.requestSubmit();
    finish();

    await expect.poll(() => result.container.querySelector('button[type=submit][aria-busy=true]')).toBeNull();
    expect(changePassword).toHaveBeenCalledOnce();
});

test.each([
    { hasPassword: true, title: '%uu' },
    { hasPassword: false, title: '%jl' },
])('the navigation title is $title when hasPassword is $hasPassword', ({ hasPassword, title }) => {
    const result = renderView(hasPassword);

    expect(result.container.querySelector('.st-navigation-bar')!.textContent).toContain(title);
    expect(result.container.querySelector('h1')!.textContent).toContain(title);
});
