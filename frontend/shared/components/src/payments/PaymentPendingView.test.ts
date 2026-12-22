import type { Server } from '@stamhoofd/common-networking';
import { PaymentGeneral, PaymentMethod, PaymentStatus } from '@stamhoofd/structures';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { CenteredMessage } from '../overlays/CenteredMessage';
import PaymentPendingView from './PaymentPendingView.vue';

function renderView(status: PaymentStatus | null) {
    const payment = status === null ? null : PaymentGeneral.create({ method: PaymentMethod.Bancontact, status, price: 25_00 });
    const request = status === null ? vi.fn().mockReturnValue(new Promise(() => {})) : vi.fn().mockResolvedValue({ data: payment });
    const finishedHandler = vi.fn();

    const screen = render(PaymentPendingView, {
        props: {
            paymentId: 'payment-id',
            server: { request } as unknown as Server,
            finishedHandler,
        },
        global: {
            provide: {
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_dismiss: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_present: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_push: vi.fn().mockResolvedValue(undefined),
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t ?? ((value: string) => value),
                } as any,
            },
        },
    });
    return { screen, request, finishedHandler };
}

const waitingTitle = () => $t('%kL');
const failedDescription = () => $t('%kN');

test('shows the waiting state while the payment is not loaded yet', async () => {
    const { screen, request } = renderView(null);

    await vi.waitFor(() => expect(request).toHaveBeenCalled());
    await expect.element(screen.getByText(waitingTitle())).toBeVisible();
    expect(screen.getByText(failedDescription()).query()).toBeNull();
});

test('shows the waiting state for a pending payment', async () => {
    const { screen, request, finishedHandler } = renderView(PaymentStatus.Pending);

    await vi.waitFor(() => expect(request).toHaveBeenCalled());
    await expect.element(screen.getByText(waitingTitle())).toBeVisible();
    expect(screen.getByText(failedDescription()).query()).toBeNull();
    expect(finishedHandler).not.toHaveBeenCalled();
});

test('keeps the waiting state for a succeeded payment until the finished handler replaces the view', async () => {
    const { screen, finishedHandler } = renderView(PaymentStatus.Succeeded);

    await vi.waitFor(() => expect(finishedHandler).toHaveBeenCalled());
    await expect.element(screen.getByText(waitingTitle())).toBeVisible();
    expect(screen.getByText(failedDescription()).query()).toBeNull();
});

test('shows the failed state for a failed payment', async () => {
    const { screen, finishedHandler } = renderView(PaymentStatus.Failed);

    await vi.waitFor(() => expect(finishedHandler).toHaveBeenCalled());
    await expect.element(screen.getByText(failedDescription())).toBeVisible();
    expect(screen.getByText(waitingTitle()).query()).toBeNull();
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

/** A Payconiq payment that is pending first, with the retry button, and fails at the second poll. */
function renderPendingPayconiq() {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const pending = PaymentGeneral.create({ method: PaymentMethod.Payconiq, status: PaymentStatus.Pending, price: 25_00 });
    const failed = PaymentGeneral.create({ method: PaymentMethod.Payconiq, status: PaymentStatus.Failed, price: 25_00 });
    const request = vi.fn().mockResolvedValueOnce({ data: pending }).mockResolvedValue({ data: failed });
    const finishedHandler = vi.fn();

    const screen = render(PaymentPendingView, {
        props: {
            paymentId: 'payment-id',
            server: { request } as unknown as Server,
            finishedHandler,
        },
        global: {
            provide: {
                reactive_navigationController: { components: [{}] },
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_dismiss: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_present: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_push: vi.fn().mockResolvedValue(undefined),
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t ?? ((value: string) => value),
                } as any,
            },
        },
    });
    return { screen, request, finishedHandler };
}

test('retrying does nothing when the customer keeps waiting', async () => {
    vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(false);
    const { screen, finishedHandler } = renderPendingPayconiq();
    await vi.advanceTimersByTimeAsync(300);

    await screen.getByRole('button').click();
    await vi.waitFor(() => expect(CenteredMessage.confirm).toHaveBeenCalled());
    expect(finishedHandler).not.toHaveBeenCalled();
});

test('retrying after confirmation finishes once', async () => {
    vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
    const { screen, request, finishedHandler } = renderPendingPayconiq();
    await vi.advanceTimersByTimeAsync(300);

    await screen.getByRole('button').click();
    await vi.waitFor(() => expect(finishedHandler).toHaveBeenCalledTimes(1));

    // The next poll does not finish a second time
    await vi.advanceTimersByTimeAsync(10_000);
    expect(request).toHaveBeenCalledTimes(1);
    expect(finishedHandler).toHaveBeenCalledTimes(1);
});

test('does not finish twice when the payment fails while the retry dialog is open', async () => {
    let answer: (confirmed: boolean) => void = () => {};
    vi.spyOn(CenteredMessage, 'confirm').mockReturnValue(new Promise<boolean>((resolve) => {
        answer = resolve;
    }));
    const { screen, finishedHandler } = renderPendingPayconiq();
    await vi.advanceTimersByTimeAsync(300);

    await screen.getByRole('button').click();
    await vi.waitFor(() => expect(CenteredMessage.confirm).toHaveBeenCalled());

    await vi.advanceTimersByTimeAsync(10_000);
    await vi.waitFor(() => expect(finishedHandler).toHaveBeenCalledTimes(1));

    answer(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(finishedHandler).toHaveBeenCalledTimes(1);
});
