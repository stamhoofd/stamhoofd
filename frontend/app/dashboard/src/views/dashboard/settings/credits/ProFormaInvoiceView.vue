<template>
    <STView :title="title" hide-title data-testid="pro-forma-view">
        <template #navigation-right>
            <STButton variant="icon" icon="trash" :aria-label="$t('%CJ')" :loading="deleting" data-testid="delete-pro-forma" @click="remove" />
        </template>

        <STTitle :prefix="title">
            {{ proForma.number }}
        </STTitle>
        <p v-if="purchaseOrderNumber">
            {{ $t('%abT') }}
        </p>
        <p v-else-if="created">
            {{ $t('%aeL') }}
        </p>
        <p v-else>
            {{ $t('%afZ') }}
        </p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STMessageBox v-if="!transfer && hasOutstandingAmounts" data-testid="pro-forma-stays-open">
            {{ $t('%ahr') }}
        </STMessageBox>

        <STDefinitionList>
            <STDefinitionListItem :label="$t('%7R')" :value="formatDate(proForma.createdAt, true)" />
            <STDefinitionListItem :label="$t('%m0')">
                <STPrice :label="formatPrice(proForma.invoice.totalWithVAT)" />
            </STDefinitionListItem>
            <STDefinitionListItem :label="$t('%acF')" :value="purchaseOrderNumber" :placeholder="$t('%aj')" data-testid="purchase-order-number">
                <template v-if="purchaseOrderNumber" #actions>
                    <STButton variant="icon" icon="edit" :aria-label="$t('%ahU')" data-testid="edit-purchase-order-number" @click="editPurchaseOrderNumber" />
                </template>
            </STDefinitionListItem>
        </STDefinitionList>

        <STSeparator />
        <STTitle :level="2">
            {{ purchaseOrderNumber ? $t('%agp') : $t('%ad1') }}
        </STTitle>
        <STList>
            <STListItem v-if="!purchaseOrderNumber" selectable left-align="center" data-testid="edit-purchase-order-number" @click="editPurchaseOrderNumber">
                <template #left>
                    <STThumbnail size="large" icon="edit" />
                </template>
                <STListItemTitle :title="$t('%ahO')" />
                <STSecondaryText :label="$t('%adD')" />
                <template #right>
                    <STListItemArrow />
                </template>
            </STListItem>
            <STListItem v-if="!purchaseOrderNumber" left-align="center" disabled data-testid="convert-pro-forma">
                <template #left>
                    <STThumbnail size="large" icon="invoice" />
                </template>
                <STListItemTitle :title="$t('%aef')" />
                <STSecondaryText :label="$t('%aad')" />
                <template #right>
                    <STListItemArrow />
                </template>
            </STListItem>
            <STListItem selectable left-align="center" data-testid="pay-pro-forma" @click="pay">
                <template #left>
                    <STThumbnail size="large" icon="card" />
                </template>
                <STListItemTitle :title="$t('%afr')" />
                <STSecondaryText :label="$t('%aiO')" />
                <template #right>
                    <STListItemArrow />
                </template>
            </STListItem>
        </STList>

        <template v-if="transfer?.transferSettings?.iban">
            <STSeparator />
            <STTitle :level="2">
                {{ $t('%abo') }}
            </STTitle>
            <STDefinitionList data-testid="pro-forma-transfer-details">
                <STDefinitionListItem :label="$t('%J5')" :value="transfer.transferSettings.creditor ?? proForma.invoice.seller.name" copyable />
                <STDefinitionListItem :label="$t('%kc')" :value="Formatter.iban(transfer.transferSettings.iban)" copyable />
                <STDefinitionListItem :label="$t('%J8')" :value="transfer.transferDescription" copyable />
            </STDefinitionList>
        </template>

        <STSeparator />
        <STTitle :level="2">
            {{ $t('%YI') }}
        </STTitle>
        <InvoiceItemsBox :invoice="proForma.invoice" />

        <template #toolbar-right>
            <STButton icon="download" data-testid="download-pro-forma" @click="downloadProFormaInvoice(proForma)">
                {{ $t('%ahR') }}
            </STButton>
            <STButton v-if="purchaseOrderNumber" variant="primary" :loading="loading" data-testid="create-invoice" @click="convert">
                {{ $t('%abG') }}
            </STButton>
            <STButton v-else variant="primary" data-testid="done" @click="dismiss({ force: true })">
                {{ $t('%K8') }}
            </STButton>
        </template>
    </STView>
