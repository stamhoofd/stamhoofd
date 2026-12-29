<template>
    <STView :title="title">
        <STMessageBox v-if="errorMessage" variant="error">
            {{ errorMessage }}
            <template #button>
                <STButton variant="outline" size="small" @click="load">
                    {{ $t('%1EU') }}
                </STButton>
            </template>
        </STMessageBox>

        <template v-else-if="fees">
            <STDefinitionList :aria-label="$t('%YI')">
                <STDefinitionListItem :label="$t('%xL')" :value="formatPrice(fees.chargedAmount)" :description="VATDescription" />
                <STDefinitionListItem v-if="fees.count > 0" :label="$t('Aantal betalingen')" :value="formatInteger(fees.count)" />
                <STDefinitionListItem :label="$t('%wX')" :value="fees.balanceItem.itemDescription" :description="fees.balanceItem.description" />
            </STDefinitionList>

            <template v-if="fees.count > 0 && fees.amount !== fees.chargedAmount && !isExplainedByCorrection">
                <STSeparator />

                <STMessageBox variant="warning">
                    {{ $t('De kosten van de betalingen hieronder tellen samen op tot {amount}, maar er is {chargedAmount} aangerekend. We weten dus niet exact welke betalingen bij dit bedrag horen. Neem contact met ons op als je hier vragen over hebt.', { amount: formatPrice(fees.amount), chargedAmount: formatPrice(fees.chargedAmount) }) }}
                </STMessageBox>
            </template>

            <template v-if="differenceMessage">
                <STSeparator />

                <STMessageBox>
                    {{ differenceMessage }}
                </STMessageBox>
            </template>

            <STSeparator />

            <STList>
                <STListItem v-for="fee of fetcher.objects" :key="fee.id" :selectable="!!fee.payment" left-align="center" right-layout="stack" data-testid="balance-item-fee" @click="openPayment(fee)">
                    <template #left>
                        <STThumbnail v-bind="fee.payment ? getPaymentThumbnail(fee.payment) : { icon: getBalanceItemTypeIcon(fees.balanceItem.type), variant: 'gray' }" size="large" />
                    </template>

                    <STListItemTitle :title="fee.payment ? (fee.payment.customer?.dynamicName || fee.payment.title) : $t('Onbekende betaling')" />
                    <STSecondaryText v-if="fee.payment?.getShortDescription()" :label="fee.payment.getShortDescription()" />
                    <STSecondaryText :label="formatDate(fee.occurredAt, true)" />
                    <STSecondaryText v-if="fee.payment" :label="$t('%hs', { price: formatPrice(fee.payment.price) })" />

                    <template #right>
                        <STPrice :label="formatPrice(fee.amount)" :variant="fee.amount < 0 ? 'negative' : undefined" />
                        <STListItemArrow v-if="fee.payment" />
                    </template>
                </STListItem>
            </STList>

            <InfiniteObjectFetcherEnd :fetcher="fetcher" :empty-message="$t('We weten niet op welke betalingen deze kosten aangerekend zijn. Neem contact met ons op als je hier vragen over hebt.')" />
        </template>
        <STSpinner v-else />
    </STView>
</template>

<script lang="ts" setup>
import type { Decoder } from '@stamhoofd/common-encoding';
import { useShow } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { ErrorBox } from '#errors/ErrorBox.ts';
import { reportCaughtException } from '#errors/reportCaughtException';
import { useBalanceItemFeesObjectFetcher } from '#fetchers/useBalanceItemFeesObjectFetcher.ts';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { useContext } from '#hooks/useContext.ts';
import { getPaymentThumbnail } from '#payments/paymentIcons.ts';
import { usePaymentViewLoaders } from '#payments/paymentViewLoaders.ts';
import { useInfiniteObjectFetcher } from '#tables/classes/InfiniteObjectFetcher.ts';
import InfiniteObjectFetcherEnd from '#tables/InfiniteObjectFetcherEnd.vue';
import type { PaymentGeneral } from '@stamhoofd/structures';
import { getBalanceItemTypeIcon } from '@stamhoofd/structures';
import type { BalanceItemFee } from '@stamhoofd/structures/billing/BalanceItemFees.js';
import { BalanceItemFees } from '@stamhoofd/structures/billing/BalanceItemFees.js';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STSpinner from '@stamhoofd/ui/feedback/STSpinner.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STListItemArrow from '@stamhoofd/ui/layout/STListItemArrow.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STView from '@stamhoofd/ui/layout/STView.vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import STPrice from '@stamhoofd/ui/typography/STPrice.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { Formatter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, ref } from 'vue';

/**
 * The payments that service or transaction fees were charged on, for the organization that pays the fees.
 */
