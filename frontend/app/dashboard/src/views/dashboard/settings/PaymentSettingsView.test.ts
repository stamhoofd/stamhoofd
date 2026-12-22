import { SimpleError } from '@stamhoofd/common-errors';
import { Address, Organization, OrganizationPrivateMetaData, Platform, StripeAccount } from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import { expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { reactive } from 'vue';
import PaymentSettingsView from './PaymentSettingsView.vue';

function renderView(request: (options: { method: string; path: string }) => Promise<{ data: unknown }>) {
    const organization = Organization.create({
        name: 'Demovereniging',
        address: Address.create({ country: Country.Belgium }),
        privateMeta: OrganizationPrivateMetaData.create({}),
    });
    const context = reactive({
        platform: Platform.create({}),
        organization,
        auth: { hasPlatformFullAccess: () => false },
        authenticatedServer: { request },
        updateOrganization: vi.fn(),
    });

    render(PaymentSettingsView, {
        global: {
            provide: {
                $context: context,
                $organizationManager: { user: { email: 'beheerder@demovereniging.test' } },
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_dismiss: vi.fn().mockResolvedValue(undefined),
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                    $domains: { getDocs: (path: string) => 'https://docs.stamhoofd.test/' + path },
                    $isMobile: false,
                    $isPhone: false,
                } as any,
            },
            directives: {
                tooltip: {},
            },
        },
    });
}

test('loads the Stripe accounts again with the retry button after a failed load', async () => {
    let failing = true;
    let loads = 0;
    renderView(async ({ method, path }) => {
        if (method === 'GET' && path === '/stripe/accounts') {
            loads++;
            if (failing) {
                throw new SimpleError({ code: 'stripe_unavailable', message: 'Stripe unavailable' });
            }
            return { data: [StripeAccount.create({ accountId: 'acct_demo' })] };
        }
        return { data: StripeAccount.create({ accountId: 'acct_demo' }) };
    });

    const message = page.getByText('We konden je Stripe-accounts niet laden');
    const retry = page.getByRole('button', { name: 'Opnieuw proberen' });
    await expect.element(message).toBeVisible();

    // Can be used again when the retry fails too
    await retry.click();
    await expect.poll(() => loads).toBe(2);
    await expect.element(retry).not.toHaveAttribute('aria-busy');
    await expect.element(message).toBeVisible();

    failing = false;
    await retry.click();
    await expect.element(page.getByText('acct_demo')).toBeVisible();
    await expect.element(message).not.toBeInTheDocument();
});
