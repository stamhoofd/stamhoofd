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

    test('the method filter shows the icon of each method', () => {
        const options = PaymentFilterBuilders.methodForMembershipOrganization.multipleChoiceOptions;

        expect(options.map(o => o.value)).toEqual(Object.values(PaymentMethod));
        expect(options.map(o => o.icon)).toEqual(['help', 'location', 'bank', 'date-time', 'card', 'bank', 'card', 'card', 'arrow-swap']);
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
