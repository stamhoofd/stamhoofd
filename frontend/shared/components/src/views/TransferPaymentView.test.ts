import { BaseOrganization, Payment, PaymentMethod, TransferSettings } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import CopyableDirective from '#directives/Copyable.ts';
import TransferPaymentView from './TransferPaymentView.vue';

afterEach(() => vi.restoreAllMocks());

function renderView(price: number) {
    return render(TransferPaymentView, {
        props: {
            payment: Payment.create({
                method: PaymentMethod.Transfer,
                price,
                transferDescription: '+++123/4567/89012+++',
                transferSettings: TransferSettings.create({ iban: 'BE68 5390 0754 7034', creditor: 'Demovereniging' }),
            }),
            type: 'order' as const,
            organization: BaseOrganization.create({ name: 'Demovereniging' }),
            isPopup: true,
        },
        global: {
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t ?? ((value: string) => value),
                    $isMobile: true,
                    $domains: { getDocs: () => '' },
                    formatPrice: Formatter.price.bind(Formatter),
                } as any,
            },
            stubs: { STNavigationBar: true },
            directives: {
                tooltip: {},
                copyable: CopyableDirective,
            },
        },
    });
}

test.each([
    [25_0000, '25,00'],
    [12_3400, '12,34'],
    [1250_5000, '1250,50'],
    [5000, '0,50'],
    [12_3450, '12,35'],
    [-25_0000, '25,00'],
])('copies the amount %i of a transfer in euro as %s', async (price, expected) => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const screen = renderView(price);

    const amountCell = screen.container.querySelector('.payment-transfer-table tr:first-child td:last-child') as HTMLElement;
    amountCell.click();

    expect(writeText).toHaveBeenCalledWith(expected);
});
