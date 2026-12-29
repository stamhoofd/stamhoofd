import bancontact from '@stamhoofd/assets/images/partners/icons/bancontact.svg';
import bancontactPay from '@stamhoofd/assets/images/partners/icons/bancontact-pay.svg';
import ideal from '@stamhoofd/assets/images/partners/icons/ideal.svg';
import { decodeFilterFromUrl, encodeFilterForUrl } from '@stamhoofd/common-filters/StamhoofdFilterUrl';
import { PaymentMethod, PaymentStatus, PaymentStatusHelper, PaymentType } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { MultipleChoiceUIFilter } from '../MultipleChoiceUIFilter';
import { getUIFilterPills } from '../UIFilterPillData';
import { PaymentFilterBuilders } from './payments';

describe('PaymentFilterBuilders', () => {
    test('the status filter shows the icon and color of each status', () => {
        expect(PaymentFilterBuilders.status.multipleChoiceOptions.map(o => ({ value: o.value, icon: o.icon, color: o.color }))).toEqual([
            { value: PaymentStatus.Pending, icon: 'hourglass', color: 'warning' },
            { value: PaymentStatus.Failed, icon: 'error', color: 'error' },
            { value: PaymentStatus.Succeeded, icon: 'success', color: 'success' },
        ]);
    });

    test('the status filter shows pending and created payments as one choice that keeps its selection in the URL', () => {
        const builder = PaymentFilterBuilders.status;
        const waiting = builder.multipleChoiceOptions.filter(o => o.name === PaymentStatusHelper.getNameCapitalized(PaymentStatus.Created));
        expect(waiting).toHaveLength(1);

        const filter = builder.create();
        filter.selectedOptions = waiting;
        expect(filter.build()).toEqual({ status: { $in: [PaymentStatus.Pending, PaymentStatus.Created] } });

        const fromUrl = decodeFilterFromUrl(encodeFilterForUrl(filter.build()));
        const restored = builder.fromFilter(fromUrl);
        expect(restored).toBeInstanceOf(MultipleChoiceUIFilter);
        expect((restored as MultipleChoiceUIFilter).selectedOptions).toEqual(waiting);
        expect(getUIFilterPills(fromUrl, builder).map(pill => pill.value)).toEqual([waiting[0].name]);
    });

    test('the status filter reads a filter on only pending or only created payments as the waiting choice', () => {
        const builder = PaymentFilterBuilders.status;
        const waiting = builder.multipleChoiceOptions.find(o => o.value === PaymentStatus.Pending);

        for (const status of [PaymentStatus.Pending, PaymentStatus.Created]) {
            const restored = builder.fromFilter({ status: { $in: [status, PaymentStatus.Failed] } }) as MultipleChoiceUIFilter;
            expect(restored.selectedOptions.map(o => o.value)).toEqual([PaymentStatus.Pending, PaymentStatus.Failed]);
            expect(restored.selectedOptions[0]).toBe(waiting);
        }

        const inverted = builder.fromFilter({ $not: { status: { $in: [PaymentStatus.Pending, PaymentStatus.Created] } } }) as MultipleChoiceUIFilter;
        expect(inverted.isInverted).toBe(true);
        expect(inverted.selectedOptions).toEqual([waiting]);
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
            [PaymentMethod.Credits]: { icon: 'ticket' },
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
