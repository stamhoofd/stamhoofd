import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { Requirements, StripeAccount, StripeMetaData } from '@stamhoofd/structures';
import { afterEach, expect, test, vi } from 'vitest';
import { createApp, defineComponent } from 'vue';
import { saveStripeVisit } from './stripeVisitStorage';
import { useStripeReturn } from './useStripeReturn';

const owner = {};

afterEach(() => {
    Toast.removeListener(owner);
    CenteredMessage.removeListener(owner);
});

function createAccount(currentlyDue: string[]) {
    return StripeAccount.create({
        id: 'account',
        accountId: 'acct_test',
        meta: StripeMetaData.create({
            type: 'express',
            details_submitted: true,
            requirements: Requirements.create({ currently_due: currentlyDue }),
        }),
    });
}

test.each([
    { isStopped: false, toasts: 1 },
    { isStopped: true, toasts: 0 },
])('shows $toasts errors when the form of Stripe can not be opened (stopped: $isStopped)', async ({ isStopped, toasts }) => {
    const shown: Toast[] = [];
    Toast.addListener(owner, toast => shown.push(toast));
    CenteredMessage.addListener(owner, () => undefined);
    await saveStripeVisit(createAccount([]));

    let refuse!: (error: Error) => void;
    const requestFormUrl = vi.fn(() => new Promise<string>((_, reject) => {
        refuse = reject;
    }));
    let stripeReturn!: ReturnType<typeof useStripeReturn>;
    const app = createApp(defineComponent({
        setup() {
            stripeReturn = useStripeReturn({ reload: async () => createAccount(['company.tax_id']), requestFormUrl });
            return () => null;
        },
    }));
    app.config.globalProperties.$t = (key: string) => key;
    app.mount(document.createElement('div'));

    const handled = stripeReturn.handleReturn('account');
    await vi.waitFor(() => expect(requestFormUrl).toHaveBeenCalled());
    if (isStopped) {
        app.unmount();
    }
    refuse(new Error('Failed'));
    await handled;

    expect(shown).toHaveLength(toasts);
    if (!isStopped) {
        app.unmount();
    }
});
