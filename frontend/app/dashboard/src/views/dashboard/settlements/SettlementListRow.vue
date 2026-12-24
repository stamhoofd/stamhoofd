<template>
    <STTableRowTitle :title="getSettlementTitle(settlement)" :value="fields.amount">
        <template v-if="fields.showProvider" #left>
            <STThumbnail size="large" v-bind="getPaymentProviderVisual(settlement.provider)" variant="gray" />
        </template>
        <template #description>
            <STSecondaryText v-for="detail in fields.details" :key="detail.id" :label="detail.label" />
        </template>
        <template v-if="fields.tags.length" #right>
            <STTag v-for="tag in fields.tags" :key="tag.id" :icon="tag.icon" :variant="tag.variant" :label="tag.label" />
        </template>
    </STTableRowTitle>
</template>

<script lang="ts" setup>
import { getPaymentProviderVisual } from '@stamhoofd/components/payments/paymentIcons.ts';
import type { Column } from '@stamhoofd/components/tables/classes/Column.ts';
import type { Settlement } from '@stamhoofd/structures/settlements/Settlement.js';
import { SettlementStatus } from '@stamhoofd/structures/settlements/SettlementStatus.js';
import STTableRowTitle from '@stamhoofd/ui/layout/STTableRowTitle.vue';
import type { IconVariant } from '@stamhoofd/ui/typography/IconVariant';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTag from '@stamhoofd/ui/typography/STTag.vue';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { computed } from 'vue';
import { getSettlementTitle } from './getSettlementTitle';

const props = defineProps<{
    settlement: Settlement;
    columns: readonly Column<Settlement, any>[];
}>();

function getStatusStyle(status: SettlementStatus): { icon: string; variant: IconVariant } {
    switch (status) {
        case SettlementStatus.Paid: return { icon: 'success', variant: 'success' };
        case SettlementStatus.Pending: return { icon: 'clock', variant: 'warning' };
        default: return { icon: 'error', variant: 'error' };
    }
}

const fields = computed(() => {
    const { settlement, columns } = props;
    const details: { id: string; label: string }[] = [];
    const tags: { id: string; icon: string; label: string; variant?: IconVariant }[] = [];
    const result = { amount: '', showProvider: false, details, tags };

    for (const column of columns) {
        const id = column.id;
        const label = column.getListField(settlement)?.label;
        if (!label) {
            continue;
        }
        if (id === 'amount') {
            result.amount = label;
        } else if (id === 'provider') {
            // The logo says enough
            result.showProvider = true;
        } else if (id === 'settledAt') {
            details.push({ id, label });
        } else if (id === 'status') {
            tags.push({ id, label, ...getStatusStyle(settlement.status) });
        } else if (id === 'unexplainedAmount') {
            // Only a difference is worth a tag
            if (settlement.unexplainedAmount !== 0) {
                tags.push({ id, icon: 'warning', variant: 'warning', label: column.name + ': ' + label });
            }
        } else {
            details.push({ id, label: column.name + ': ' + label });
        }
    }

    return result;
});
</script>
