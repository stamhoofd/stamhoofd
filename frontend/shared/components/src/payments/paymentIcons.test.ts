import bancontact from '@stamhoofd/assets/images/partners/icons/bancontact.svg';
import bancontactPay from '@stamhoofd/assets/images/partners/icons/bancontact-pay.svg';
import ideal from '@stamhoofd/assets/images/partners/icons/ideal.svg';
import mastercard from '@stamhoofd/assets/images/partners/icons/mastercard.svg';
import { PaymentMethod, PaymentStatus, PaymentType } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { getPaymentThumbnail } from './paymentIcons.ts';

describe('getPaymentThumbnail', () => {
    // The same logos, icons and colors as the legacy PaymentMethodIcon
    test.each([
        [PaymentMethod.Bancontact, { src: bancontact, fit: 'contain', icon: 'card', variant: 'gray' }],
        [PaymentMethod.Payconiq, { src: bancontactPay, fit: 'contain', icon: 'card', variant: 'white' }],
        [PaymentMethod.iDEAL, { src: ideal, fit: 'contain', icon: 'bank', variant: 'gray' }],
        [PaymentMethod.CreditCard, { src: mastercard, fit: 'contain', icon: 'card', variant: 'gray' }],
        [PaymentMethod.PointOfSale, { icon: 'location' }],
        [PaymentMethod.Transfer, { icon: 'bank' }],
        [PaymentMethod.DirectDebit, { icon: 'bank', variant: 'gray' }],
        [PaymentMethod.AccountDeductions, { icon: 'bank', variant: 'gray' }],
        [PaymentMethod.Credits, { icon: 'ticket' }],
        [PaymentMethod.Unknown, { icon: 'bank' }],
    ])('shows the logo or icon of %s', (method, expected) => {
        expect(getPaymentThumbnail({ method, type: PaymentType.Payment, status: PaymentStatus.Succeeded })).toEqual({ ...expected, iconSize: 'large' });
    });

    test('shows a wand for a reallocation without a payment method, without a badge for its type', () => {
        expect(getPaymentThumbnail({ method: PaymentMethod.Unknown, type: PaymentType.Reallocation, status: PaymentStatus.Succeeded })).toEqual({ icon: 'wand', iconSize: 'large' });
    });

    test('shows the type of a refund or chargeback as badge', () => {
        expect(getPaymentThumbnail({ method: PaymentMethod.Bancontact, type: PaymentType.Refund, status: PaymentStatus.Succeeded }).badges).toEqual([{ icon: 'undo', variant: 'primary' }]);
        expect(getPaymentThumbnail({ method: PaymentMethod.CreditCard, type: PaymentType.Chargeback, status: PaymentStatus.Succeeded }).badges).toEqual([{ icon: 'declined', variant: 'primary' }]);
    });

    test('stacks the type above a failed or pending status, like the legacy PaymentRow', () => {
        expect(getPaymentThumbnail({ method: PaymentMethod.Bancontact, type: PaymentType.Refund, status: PaymentStatus.Failed }).badges).toEqual([{ icon: 'undo', variant: 'primary' }, { icon: 'disabled', variant: 'error' }]);
        expect(getPaymentThumbnail({ method: PaymentMethod.CreditCard, type: PaymentType.Chargeback, status: PaymentStatus.Pending }).badges).toEqual([{ icon: 'declined', variant: 'primary' }, { icon: 'hourglass', variant: 'primary' }]);
        expect(getPaymentThumbnail({ method: PaymentMethod.Transfer, type: PaymentType.Payment, status: PaymentStatus.Created }).badges).toEqual([{ icon: 'hourglass', variant: 'primary' }]);
        expect(getPaymentThumbnail({ method: PaymentMethod.Payconiq, type: PaymentType.Payment, status: PaymentStatus.Pending }).badges).toEqual([{ icon: 'hourglass', variant: 'primary' }]);
    });
});
