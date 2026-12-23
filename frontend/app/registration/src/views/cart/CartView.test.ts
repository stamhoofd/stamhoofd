import { SimpleError } from '@stamhoofd/common-errors';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import { startCheckout } from '@stamhoofd/components/members/checkout/startCheckout.ts';
import LoadingButton from '@stamhoofd/components/navigation/LoadingButton.vue';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';
import { MemberManager } from '@stamhoofd/frontend-application/MemberManager';
import { BalanceItem, DetailedPayableBalanceCollection, Platform } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import { defineComponent, h, KeepAlive } from 'vue';
import CartView from './CartView.vue';

vi.mock('@stamhoofd/components/members/checkout/startCheckout.ts', () => ({ startCheckout: vi.fn(() => Promise.resolve()) }));

const errorMessage = 'Het openstaand bedrag kon niet geladen worden';
const failed = () => Promise.reject(new SimpleError({ code: 'failed', message: 'Failed', human: errorMessage }));
const loaded = () => Promise.resolve({ data: DetailedPayableBalanceCollection.create({}) });

function renderCart(request: () => Promise<unknown>) {
    const context = { organization: null, user: null, getAuthenticatedServerForOrganization: () => ({ request }) };
    const memberManager = new MemberManager(context as any, Platform.create({}));
    memberManager.family.checkout.addBalanceItem(BalanceItem.create({ description: 'Kampgeld', organizationId: 'org', unitPrice: 25_00_00 }), 25_00_00);

    // onActivated only runs inside a KeepAlive, like the tab bar of the app
    const Root = defineComponent({ render: () => h(KeepAlive, null, { default: () => h(CartView) }) });
    const result = render(Root, {
        global: {
            provide: { $memberManager: memberManager, $context: context, reactive_navigation_pop: vi.fn(), reactive_navigation_dismiss: vi.fn(), reactive_navigation_present: vi.fn() },
            components: { STErrorsDefault, STList, STListItem, LoadingButton, STNavigationBar },
            directives: { tooltip: {} },
            config: { globalProperties: { $t: (key: string) => key, formatPrice: Formatter.price.bind(Formatter), formatDate: Formatter.date.bind(Formatter) } as any },
        },
    });
    const isLoading = () => result.container.querySelector('.loading-button')!.classList.contains('loading');
    return { result, isLoading, checkoutButton: result.getByTestId('go-to-checkout-button') };
}

beforeEach(() => {
    vi.mocked(startCheckout).mockClear();
});

test('shows the error and stops loading when the outstanding balance cannot be loaded', async () => {
    const request = vi.fn(failed);
    const { result, isLoading, checkoutButton } = renderCart(request);

    await expect.element(result.getByText(errorMessage)).toBeVisible();
    expect(isLoading()).toBe(false);
    expect(request).toHaveBeenCalledTimes(1);

    await userEvent.click(checkoutButton);
    await expect.poll(() => request.mock.calls.length).toBe(2);
    await expect.element(result.getByText(errorMessage)).toBeVisible();
    expect(isLoading()).toBe(false);
    expect(startCheckout).not.toHaveBeenCalled();
});

test('starts the checkout when loading the outstanding balance succeeds on a new attempt', async () => {
    const request = vi.fn(loaded).mockImplementationOnce(failed);
    const { result, checkoutButton } = renderCart(request);

    await expect.element(result.getByText(errorMessage)).toBeVisible();

    await userEvent.click(checkoutButton);
    await expect.poll(() => vi.mocked(startCheckout).mock.calls.length).toBe(1);
    expect(request).toHaveBeenCalledTimes(2);
    await expect.element(result.getByText(errorMessage)).not.toBeInTheDocument();
});

test('waits for the running load instead of starting a second one', async () => {
    let finish!: (response: unknown) => void;
    const request = vi.fn(() => new Promise((resolve) => {
        finish = resolve;
    }));
    const { checkoutButton } = renderCart(request);

    await expect.poll(() => request.mock.calls.length).toBe(1);
    (checkoutButton.element() as HTMLButtonElement).click();
    await Promise.resolve();
    expect(startCheckout).not.toHaveBeenCalled();

    finish(await loaded());
    await expect.poll(() => vi.mocked(startCheckout).mock.calls.length).toBe(1);
    expect(request).toHaveBeenCalledTimes(1);
});
