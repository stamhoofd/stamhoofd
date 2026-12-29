<template>
    <div class="st-view invoice-view">
        <STNavigationBar :title="title">
            <template #right>
                <button v-if="invoice.xml && invoice.pdf" v-tooltip="$t('Download PDF in plaats van XML (niet officieel)')" type="button" class="button icon color-pdf file-pdf" @click="downloadInvoicePdf(invoice)" />
                <button v-if="invoice.xml || invoice.pdf" type="button" class="button icon download gray" @click="downloadInvoice(invoice)" />

                <button v-if="showBackForward" v-tooltip="$t('%hA')" type="button" class="button icon arrow-up" :disabled="!hasPrevious" @click="goBack" />
                <button v-if="showBackForward" v-tooltip="$t('%hB')" type="button" class="button icon arrow-down" :disabled="!hasNext" @click="goForward" />
            </template>
        </STNavigationBar>

        <main>
            <p :class="'style-title-prefix ' + invoice.theme">
                {{ capitalizeFirstLetter(InvoiceTypeHelper.getName(invoice.type)) }}
            </p>

            <h1 class="style-navigation-title with-icons">
                {{ otherPartyName }}
            </h1>

            <STErrorsDefault :error-box="errors.errorBox" />

            <p v-if="invoice.number && !invoice.pdf && isSeller" class="error-box selectable with-button">
                {{ $t('%Zgg') }}

                <LoadingButton class="button text" :loading="isRetrying" @click="retrySending">
                    {{ $t('%1EU') }}
                </LoadingButton>
            </p>

            <STDefinitionList :aria-label="$t('%YI')">
                <STDefinitionListItem icon="file" :label="$t('%1YZ')" :value="invoice.number" copyable />
                <STDefinitionListItem v-if="invoice.invoicedAt" icon="calendar" :label="$t('%7R')" :value="formatDate(invoice.invoicedAt, true)" />
                <STDefinitionListItem v-if="invoice.dueAt" icon="calendar" :label="$t('%1J7')" :value="formatDate(invoice.dueAt, true)" />
                <STDefinitionListItem icon="feedback-line" :label="$t('%YT')" :value="invoice.comments" />
                <STDefinitionListItem v-if="invoice.customer" icon="file-filled" :label="$t('%1J1')" :value="invoice.customer.dynamicName" copyable>
                    <template #footer>
                        <STDefinitionList size="small">
                            <CustomerDefinitionListItems :customer="invoice.customer" hide-name />
                        </STDefinitionList>
                    </template>
                </STDefinitionListItem>
            </STDefinitionList>

            <STSeparator />

            <InvoiceItemsBox :invoice="invoice" />

            <hr>
            <h2>{{ $t('%1JH') }}</h2>

            <p v-if="invoice.payments.length === 0" class="info-box">
                {{ $t('%1TW') }}
            </p>

            <STList v-else>
                <PaymentRow v-for="payment of invoice.payments" :key="payment.id" :payment="payment" :payments="invoice.payments" :price="payment.isFailed ? 0 : payment.price" />
            </STList>

            <template v-if="hasSettlementsFlag && invoiceSettlements.length > 0">
                <hr>
                <h2>{{ $t('%Zj6') }}</h2>
                <p class="style-description">
                    {{ $t('%Zjv') }}
                </p>

                <STList>
                    <STListItem v-for="row of invoiceSettlements" :key="row.settlement.id">
                        <h3 class="style-title-list">
                            {{ row.settlement.reference || row.settlement.externalId }}
                        </h3>
                        <p class="style-description-small">
                            {{ formatDate(row.settlement.settledAt) }}
                        </p>
                        <template #right>
                            {{ formatPrice(row.amount) }}
                        </template>
                    </STListItem>
                </STList>
            </template>
        </main>
    </div>
</template>

<script lang="ts" setup>
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import { useErrors } from '#errors/useErrors.ts';
import { useBackForward } from '#hooks/useBackForward.ts';
import STList from '#layout/STList.vue';
import STListItem from '#layout/STListItem.vue';
import STNavigationBar from '#navigation/STNavigationBar.vue';
import { Invoice } from '@stamhoofd/structures';
import { InvoiceTypeHelper } from '@stamhoofd/structures';

import { Sorter } from '@stamhoofd/utility';
import { computed, ref } from 'vue';
import InvoiceItemsBox from './InvoiceItemsBox.vue';
import PaymentRow from '#payments/components/PaymentRow.vue';
import { useDownloadInvoice } from './hooks/useDownloadInvoice.ts';
import { useContext } from '#hooks/useContext.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { useFeatureFlagComputed } from '#hooks/useFeatureFlag.ts';
import type { Settlement } from '@stamhoofd/structures/settlements/Settlement.js';
import { ArrayDecoder, deepSetArray, PatchableArray } from '@stamhoofd/common-encoding';
import type { Decoder, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import LoadingButton from '#navigation/LoadingButton.vue';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import CustomerDefinitionListItems from './components/CustomerDefinitionListItems.vue';

const props = withDefaults(
    defineProps<{
        invoice: Invoice;
        getNext?: ((invoice: Invoice) => Invoice | null) | null;
        getPrevious?: ((invoice: Invoice) => Invoice | null) | null;
    }>(), {
        getNext: null,
        getPrevious: null,
    },
);

const { hasNext, hasPrevious, goBack, goForward, showBackForward } = useBackForward('invoice', props);
const organization = useOrganization();
const isSeller = computed(() => organization.value?.id === props.invoice.organizationId);
// The payer already knows its own name
const otherPartyName = computed(() => (!isSeller.value && props.invoice.seller.name) || props.invoice.customer?.dynamicName);
const hasSettlementsFlag = useFeatureFlagComputed('settlements');

// How much of this invoice's payments each payout contained
const invoiceSettlements = computed(() => {
    const grouped = new Map<string, { settlement: Settlement; amount: number }>();
    for (const payment of props.invoice.payments) {
        for (const line of payment.settlements) {
            const existing = grouped.get(line.settlement.id);
            if (existing) {
                existing.amount += line.amount;
            } else {
                grouped.set(line.settlement.id, { settlement: line.settlement, amount: line.amount });
            }
        }
    }
    return [...grouped.values()].sort((a, b) => Sorter.byDateValue(b.settlement.settledAt, a.settlement.settledAt));
});
const errors = useErrors();
const title = props.invoice.number ?? '/';
const { downloadInvoice, downloadInvoicePdf } = useDownloadInvoice();

const isRetrying = ref(false);
const context = useContext();

async function retrySending() {
    if (isRetrying.value) {
        return;
    }
    isRetrying.value = true;

    try {
        const arr = new PatchableArray() as PatchableArrayAutoEncoder<Invoice>;
        arr.addPatch(Invoice.patch({
            id: props.invoice.id,
            pdf: null,
        }));
        const response = await context.value.authenticatedServer.request({
            method: 'PATCH',
            path: '/invoices',
            body: arr,
            decoder: new ArrayDecoder(Invoice as Decoder<Invoice>),
        });
        deepSetArray([props.invoice], response.data);
        Toast.success($t('%Zhq')).show();
    } catch (e) {
        Toast.fromError(e).show();
    } finally {
        isRetrying.value = false;
    }
}

</script>
