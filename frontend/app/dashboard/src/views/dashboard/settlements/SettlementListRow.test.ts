import mollie from '@stamhoofd/assets/images/partners/icons/mollie-square.png';
import stripe from '@stamhoofd/assets/images/partners/icons/stripe-square.svg';
import { Column } from '@stamhoofd/components/tables/classes/Column.ts';
import { PaymentProvider } from '@stamhoofd/structures';
import { Settlement } from '@stamhoofd/structures/settlements/Settlement.js';
import { SettlementStatus } from '@stamhoofd/structures/settlements/SettlementStatus.js';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import SettlementListRow from './SettlementListRow.vue';

function createSettlement(data: Partial<Settlement> = {}) {
    return Settlement.create({
        provider: PaymentProvider.Mollie,
        reference: '1234567.2612.01',
        amount: 100_0000,
        status: SettlementStatus.Paid,
        settledAt: new Date(2026, 11, 22),
        ...data,
    });
}

const provider = new Column<Settlement, PaymentProvider>({ id: 'provider', name: 'Betaalprovider', getValue: settlement => settlement.provider });
const difference = new Column<Settlement, number>({ id: 'unexplainedAmount', name: 'Verschil', getValue: settlement => settlement.unexplainedAmount });

test('shows the logo of the provider instead of its name, and follows a reused row', async () => {
    const screen = render(SettlementListRow, { props: { settlement: createSettlement(), columns: [provider] } });
    const image = () => screen.container.querySelector('img');
    expect(image()?.getAttribute('src')).toBe(mollie);
    expect(screen.container.textContent?.trim()).toBe('1234567.2612.01');

    await screen.rerender({ settlement: createSettlement({ provider: PaymentProvider.Stripe }) });
    expect(image()?.getAttribute('src')).toBe(stripe);

    await screen.rerender({ columns: [] });
    expect(image()).toBeNull();
});

test('only mentions a difference when there is one', async () => {
    const screen = render(SettlementListRow, { props: { settlement: createSettlement(), columns: [difference] } });
    expect(screen.container.textContent).not.toContain('Verschil');

    await screen.rerender({ settlement: createSettlement({ unexplainedAmount: 5 }) });
    expect(screen.container.textContent).toContain('Verschil: 5');
});
