<template>
    <LoadingBoxTransition :error-box="errors.errorBox">
        <div v-if="detailedItem" class="container">
            <template v-if="detailedItem.filteredBalanceItems.length">
                <SegmentedControl v-if="(!hideSegmentedControl && detailedItem.filteredBalanceItems.length > 4) || selectedTab !== 'individual'" v-model="selectedTab" :items="['grouped', 'individual']" :labels="[$t(`%10j`), $t(`%10i`)]" />
                <ReceivableBalanceList v-if="selectedTab === 'individual'" :item="detailedItem" :has-write="hasWrite" />
                <GroupedBalanceList v-else :item="detailedItem" />
                <BalancePriceBreakdown :item="detailedItem" />
            </template>
            <p v-else class="info-box">
                {{ $t('%hX') }}
            </p>

            <STList v-if="hasWrite">
                <STListItem :selectable="true" element-name="button" @click="createBalanceItem">
                    <template #left>
                        <STThumbnail size="large" icon="box" badge="add" />
                    </template>
                    <h3 class="style-title-list">
                        {{ $t('%1Mj') }}
                    </h3>
                    <p class="style-description-small">
                        {{ $t('%gy') }}
                    </p>

                    <template #right>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>

                <STListItem v-if="detailedItem.amountOpen >= 0 && detailedItem.filteredBalanceItems.length" :selectable="true" element-name="button" @click="createPayment(PaymentType.Payment)">
                    <template #left>
                        <STThumbnail size="large" icon="receive" badge="add" />
                    </template>

                    <h3 class="style-title-list">
                        {{ $t('%hY') }}
                    </h3>
                    <p class="style-description-small">
                        {{ $t('%Zq6') }}
                    </p>

                    <template #right>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>

                <STListItem v-else-if="detailedItem.amountOpen < 0 && detailedItem.filteredBalanceItems.length" :selectable="true" element-name="button" class="theme-error" @click="createPayment(PaymentType.Refund)">
                    <template #left>
                        <STThumbnail size="large" icon="undo" badge="add" />
                    </template>

                    <h3 class="style-title-list">
                        {{ $t('%hZ') }}
                    </h3>
                    <p class="style-description-small">
                        {{ $t('%Zps') }}
                    </p>

                    <template #right>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>

                <STListItem v-if="invoicesEnabled && invoiceablePayments.length" :selectable="true" element-name="button" @click="createInvoice">
                    <template #left>
                        <STThumbnail size="large" icon="invoice" badge="add" />
                    </template>

                    <h3 class="style-title-list">
                        {{ $t('%1K2') }}
                    </h3>
                    <p class="style-description-small">
                        {{ $t('%Za6') }}
                    </p>

                    <template #right>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>

                <STListItem v-if="showBalanceSettelment" :selectable="true" element-name="button" class="theme-secundary" @click="createPayment(PaymentType.Reallocation)">
                    <template #left>
                        <STThumbnail size="large" icon="wand" badge="add" />
                    </template>
                    <h3 class="style-title-list">
                        {{ $t('%16w') }}
                    </h3>
                    <p class="style-description-small">
                        {{ PaymentTypeHelper.getDescription(PaymentType.Reallocation) }}
                    </p>

                    <template #right>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>
            </STList>

            <div v-if="hasWrite && auth.canManagePayments() && detailedItem.objectType === ReceivableBalanceType.organization && detailedItem.organizationId === organization?.id && organization?.meta.registrationPaymentConfiguration.enableMandates" class="container">
                <hr>
                <h2 class="style-with-button">
                    <div>{{ $t('%1UB') }}</div>
                </h2>
                <PaymentMandatesBox :paying-organization-id="detailedItem.object.id" :selling-organization-id="detailedItem.organizationId" :can-block="true" />
            </div>

            <template v-if="pendingPayments.length > 0">
                <hr>
                <h2>{{ $t('%1OL') }}</h2>
                <p>{{ $t('%ha') }}</p>

                <STList>
                    <PaymentRow v-for="payment of pendingPayments" :key="payment.id" :payments="pendingPayments" :payment="payment" :show-invoice-status="invoicesEnabled" />
                </STList>
            </template>

            <hr>
            <h2>{{ $t('%1JH') }}</h2>

            <p v-if="succeededPayments.length === 0" class="info-box">
                {{ $t('%hb') }}
            </p>

            <STList v-else>
                <PaymentRow v-for="payment of succeededPayments" :key="payment.id" :payment="payment" :payments="succeededPayments" :show-invoice-status="invoicesEnabled" />
            </STList>

            <template v-if="invoices.length">
                <hr>
                <h2>{{ $t('%1JA') }}</h2>

                <STList>
                    <InvoiceRow v-for="invoice of invoices" :key="invoice.id" :invoice="invoice" :invoices="invoices" />
                </STList>
            </template>

            <hr>
            <h2>{{ $t('%ZlW') }}</h2>

            <STDefinitionList v-if="detailedItem.object.contacts.length">
                <template v-for="(contact, index) of detailedItem.object.contacts" :key="index">
                    <STDefinitionListItem v-if="contact.emails.length" :label="getContactName(contact)">
                        <EmailAddresses :emails="contact.emails" />
                    </STDefinitionListItem>
                    <STDefinitionListItem v-else :label="getContactName(contact)" :placeholder="$t('%1Mo')" />
                </template>
            </STDefinitionList>
            <p v-else class="info-box">
                {{ $t('%he') }}
            </p>
        </div>
    </LoadingBoxTransition>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '#errors/reportCaughtException';
