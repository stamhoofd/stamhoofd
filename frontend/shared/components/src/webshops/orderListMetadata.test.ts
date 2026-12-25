import { CheckoutMethodType, CheckoutMethodTypeHelper, OrderStatus, PaymentMethod, PaymentMethodHelper } from '@stamhoofd/structures';
import { expect, onTestFinished, test, vi } from 'vitest';
import { compareCheckoutMethods, comparePaymentMethods, orderStatusGroup } from './orderListMetadata';

test('skips translations for identical checkout and payment method keys', () => {
    const checkout = vi.spyOn(CheckoutMethodTypeHelper, 'getName');
    const payment = vi.spyOn(PaymentMethodHelper, 'getNameCapitalized');
    onTestFinished(() => {
        checkout.mockRestore();
        payment.mockRestore();
    });
    expect(compareCheckoutMethods(CheckoutMethodType.Delivery, CheckoutMethodType.Delivery)).toBe(0);
    expect(comparePaymentMethods(PaymentMethod.Transfer, PaymentMethod.Transfer)).toBe(0);
    expect.soft(checkout).not.toHaveBeenCalled();
    expect(payment).not.toHaveBeenCalled();
});

test('gives every status an icon and a color of STIcon', () => {
    expect(Object.values(OrderStatus).map(status => [status, orderStatusGroup.getStyle(status)])).toEqual([
        [OrderStatus.Created, { icon: 'new', color: 'primary' }],
        [OrderStatus.Prepared, { icon: 'clock', color: 'secondary' }],
        [OrderStatus.Collect, { icon: 'box', color: 'tertiary' }],
        [OrderStatus.Completed, { icon: 'success', color: 'success' }],
        [OrderStatus.Canceled, { icon: 'canceled', color: 'error' }],
        [OrderStatus.Deleted, { icon: 'trash', color: 'error' }],
    ]);
});
