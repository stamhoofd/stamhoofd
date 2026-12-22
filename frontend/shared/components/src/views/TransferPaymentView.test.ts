import CopyableDirective from '#directives/Copyable.ts';
import { BaseOrganization, Payment, PaymentMethod } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import TransferPaymentView from './TransferPaymentView.vue';

test('copies the amount in euro', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const result = render(TransferPaymentView, {
        props: {
            payment: Payment.create({ method: PaymentMethod.Transfer, price: 25_50_00 }),
            type: 'order',
            organization: BaseOrganization.create({ id: 'org' }),
        },
        global: {
            provide: { reactive_navigation_pop: vi.fn(), reactive_navigation_dismiss: vi.fn(), reactive_navigation_present: vi.fn() },
            directives: { copyable: CopyableDirective, tooltip: {} },
            config: { globalProperties: { $t: (key: string) => key, formatPrice: Formatter.price.bind(Formatter) } as any },
        },
    });

    await userEvent.click(result.container.querySelector('.payment-transfer-table .style-copyable')!);
    expect(writeText).toHaveBeenLastCalledWith('25.5');
});