</template>

<script lang="ts" setup>
import { useDismiss, usePop, useShow } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import InvoiceItemsBox from '@stamhoofd/components/payments/InvoiceItemsBox.vue';
import { useDownloadInvoice } from '@stamhoofd/components/payments/hooks/useDownloadInvoice.ts';
import type { BaseOrganization } from '@stamhoofd/structures';
import { BalanceItemType, PaymentMethod } from '@stamhoofd/structures';
import type { ProFormaInvoice } from '@stamhoofd/structures/billing/ProFormaInvoice.js';
import { Formatter } from '@stamhoofd/utility';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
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
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { computed, ref } from 'vue';
import { useProFormaInvoices } from './useProFormaInvoices';

const props = withDefaults(defineProps<{
    proForma: ProFormaInvoice;
    sellingOrganization: BaseOrganization;
    /** The pro forma invoice was requested just now */
    created?: boolean;
}>(), {
    created: false,
});

const title = $t('%agx');
const errors = useErrors();
const loading = ref(false);
const deleting = ref(false);
const show = useShow();
const pop = usePop();
const dismiss = useDismiss();
const { convertProFormaInvoice, deleteProFormaInvoice, savePurchaseOrderNumber } = useProFormaInvoices();
const { downloadProFormaInvoice } = useDownloadInvoice();
const transfer = computed(() => props.proForma.invoice.payments.find(p => p.method === PaymentMethod.Transfer) ?? null);
const hasOutstandingAmounts = computed(() => props.proForma.invoice.items.some(i => i.type !== BalanceItemType.CreditPurchase));
const purchaseOrderNumber = ref(props.proForma.purchaseOrderNumber);

function editPurchaseOrderNumber() {
    if (loading.value || deleting.value) {
        return;
    }
    CenteredMessage.prompt({
        title: $t('%acF'),
        description: $t('%adD'),
        confirmText: $t('%abZ'),
        input: { label: $t('%acF'), value: purchaseOrderNumber.value ?? '' },
        action: async (value) => {
            const saved = await savePurchaseOrderNumber(props.sellingOrganization.id, props.proForma.id, value);
            purchaseOrderNumber.value = saved.purchaseOrderNumber;
        },
    });
}

async function pay() {
    if (loading.value || deleting.value) {
        return;
    }
    await show({
        components: [
            AsyncComponent(() => import('./PayProFormaInvoiceView.vue'), {
                proForma: props.proForma,
                sellingOrganization: props.sellingOrganization,
                purchaseOrderNumber: purchaseOrderNumber.value,
            }),
        ],
    });
}

async function convert() {
    if (loading.value || deleting.value || !purchaseOrderNumber.value) {
        return;
    }

    loading.value = true;
    errors.errorBox = null;

    try {
        const { invoice, payment } = await convertProFormaInvoice(props.sellingOrganization.id, props.proForma.id, purchaseOrderNumber.value);
        const proForma = props.proForma.clone();
        proForma.createdInvoice = invoice;
        proForma.invoice.payments = payment ? [payment] : [];
        await show({
            components: [
                AsyncComponent(() => import('./UnpaidInvoiceView.vue'), {
                    proForma,
                    sellingOrganization: props.sellingOrganization,
                    created: true,
                }),
            ],
            replace: 100, // autocorrects to all
            force: true,
        });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        loading.value = false;
    }
}

async function remove() {
    if (loading.value || deleting.value) {
        return;
    }

    if (!await CenteredMessage.confirm({
        title: $t('%aie'),
        description: transfer.value
            ? $t('%afk')
            : $t('%aiI'),
        confirmText: $t('%CJ'),
    })) {
        return;
    }

    deleting.value = true;
    try {
        await deleteProFormaInvoice(props.sellingOrganization.id, props.proForma.id);
        await pop({ force: true });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        deleting.value = false;
    }
}

</script>
