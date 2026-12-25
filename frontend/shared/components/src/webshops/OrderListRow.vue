<template>
    <STTableRowTitle :title="title" :suffix="fields.number" :value="fields.totalPrice">
        <template v-if="fields.openBalance" #right>
            <STSecondaryText icon="warning" variant="warning" :label="fields.openBalance" />
        </template>
    </STTableRowTitle>
    <STSecondaryText v-if="fields.articles" :label="fields.articles" />
    <STSecondaryText v-if="fields.comments" icon="feedback-line" :label="fields.comments" />
    <STTableRowFooter v-if="fields.tags.length">
        <STTag v-for="tag in fields.tags" :key="tag.id" :icon="tag.icon" :variant="tag.variant" :label="tag.label" />
    </STTableRowFooter>
</template>

<script lang="ts" setup>
import type { PrivateOrderWithTickets } from '@stamhoofd/structures';
import STTableRowFooter from '@stamhoofd/ui/layout/STTableRowFooter.vue';
import STTableRowTitle from '@stamhoofd/ui/layout/STTableRowTitle.vue';
import type { IconVariant } from '@stamhoofd/ui/typography/IconVariant';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTag from '@stamhoofd/ui/typography/STTag.vue';
import { computed } from 'vue';
import type { Column } from '#tables/classes/Column';
import { checkoutMethodIcons, orderStatusGroup } from './orderListMetadata';

const props = defineProps<{
    order: PrivateOrderWithTickets;
    columns: readonly Column<PrivateOrderWithTickets, any>[];
}>();

const title = computed(() => props.order.data.customer.name.trim() || $t('%W6'));

const fields = computed(() => {
    const { order, columns } = props;
    const tags: { id: string; icon: string; label: string; variant?: IconVariant }[] = [];
    const result = { number: '', totalPrice: '', openBalance: '', articles: '', comments: '', tags };
    for (const column of columns) {
        const id = column.id;
        if (id === 'validAt' && !order.validAt) {
            continue;
        }
        const label = column.getFormattedValue(order).trim();
        if (!label) {
            continue;
        }
        if (id === 'number' || id === 'totalPrice' || id === 'openBalance' || id === 'articles' || id === 'comments') {
            result[id] = label;
        } else if (id === 'status') {
            const style = orderStatusGroup.getStyle(order.status);
            tags.push({ id, icon: style.icon, variant: style.color, label });
        } else if (id === 'checkoutMethod' && order.data.checkoutMethod) {
            tags.push({ id, icon: checkoutMethodIcons[order.data.checkoutMethod.type], label });
        } else if (column.getStyleFor(order) !== 'gray') {
            tags.push({ id, icon: column.icon ?? 'label', label: column.icon ? label : column.name + ': ' + label });
        }
    }
    return result;
});
</script>
