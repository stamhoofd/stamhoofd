import { SimpleError } from '@stamhoofd/common-errors';
import { RegisterCheckout } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import FreeContributionView from './FreeContributionView.vue';

function renderView(saveHandler: () => Promise<void>, freeContribution = 0) {
    const checkout = new RegisterCheckout();
    checkout.freeContribution = freeContribution;
    const result = render(FreeContributionView, {
        props: { checkout, saveHandler },
        global: {
            provide: { reactive_navigation_pop: vi.fn(), reactive_navigation_dismiss: vi.fn(), reactive_navigation_present: vi.fn() },
            config: { globalProperties: { $t: (key: string) => key, formatPrice: Formatter.price.bind(Formatter) } as any },
        },
    });
    const button = result.container.querySelector('.st-toolbar button.primary') as HTMLButtonElement;
    return { result, button, isLoading: () => button.getAttribute('aria-busy') === 'true' };
}

test('shows a loading state while continuing and ignores a second tap', async () => {
    let finish!: () => void;
    const saveHandler = vi.fn(() => new Promise<void>((resolve) => {
        finish = resolve;
    }));

    const { button, isLoading } = renderView(saveHandler);

    await userEvent.click(button);
    await expect.poll(() => isLoading()).toBe(true);

    button.click();
    expect(saveHandler).toHaveBeenCalledTimes(1);

    finish();
    await expect.poll(() => isLoading()).toBe(false);
});

test('shows the error and stops loading when continuing fails', async () => {
    const { result, button, isLoading } = renderView(() => Promise.reject(new SimpleError({ code: 'failed', message: 'Failed', human: 'Doorgaan is mislukt' })));

    await userEvent.click(button);
    await expect.element(result.getByText('Doorgaan is mislukt')).toBeVisible();
    expect(isLoading()).toBe(false);
});

test.each([
    [1_0000, '%eN'],
    [14_9900, '%eN'],
    [15_0000, '%eM'],
    [30_0000, '%eL'],
    [50_0000, '%eK'],
])('[Regression] thanks for a contribution of %i according to its amount', (freeContribution, message) => {
    const { result } = renderView(() => Promise.resolve(), freeContribution);
    expect(result.container.querySelector('.info-box')?.textContent?.trim()).toBe(message);
});
