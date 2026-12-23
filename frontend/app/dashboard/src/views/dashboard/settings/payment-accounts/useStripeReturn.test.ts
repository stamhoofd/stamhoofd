import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { Requirements, StripeAccount, StripeMetaData } from '@stamhoofd/structures';
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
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

function mountStripeReturn(options: Parameters<typeof useStripeReturn>[0]) {
    let stripeReturn!: ReturnType<typeof useStripeReturn>;
    const app = createApp(defineComponent({
        setup() {
            stripeReturn = useStripeReturn(options);
            return () => null;
        },
    }));
    app.config.globalProperties.$t = (key: string) => key;
    app.mount(document.createElement('div'));
    return { app, stripeReturn };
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
    const { app, stripeReturn } = mountStripeReturn({ reload: async () => createAccount(['company.tax_id']), requestFormUrl });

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

test.each([
    { button: null, hash: '#stripe' },
    { button: 'Later', hash: '' },
])('opens Stripe again, unless somebody chooses to do it later: $button', async ({ button, hash }) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    onTestFinished(() => {
        vi.useRealTimers();
        history.replaceState(null, '', location.pathname + location.search);
    });
    const messages: CenteredMessage[] = [];
    CenteredMessage.addListener(owner, message => messages.push(message));
    await saveStripeVisit(createAccount([]));
    const { app, stripeReturn } = mountStripeReturn({ reload: async () => createAccount(['company.tax_id']), requestFormUrl: async () => '#stripe' });

    const handled = stripeReturn.handleReturn('account');
    await vi.waitFor(() => expect(messages).toHaveLength(1));
    if (button) {
        await messages[0].buttons.find(b => b.text === button)!.action!();
    }
    await vi.advanceTimersByTimeAsync(20_000);
    await handled;

    expect(location.hash).toBe(hash);
    app.unmount();
});