import LoadingBoxTransition from '#containers/LoadingBoxTransition.vue';
import { useAppContext } from '#context/appContext.ts';
import { ErrorBox } from '#errors/ErrorBox.ts';
import { useErrors } from '#errors/useErrors.ts';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus.ts';
import { useContext } from '#hooks/useContext.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import SegmentedControl from '#inputs/SegmentedControl.vue';
import { useLoadFamily } from '#members/hooks/useLoadFamily.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import BalancePriceBreakdown from '#payments/BalancePriceBreakdown.vue';
import InvoiceRow from '#payments/components/InvoiceRow.vue';
import PaymentRow from '#payments/components/PaymentRow.vue';

import GroupedBalanceList from '#payments/GroupedBalanceList.vue';
import type { Decoder } from '@stamhoofd/common-encoding';
import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import type { BaseOrganization, PlatformMember, ReceivableBalance, ReceivableBalanceObjectContact } from '@stamhoofd/structures';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { BalanceItemWithPayments, DetailedReceivableBalance, PaymentGeneral, PaymentMethod, PaymentProvider, PaymentStatus, PaymentType, PaymentTypeHelper, ReceivableBalanceType } from '@stamhoofd/structures';
import { Sorter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, onMounted, ref } from 'vue';
import EmailAddresses from '../email/EmailAddresses.vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import ReceivableBalanceList from './ReceivableBalanceList.vue';
import { useAuth } from '#hooks/useAuth.ts';
import PaymentMandatesBox from '#mandates/PaymentMandatesBox.vue';

const props = withDefaults(
    defineProps<{
        item: ReceivableBalance;
        member?: PlatformMember | null;
        hideSegmentedControl?: boolean;
        payingOrganization?: BaseOrganization | null;
    }>(),
    {
        member: null,
        hideSegmentedControl: true,
        payingOrganization: null,
    });

const errors = useErrors();
const detailedItem = ref(null) as Ref<null | DetailedReceivableBalance>;
const context = useContext();
const selectedTab = ref(props.hideSegmentedControl ? 'individual' : 'grouped') as Ref<'grouped' | 'individual'>;
const owner = useRequestOwner();
const auth = useAuth();
const hasWrite = auth.hasAccessRight(AccessRight.MemberWriteFinancialData);
const present = usePresent();
const loadFamily = useLoadFamily();
const organization = useOrganization();
const app = useAppContext();

const pendingPayments = computed(() => {
    return detailedItem.value?.payments.filter(p => p.isPending).sort((a, b) => Sorter.byDateValue(a.createdAt, b.createdAt)) ?? [];
});

const succeededPayments = computed(() => {
    return detailedItem.value?.payments.filter(p => !p.isPending).sort((a, b) => Sorter.byDateValue(a.paidAt ?? a.createdAt, b.paidAt ?? b.createdAt)) ?? [];
});

const invoices = computed(() => {
    return detailedItem.value?.invoices.slice().sort((a, b) => Sorter.byDateValue(a.invoicedAt ?? a.createdAt, b.invoicedAt ?? b.createdAt)) ?? [];
});

const invoicesEnabled = computed(() => app === 'dashboard' && (organization.value?.meta.invoicesEnabled ?? false));

const invoiceablePayments = computed(() => {
    return detailedItem.value?.payments.filter(p => !p.invoiceId && !p.isFailed && (p.method !== PaymentMethod.Credits || p.isSucceeded) && (p.price !== 0 || p.roundingAmount !== 0)) ?? [];
});

// Online payments that can still be (partially) refunded via the payment provider (only Mollie for now),
// most recent first (note: refundedAmount and pendingRefundAmount are negative)
const refundableOnlinePayments = computed(() => {
    return detailedItem.value?.payments
        .filter(p => p.provider === PaymentProvider.Mollie && p.type === PaymentType.Payment && p.isSucceeded && p.price + p.refundedAmount + p.pendingRefundAmount > 0)
        .sort((a, b) => Sorter.byDateValue(a.paidAt ?? a.createdAt, b.paidAt ?? b.createdAt)) ?? [];
});

