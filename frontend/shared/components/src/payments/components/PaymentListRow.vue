<template>
    <STTableRowTitle :title="title" :suffix="fields.id" :value="fields.price">
        <template v-if="fields.method" #left>
            <STThumbnail size="large" :src="method.src" :icon="method.icon" variant="gray" />
        </template>
    </STTableRowTitle>
    <STSecondaryText v-if="fields.description" :label="fields.description" />
    <STSecondaryText v-if="fields.method" :label="fields.method" />
    <STSecondaryText v-for="detail in fields.details" :key="detail.id" :label="detail.label" />
    <STTableRowFooter v-if="fields.tags.length">
        <STTag v-for="tag in fields.tags" :key="tag.id" :icon="tag.icon" :variant="tag.variant" :label="tag.label" />
    </STTableRowFooter>
</template>

<script lang="ts" setup>
import bancontact from '@stamhoofd/assets/images/partners/icons/bancontact.svg';
import bancontactPay from '@stamhoofd/assets/images/partners/icons/bancontact-pay.svg';
import ideal from '@stamhoofd/assets/images/partners/icons/ideal.svg';
import mastercard from '@stamhoofd/assets/images/partners/icons/mastercard.svg';
import type { PaymentGeneral } from '@stamhoofd/structures';
import { PaymentMethod, PaymentStatus, PaymentType } from '@stamhoofd/structures';
import STTableRowFooter from '@stamhoofd/ui/layout/STTableRowFooter.vue';
import STTableRowTitle from '@stamhoofd/ui/layout/STTableRowTitle.vue';
import type { IconVariant } from '@stamhoofd/ui/typography/IconVariant';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTag from '@stamhoofd/ui/typography/STTag.vue';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { computed } from 'vue';
import type { Column } from '#tables/classes/Column';

const props = defineProps<{
    payment: PaymentGeneral;
    columns: readonly Column<PaymentGeneral, any>[];
}>();

const title = computed(() => props.payment.customer?.dynamicName || $t('Betaling'));
const method = computed<{ src?: string; icon: string }>(() => {
    switch (props.payment.method) {
        case PaymentMethod.Bancontact: return { src: bancontact, icon: 'card' };
        case PaymentMethod.Payconiq: return { src: bancontactPay, icon: 'card' };
        case PaymentMethod.iDEAL: return { src: ideal, icon: 'bank' };
        case PaymentMethod.CreditCard: return { src: mastercard, icon: 'card' };
        case PaymentMethod.PointOfSale: return { icon: 'location' };
        case PaymentMethod.Transfer: return { icon: 'bank' };
        case PaymentMethod.DirectDebit: return { icon: 'date-time' };
        case PaymentMethod.AccountDeductions: return { icon: 'arrow-swap' };
        case PaymentMethod.Unknown: return { icon: props.payment.type === PaymentType.Reallocation ? 'wand' : 'help' };
    }
});

const fields = computed(() => {
    const { payment, columns } = props;
    const tags: { id: string; icon: string; label: string; variant?: IconVariant }[] = [];
    const details: { id: string; label: string }[] = [];
    const result = { id: '', description: '', price: '', method: '', details, tags };
    for (const column of columns) {
        const id = column.id;
        const label = column.getListField(payment)?.label;
        if (!label) {
            continue;
        }
        if (id === 'price' || id === 'id' || id === 'method') {
            result[id] = label;
        } else if (id === 'status') {
            if (payment.status === PaymentStatus.Succeeded) {
                tags.push({ id, label, icon: 'success', variant: 'success' });
            } else if (payment.status === PaymentStatus.Failed) {
                tags.push({ id, label, icon: 'error', variant: 'error' });
            } else {
                tags.push({ id, label, icon: 'clock', variant: 'warning' });
            }
        } else if (id === 'description') {
            result.description = label;
        } else if (id === 'type' || id === 'hasInvoice') {
            tags.push({ id, icon: column.icon ?? 'label', label: column.name + ': ' + label });
        } else {
            details.push({ id, label: column.name + ': ' + label });
        }
    }
    return result;
});
</script>
