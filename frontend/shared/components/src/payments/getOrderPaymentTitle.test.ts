import { expect, test } from 'vitest';
import { getOrderPaymentTitle } from './getOrderPaymentTitle.ts';

test('only numbers the payments when there is more than one, and tells a refund apart', () => {
    const payment = { price: 100 };
    const refund = { price: -100 };

    expect(getOrderPaymentTitle(payment, 0, [payment])).toBe('Betaling');
    expect([payment, refund].map((p, index, all) => getOrderPaymentTitle(p, index, all))).toEqual(['Betaling 1', 'Terugbetaling 2']);
});
