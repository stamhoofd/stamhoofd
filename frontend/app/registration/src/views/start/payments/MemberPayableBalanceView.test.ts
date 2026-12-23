import { SimpleError } from '@stamhoofd/common-errors';
import { MemberManager } from '@stamhoofd/frontend-application/MemberManager';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { BalanceItemWithPayments, BaseOrganization, DetailedPayableBalance, DetailedPayableBalanceCollection, Platform } from '@stamhoofd/structures';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import { defineComponent, h } from 'vue';
import MemberPayableBalanceView from './MemberPayableBalanceView.vue';

test('leaves the cart unchanged when the organization cannot be loaded', async () => {
    const balance = DetailedPayableBalance.create({
        organization: BaseOrganization.create({ id: 'org', name: 'Demovereniging' }),
        balanceItems: [BalanceItemWithPayments.create({ description: 'Kampgeld', organizationId: 'org', unitPrice: 25_00_00 })],
    });
    const loadOrganization = vi.fn(() => Promise.reject(new SimpleError({ code: 'failed', message: 'Failed', human: 'De vereniging kon niet geladen worden' })));
    const context = {
        organization: null,
        user: null,
        platform: Platform.create({}),
        authenticatedServer: { request: () => Promise.resolve({ data: DetailedPayableBalanceCollection.create({ organizations: [balance] }) }) },
        getOptionalAuthenticatedServerForOrganization: () => ({ request: loadOrganization }),
    };
    const memberManager = new MemberManager(context as any, context.platform);
    const toasts: Toast[] = [];
    Toast.addListener(toasts, toast => toasts.push(toast));

    const PayableBalanceCollectionView = defineComponent({
        emits: ['checkout'],
        setup: (_, { emit }) => () => h('button', { type: 'button', onClick: () => emit('checkout', balance) }, 'Betalen'),
    });
    const result = render(MemberPayableBalanceView, {
        global: {
            provide: { $memberManager: memberManager, $context: context, reactive_navigation_show: vi.fn(), reactive_navigation_dismiss: vi.fn() },
            stubs: { PayableBalanceCollectionView },
            config: { globalProperties: { $t: (key: string) => key } as any },
        },
    });

    await userEvent.click(result.getByRole('button', { name: 'Betalen' }));
    await expect.poll(() => toasts.map(toast => toast.message)).toEqual(['De vereniging kon niet geladen worden']);
    Toast.removeListener(toasts);

    expect(loadOrganization).toHaveBeenCalledTimes(1);
    expect(memberManager.family.checkout.cart.balanceItems).toHaveLength(0);
    expect(memberManager.family.checkout.defaultOrganization).toBeNull();
});
