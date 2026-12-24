import { NumberFilterFormat } from '#filters/NumberFilterFormat.ts';
import { getPaymentProviderVisual } from '#payments/paymentIcons.ts';
import { FilterWrapperMarker, getPaymentProviderName, PaymentProvider } from '@stamhoofd/structures';
import { DateFilterBuilder } from '../DateUIFilter';
import { GroupUIFilterBuilder } from '../GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from '../MultipleChoiceUIFilter';
import { UINumberFilterMode } from '../UINumberFilterMode.ts';
import { NumberFilterBuilder } from '../NumberUIFilter';
import { StringFilterBuilder } from '../StringUIFilter';
import type { UIFilterBuilders } from '../UIFilter';

/**
 * The providers payouts are synced from.
 */
const providers = [PaymentProvider.Mollie, PaymentProvider.Stripe];

export function getSettlementUIFilterBuilders(): UIFilterBuilders {
    const root = new GroupUIFilterBuilder({
        icon: 'category',
        builders: [
            new MultipleChoiceFilterBuilder({
                name: $t('Betaalprovider'),
                icon: 'card',
                options: providers.map(provider => new MultipleChoiceUIFilterOption(getPaymentProviderName(provider), provider, getPaymentProviderVisual(provider))),
                wrapper: {
                    provider: {
                        $in: FilterWrapperMarker,
                    },
                },
            }),
            new DateFilterBuilder({
                name: $t('Uitbetalingsdatum'),
                icon: 'calendar',
                key: 'settledAt',
            }),
            new NumberFilterBuilder({
                name: $t('Uitbetaald bedrag'),
                icon: 'bank',
                type: NumberFilterFormat.Currency,
                key: 'amount',
                // To find the amount on a bank statement
                defaultMode: UINumberFilterMode.Equals,
            }),
            new StringFilterBuilder({
                name: $t('Mededeling'),
                icon: 'text-style',
                key: 'reference',
            }),
        ],
    });
    return [root, ...root.builders];
}