const showBalanceSettelment = computed(() => {
    const hasOnlyDeferredPayments = !detailedItem.value?.filteredBalanceItems
        .some(b => b.dueAt && b.dueAt < new Date());

    return detailedItem.value?.amountOpen === 0 && detailedItem.value?.filteredBalanceItems.length
        && !hasOnlyDeferredPayments;
});

function getContactName(contact: ReceivableBalanceObjectContact) {
    return [contact.firstName, contact.lastName].filter(Boolean).join(' ') || $t('%aIH');
}

// Load detailed item
onMounted(async () => {
    await reload();
});

async function reload() {
    try {
        const response = await context.value.authenticatedServer.request({
            method: 'GET',
            path: `/receivable-balances/${props.item.objectType}/${props.item.object.id}`,
            decoder: DetailedReceivableBalance as Decoder<DetailedReceivableBalance>,
            owner,
        });

        if (!detailedItem.value) {
            detailedItem.value = response.data;

            if (detailedItem.value.filteredBalanceItems.length <= 4) {
                selectedTab.value = 'individual';
            }
        } else {
            const lastPayment = detailedItem.value.payments.sort((a, b) => Sorter.byDateValue(a.createdAt, b.createdAt))[0];
            detailedItem.value.deepSet(response.data);
            const newLastPayment = detailedItem.value.payments.sort((a, b) => Sorter.byDateValue(a.createdAt, b.createdAt))[0];

            // Show a toast when an automatic reallocation happened because of some change
            if ((newLastPayment && !lastPayment) || (newLastPayment && lastPayment && lastPayment.createdAt < newLastPayment.createdAt)) {
                if (newLastPayment.type === PaymentType.Reallocation) {
                    new Toast($t('%1I4'), 'wand ' + newLastPayment.theme).show();
                }
            }
        }

        // in case a placeholder was used for the item, deepsetting the placeholder causes the detailedItem to loose its balanceItems and payments because the prop item is a ReceivableBalance and not a DetailedReceivableBalance
        if (response.data.id === props.item.id) {
            props.item.deepSet(response.data);
        }
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
}

// Listen for patches in payments
GlobalEventBus.addListener(owner, 'paymentPatch', async () => {
    // Reload members and family
    reloadFamily().catch(reportCaughtException('browser.components.receivable_balance_box'));

    await reload();
});

GlobalEventBus.addListener(owner, 'balanceItemPatch', async () => {
    await reload();
});

async function reloadFamily() {
    if (!props.member) {
        return;
    }
    await loadFamily(props.member, { shouldRetry: false });
}

async function createPayment(type: PaymentType) {
    if (!detailedItem.value) {
        return;
    }

    const payment = PaymentGeneral.create({
        method: PaymentMethod.Transfer,
        status: PaymentStatus.Succeeded,
        type,
        paidAt: new Date(),
        payingOrganization: props.payingOrganization,
        customer: detailedItem.value.object.customers.length > 0
            ? detailedItem.value.object.customers[0]
            : null,
    });

    if (props.item.objectType === ReceivableBalanceType.organization) {
        payment.payingOrganizationId = props.item.object.id;
    }

    const component = AsyncComponent(() => import('#payments/EditPaymentView.vue'), {
        createBalanceItem,
        payment,
        customers: detailedItem.value.object.customers,
        balanceItems: computed(() => detailedItem.value?.filteredBalanceItems ?? []),
        family: props.member?.family ?? null,
        isNew: true,
        refundablePayments: refundableOnlinePayments.value,
        saveHandler: async () => {
            await reload();
            // Also reload member outstanding amount of the whole family
            await reloadFamily();
        },
    });
    await present({
        components: [component],
        modalDisplayStyle: 'popup',
    });
}

async function createInvoice() {
    const component = AsyncComponent(() => import('#payments/SelectPaymentsToInvoiceView.vue'), {
        payments: invoiceablePayments.value,
        saveHandler: async () => {
            await reload();
        },
    });
    await present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: component,
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

async function createBalanceItem() {
    const balanceItem = BalanceItemWithPayments.create({});

    if (props.item.objectType === ReceivableBalanceType.member) {
        balanceItem.memberId = props.item.object.id;
    }

    if (props.item.objectType === ReceivableBalanceType.organization) {
        balanceItem.payingOrganizationId = props.item.object.id;
    }

    if (props.item.objectType === ReceivableBalanceType.user) {
        balanceItem.userId = props.item.object.id;
    }

    if (props.item.objectType === ReceivableBalanceType.userWithoutMembers) {
        balanceItem.userId = props.item.object.id;
    }

    const component = AsyncComponent(() => import('#payments/EditBalanceItemView.vue'), {
        balanceItem,
        isNew: true,
        saveHandler: async () => {
            await reload();
            // Also reload member outstanding amount of the whole family
            await reloadFamily();
        },
    });
    await present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: component,
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}
</script>
