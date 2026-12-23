import { Requirements, StripeAccount, StripeMetaData } from '@stamhoofd/structures';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import StripeWarningBox from './StripeWarningBox.vue';

const accountWithDeadline = StripeAccount.create({
    id: 'account-with-deadline',
    accountId: 'acct_test',
    meta: StripeMetaData.create({
        charges_enabled: true,
        payouts_enabled: true,
        requirements: Requirements.create({ current_deadline: 1_800_000_000 }),
    }),
});

function renderBox({ fullAccess, accounts, onOpen }: { fullAccess: boolean; accounts: StripeAccount[]; onOpen?: () => void }) {
    const request = vi.fn().mockResolvedValue({ data: accounts });

    const screen = render(StripeWarningBox, {
        props: { onOpen },
        global: {
            provide: {
                $context: {
                    auth: { hasFullAccess: () => fullAccess },
                    authenticatedServer: { request },
                },
            },
            config: {
                globalProperties: { $t: (globalThis as any).$t } as any,
            },
        },
    });

    return { screen, request };
}

test('A full administrator sees the warning of a Stripe account and can open the payment accounts', async () => {
    const onOpen = vi.fn();
    const { screen, request } = renderBox({ fullAccess: true, accounts: [accountWithDeadline], onOpen });

    await expect.poll(() => screen.container.querySelector('.error-box')).not.toBeNull();

    await screen.getByRole('button').click();
    expect(onOpen).toHaveBeenCalledOnce();

    // Only the stored accounts are read: opening Start never makes the server call Stripe
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0][0]).toMatchObject({ method: 'GET', path: '/stripe/accounts' });
});

test('The warning disappears when the account is fixed while the administrator was away', async () => {
    const { screen, request } = renderBox({ fullAccess: true, accounts: [accountWithDeadline] });
    await expect.poll(() => screen.container.querySelector('.error-box')).not.toBeNull();

    request.mockResolvedValue({ data: [] });
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('focus'));

    await expect.poll(() => screen.container.querySelector('.error-box')).toBeNull();
});

test('With multiple accounts, the message names the account with the problem', async () => {
    const named = accountWithDeadline.clone();
    named.id = 'named-account';
    named.meta.settings.dashboard.display_name = 'Kampwinkel';
    const { screen, request } = renderBox({ fullAccess: true, accounts: [named, accountWithDeadline] });
    await expect.poll(() => screen.container.querySelectorAll('.error-box').length).toBe(2);
    expect(screen.container.querySelector('.error-box')!.textContent).toContain('Kampwinkel: ');

    request.mockResolvedValue({ data: [named] });
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('focus'));
    await expect.poll(() => screen.container.querySelectorAll('.error-box').length).toBe(1);
    expect(screen.container.textContent).not.toContain('Kampwinkel');
});

test('Nothing is shown when the Stripe accounts are fine', async () => {
    const healthy = StripeAccount.create({
        id: 'healthy-account',
        accountId: 'acct_test',
        meta: StripeMetaData.create({
            charges_enabled: true,
            payouts_enabled: true,
            capabilities: new Map([['card_payments', 'active'], ['bancontact_payments', 'active'], ['ideal_payments', 'active']]),
        }),
    });
    const { screen, request } = renderBox({ fullAccess: true, accounts: [healthy] });

    await expect.poll(() => request.mock.results[0]?.type).toBe('return');
    await Promise.resolve();
    expect(screen.container.querySelector('p')).toBeNull();
});

test('Other administrators see no Stripe warnings and do not load the accounts', async () => {
    const { screen, request } = renderBox({ fullAccess: false, accounts: [accountWithDeadline] });

    await Promise.resolve();
    expect(request).not.toHaveBeenCalled();
    expect(screen.container.querySelector('p')).toBeNull();
});