const props = withDefaults(defineProps<{
    balanceItemId: string;
    title: string;

    /**
     * How much of the balance item is on the invoice or payment this view was opened from, including VAT.
     * Fees that are charged later are added to the balance item of the same day, also when it is already
     * invoiced, so this can be less than the total. It is more when the fees were lowered afterwards.
     */
    coveredAmount?: number | null;
    openedFrom?: 'invoice' | 'payment' | null;
}>(), {
    coveredAmount: null,
    openedFrom: null,
});

const context = useContext();
const show = useShow();
const owner = useRequestOwner();
const paymentViewLoaders = usePaymentViewLoaders();
const fetcher = useInfiniteObjectFetcher<BalanceItemFee>(useBalanceItemFeesObjectFetcher(props.balanceItemId));

const errorMessage = ref('');
const fees = ref(null) as Ref<BalanceItemFees | null>;

const VATDescription = computed(() => {
    const balanceItem = fees.value?.balanceItem;
    if (!balanceItem?.VATPercentage || balanceItem.VATExcempt) {
        return null;
    }
    // An invoice shows prices without VAT and a payment with VAT, so mention both
    return balanceItem.VATIncluded
        ? $t('Incl. btw ({price} excl. btw)', { price: Formatter.price(balanceItem.priceWithoutVAT) })
        : $t('Excl. btw ({price} incl. btw)', { price: Formatter.price(balanceItem.priceWithVAT) });
});

/**
 * The payments keep their original fee when the total is lowered. A credit note, a refund or an invoice or
 * payment that is higher than the total shows that this happened, so we know why the payments add up to more.
 */
const isExplainedByCorrection = computed(() => {
    if (!fees.value || props.coveredAmount === null) {
        return false;
    }
    return fees.value.amount > fees.value.chargedAmount
        && (props.coveredAmount < 0 || props.coveredAmount > fees.value.balanceItem.priceWithVAT);
});

/**
 * Explains why the opened invoice or payment has another amount than the total.
 */
const differenceMessage = computed(() => {
    if (!fees.value?.count || props.coveredAmount === null) {
        return null;
    }

    const covered = props.coveredAmount;
    const total = fees.value.balanceItem.priceWithVAT;
    if (covered === total) {
        return null;
    }

    const prices = { amount: Formatter.price(Math.abs(covered)), total: Formatter.price(total) };
    const isInvoice = props.openedFrom === 'invoice';

    // A credit note or refund
    if (covered < 0) {
        return $t('Dit is een correctie van {amount} (incl. btw) op eerder aangerekende kosten. Hieronder zie je de betalingen waarop ze aangerekend zijn.', prices);
    }

    // The fees were too high and lowered afterwards
    if (covered > total) {
        return isInvoice
            ? $t('Deze factuur dekt {amount}, maar de kosten zijn achteraf gecorrigeerd naar {total} (incl. btw). Hieronder zie je de betalingen waarop ze aangerekend zijn.', prices)
            : $t('Deze betaling dekt {amount}, maar de kosten zijn achteraf gecorrigeerd naar {total} (incl. btw). Hieronder zie je de betalingen waarop ze aangerekend zijn.', prices);
    }

    return isInvoice
        ? $t('Deze factuur dekt {amount} van de {total} (incl. btw). Hieronder zie je alle betalingen waarop de volledige kosten aangerekend zijn.', prices)
        : $t('Deze betaling dekt {amount} van de {total} (incl. btw). Hieronder zie je alle betalingen waarop de volledige kosten aangerekend zijn.', prices);
});

async function load() {
    errorMessage.value = '';

    try {
        const response = await context.value.authenticatedServer.request({
            method: 'GET',
            path: '/billing/fees/' + encodeURIComponent(props.balanceItemId),
            decoder: BalanceItemFees as Decoder<BalanceItemFees>,
            owner,
            shouldRetry: true,
        });
        fees.value = response.data;
    } catch (e) {
        // A failing server or proxy can answer without a message
        errorMessage.value = new ErrorBox(e).errors.getHuman() || $t('We konden de betalingen niet laden. Probeer het opnieuw.');
    }
}

/**
 * The payments that are loaded, to go from one payment to the next.
 */
function getPayments(): PaymentGeneral[] {
    const payments = fetcher.objects.map(fee => fee.payment).filter(payment => payment !== null);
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

function openPayment(fee: BalanceItemFee) {
    if (!fee.payment) {
        return;
    }

    show({
        components: [
            AsyncComponent(paymentViewLoaders.payment, {
                payment: fee.payment,
                getNext,
                getPrevious,
            }),
        ],
    }).catch(reportCaughtException('browser.navigation.show'));
}

void load();
</script>
