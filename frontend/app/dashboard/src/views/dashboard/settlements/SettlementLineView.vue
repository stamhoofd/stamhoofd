<template>
    <STView :title="line.name">
        <STDefinitionList>
            <STDefinitionListItem v-if="line.description" :label="$t('Omschrijving')" :value="line.description" />
            <STDefinitionListItem v-if="line.invoiceName" :label="$t('Factuur')">
                <STCopyable>{{ line.invoiceName }}</STCopyable>
            </STDefinitionListItem>
            <STDefinitionListItem :label="$t('Aantal')" :value="formatInteger(line.count)" />
            <STDefinitionListItem :label="$t('Totaal')">
                <STPrice :label="formatPrice(line.price)" />
            </STDefinitionListItem>
        </STDefinitionList>

        <STSeparator />

        <STList>
            <STListItem v-for="entry of fetcher.objects" :key="entry.id" :selectable="!!entry.payment" left-align="center" right-layout="stack" data-testid="settlement-entry" @click="openPayment(entry)">
                <template #left>
                    <STThumbnail v-bind="entry.payment ? getPaymentThumbnail(entry.payment) : getSettlementLineThumbnail(line, settlement.provider)" size="large" />
                </template>

                <STListItemTitle :title="getTitle(entry)" />
                <STSecondaryText v-if="entry.payingOrganizationName && entry.payment?.customer?.dynamicName" :label="entry.payment.customer.dynamicName" />
                <STSecondaryText v-if="entry.payment?.getShortDescription()" :label="entry.payment.getShortDescription()" />
                <STSecondaryText v-if="entry.description" :label="entry.description" />
                <STSecondaryText :label="formatDate(entry.payment?.paidAt ?? entry.occurredAt, true)" />
                <STSecondaryText v-if="entry.payment && entry.payment.price !== entry.amount" :label="$t('Betaling van {price}', { price: formatPrice(entry.payment.price) })" />

                <template #right>
                    <STPrice :label="formatPrice(getPrice(entry))" :variant="getPrice(entry) < 0 ? 'negative' : undefined" />
                    <STListItemArrow v-if="entry.payment" />
                </template>
            </STListItem>
        </STList>

        <InfiniteObjectFetcherEnd :fetcher="fetcher" :empty-message="$t('Geen resultaten')" />
    </STView>
</template>

<script lang="ts" setup>
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { useShow } from '@stamhoofd/browser-navigation';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { useSettlementEntriesObjectFetcher } from '@stamhoofd/components/fetchers/useSettlementEntriesObjectFetcher.ts';
import { getPaymentThumbnail } from '@stamhoofd/components/payments/paymentIcons.ts';
import { useInfiniteObjectFetcher } from '@stamhoofd/components/tables/classes/InfiniteObjectFetcher.ts';
import InfiniteObjectFetcherEnd from '@stamhoofd/components/tables/InfiniteObjectFetcherEnd.vue';
import type { PaymentGeneral } from '@stamhoofd/structures';
import type { Settlement } from '@stamhoofd/structures/settlements/Settlement.js';
import type { SettlementEntry } from '@stamhoofd/structures/settlements/SettlementDetails.js';
import type { SettlementLine } from '@stamhoofd/structures/settlements/SettlementLine.js';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STListItemArrow from '@stamhoofd/ui/layout/STListItemArrow.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STView from '@stamhoofd/ui/layout/STView.vue';
import STCopyable from '@stamhoofd/ui/typography/STCopyable.vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import STPrice from '@stamhoofd/ui/typography/STPrice.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { getSettlementLineThumbnail } from './getSettlementLineThumbnail';

/**
 * The separate payments or costs behind one line of a payout. Each opens the payment it belongs to.
 */
const props = defineProps<{
    settlement: Settlement;
    line: SettlementLine;
}>();

const show = useShow();
const fetcher = useInfiniteObjectFetcher<SettlementEntry>(useSettlementEntriesObjectFetcher({
    settlementId: props.settlement.id,
    source: props.line.source,
    requiredFilter: props.line.filter,
}));

function getTitle(entry: SettlementEntry) {
    return entry.payingOrganizationName || entry.payment?.customer?.dynamicName || entry.payment?.title || props.line.name;
}

function getPrice(entry: SettlementEntry) {
    return props.line.isCost ? -entry.amount : entry.amount;
}

/**
 * The payments that are loaded, to go from one payment to the next. A payment can have more than one cost.
 */
function getPayments(): PaymentGeneral[] {
    const payments = fetcher.objects.map(entry => entry.payment).filter(payment => payment !== null);
    return [...new Map(payments.map(payment => [payment.id, payment])).values()];
}

function getNext(payment: PaymentGeneral): PaymentGeneral | null {
    const payments = getPayments();
    const index = payments.findIndex(p => p.id === payment.id);
    return index === -1 ? null : payments[index + 1] ?? null;
}

function getPrevious(payment: PaymentGeneral): PaymentGeneral | null {
    const payments = getPayments();
    return payments[payments.findIndex(p => p.id === payment.id) - 1] ?? null;
}

function openPayment(entry: SettlementEntry) {
    if (!entry.payment) {
        return;
    }

    show({
        components: [
            AsyncComponent(() => import('@stamhoofd/components/payments/PaymentView.vue'), {
                payment: entry.payment,
                getNext,
                getPrevious,
            }),
        ],
    }).catch(reportCaughtException('browser.navigation.show'));
}
</script>
