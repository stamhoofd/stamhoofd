import bancontact from '@stamhoofd/assets/images/partners/icons/bancontact.svg';
import bancontactPay from '@stamhoofd/assets/images/partners/icons/bancontact-pay.svg';
import ideal from '@stamhoofd/assets/images/partners/icons/ideal.svg';
import { PaymentMethod, PaymentStatus, PaymentType } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { PaymentFilterBuilders } from './payments';

describe('PaymentFilterBuilders', () => {
    test('the status filter shows the icon and color of each status', () => {
        expect(PaymentFilterBuilders.status.multipleChoiceOptions.map(o => ({ value: o.value, icon: o.icon, color: o.color }))).toEqual([
            { value: PaymentStatus.Pending, icon: 'clock', color: 'warning' },
            { value: PaymentStatus.Failed, icon: 'error', color: 'error' },
            { value: PaymentStatus.Succeeded, icon: 'success', color: 'success' },
            { value: PaymentStatus.Created, icon: 'clock', color: 'warning' },
        ]);
    });

    test('the method filter shows the logo or icon of each method', () => {
        const visuals: Record<PaymentMethod, { icon: string; src?: string }> = {
            [PaymentMethod.Unknown]: { icon: 'help' },
            [PaymentMethod.PointOfSale]: { icon: 'location' },
            [PaymentMethod.Transfer]: { icon: 'bank' },
            [PaymentMethod.DirectDebit]: { icon: 'date-time' },
            [PaymentMethod.Bancontact]: { icon: 'card', src: bancontact },
            [PaymentMethod.iDEAL]: { icon: 'bank', src: ideal },
            [PaymentMethod.Payconiq]: { icon: 'card', src: bancontactPay },
            [PaymentMethod.CreditCard]: { icon: 'card' },
            [PaymentMethod.AccountDeductions]: { icon: 'arrow-swap' },
        };

        expect(PaymentFilterBuilders.methodForMembershipOrganization.multipleChoiceOptions.map(o => [o.value, { icon: o.icon, src: o.src }])).toEqual(
            Object.values(PaymentMethod).map(method => [method, { src: undefined, ...visuals[method] }]),
        );
        expect(PaymentFilterBuilders.method.multipleChoiceOptions.every(o => o.icon)).toBe(true);
    });

    test('the type filter shows the icon of each type', () => {
        expect(PaymentFilterBuilders.type.multipleChoiceOptions.map(o => ({ value: o.value, icon: o.icon }))).toEqual([
            { value: PaymentType.Payment, icon: 'card' },
            { value: PaymentType.Refund, icon: 'undo' },
            { value: PaymentType.Chargeback, icon: 'declined' },
            { value: PaymentType.Reallocation, icon: 'wand' },
        ]);
    });
});
