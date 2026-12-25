import { getPaymentProviderThumbnail } from '@stamhoofd/components/payments/paymentIcons.ts';
import type { ListRow } from '@stamhoofd/components/tables/classes/ListRow.ts';
import { getPaymentProviderName } from '@stamhoofd/structures';
import type { Settlement } from '@stamhoofd/structures/settlements/Settlement.js';
import { SettlementStatus } from '@stamhoofd/structures/settlements/SettlementStatus.js';
import type { IconVariant } from '@stamhoofd/ui/typography/IconVariant';
import { Formatter } from '@stamhoofd/utility';
import { getSettlementTitle } from './getSettlementTitle';

export const settlementStatusVisuals: Record<Exclude<SettlementStatus, SettlementStatus.Paid>, { icon: string; iconVariant: IconVariant }> = {
    [SettlementStatus.Pending]: { icon: 'clock', iconVariant: 'warning' },
    [SettlementStatus.Failed]: { icon: 'error', iconVariant: 'error' },
    [SettlementStatus.Canceled]: { icon: 'canceled', iconVariant: 'error' },
};

export const settlementListRow: ListRow<Settlement> = {
    getTitle: getSettlementTitle,
    titleFields: ['reference'],
    thumbnail: {
        field: 'provider',
        get: ({ provider }) => ({ ...getPaymentProviderThumbnail(provider), label: getPaymentProviderName(provider) }),
    },
    isDefaultField: column => column.enabled || column.id === 'unexplainedAmount',
    getContent(settlement, fields) {
        const status = fields.text('status');
        const hasDifference = fields.has('unexplainedAmount') && settlement.unexplainedAmount !== 0;
        return {
            facts: [
                fields.text('settledAt'),
                settlement.status === SettlementStatus.Paid ? '' : { value: status, ...settlementStatusVisuals[settlement.status] },
            ],
            value: fields.text('amount'),
            pills: hasDifference ? [{ label: $t('Verschil {amount}', { amount: Formatter.price(settlement.unexplainedAmount) }), icon: 'warning', variant: 'warning' }] : [],
        };
    },
};
