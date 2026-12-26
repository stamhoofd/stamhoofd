<template>
    <div class="st-view payment-view" data-testid="payment-view">
        <STNavigationBar :title="title">
            <template #right>
                <button v-if="showBackForward" v-tooltip="$t('%hA')" type="button" class="button icon arrow-up" :disabled="!hasPrevious" @click="goBack" />
                <button v-if="showBackForward" v-tooltip="$t('%hB')" type="button" class="button icon arrow-down" :disabled="!hasNext" @click="goForward" />
                <button v-if="canWrite" v-tooltip="$t('%1Ki')" type="button" class="button icon edit" @click="editPayment" />
                <button v-if="auth.hasFullAccess() && payment.organizationId === organization?.id" v-tooltip="$t('%1KS')" type="button" class="button icon history" @click="viewAudit" />
            </template>
        </STNavigationBar>

        <main>
            <p v-if="payment.type !== PaymentType.Payment && payment.method !== PaymentMethod.Unknown" :class="'style-title-prefix ' + payment.theme">
                <span>{{ PaymentTypeHelper.getName(payment.type) }}</span>
                <span :class="'icon small ' + PaymentTypeHelper.getIcon(payment.type)" />
            </p>

            <STTitle>
                {{ title }}
                <template #suffix>
                    <STTag v-if="statusLabel" :label="statusLabel" :icon="getPaymentStatusStyle(payment.status).icon" :variant="getPaymentStatusStyle(payment.status).color" />
                </template>
            </STTitle>

            <template v-if="canWrite">
                <p v-if="payment.type === PaymentType.Reallocation">
                    {{ $t('%hC', {platform: platform.config.name}) }}
                </p>
                <p v-if="payment.method === PaymentMethod.Transfer && payment.isFailed" class="error-box">
                    {{ $t('%hD') }}
                </p>

                <p v-if="payment.isPending && payment.method === PaymentMethod.Transfer && payment.isOverDue && payment.type == PaymentType.Payment" class="warning-box">
                    {{ $t('%hE') }}
                </p>

                <p v-if="payment.isPending && payment.type == PaymentType.Refund && !payment.provider" class="warning-box">
                    {{ $t("%hV") }}
                </p>

                <p v-if="payment.isPending && payment.type == PaymentType.Refund && payment.provider" class="info-box">
                    {{ $t('%Zaa') }}
                </p>
            </template>

            <p v-if="payment.refundedAmount" class="warning-box">
                {{ $t('%1Ug', {price: formatPrice(payment.refundedAmount)}) }}
            </p>

            <p v-if="payment.pendingRefundAmount" class="warning-box">
                {{ $t('%Zai', {price: formatPrice(-payment.pendingRefundAmount)}) }}
            </p>
            <p v-if="!payment.customer" class="info-box">
                {{ $t('%hO') }}
            </p>

            <STErrorsDefault :error-box="errors.errorBox" />

            <STDefinitionList :aria-label="$t('%YI')">
                <STDefinitionListItem v-if="showPaidAt" icon="clock" :label="paidAtLabel" :value="formatDateTime(payment.paidAt!)" />
                <STDefinitionListItem v-else icon="clock" :label="$t('%1JJ')" :value="formatDateTime(payment.createdAt)" />
                <STDefinitionListItem v-for="balance in receivableBalances" :key="balance.objectType + '/' + balance.objectId" :icon="balance.objectType === ReceivableBalanceType.organization ? 'company' : 'user'" :label="capitalizeFirstLetter(getReceivableBalanceTypeName(balance.objectType))" selectable @click="openReceivableBalance(balance)">
                    <NameWithThumbnail :name="balance.name" :icon="balance.objectType === ReceivableBalanceType.organization ? 'company' : 'user'" :picture="getPicture(balance)" />
                </STDefinitionListItem>
                <STDefinitionListItem v-if="payment.settlement" icon="receive" :label="$t('%hL')" :value="formatDate(payment.settlement.settledAt, true)" />
                <STDefinitionListItem v-if="payment.transferFee" icon="calculator" :label="$t('%hM')" :value="formatPrice(payment.transferFee)" :description="$t('Incl. {percentage}% BTW', {percentage: VATPercentage.toString()})">
                    <template #suffix>
                        <STButton variant="icon" size="tiny" icon="info-circle" :label="$t('%19t')" :href="$domains.getDocs('transactiekosten-inhouding')" target="_blank" />
                    </template>
                </STDefinitionListItem>
                <STDefinitionListItem v-if="payment.serviceFeePayout" icon="calculator" :label="$t('%1Zu')" :value="formatPrice(payment.serviceFeePayout)" :description="$t('Incl. {percentage}% BTW', {percentage: VATPercentage.toString()})">
                    <template #suffix>
                        <STButton variant="icon" size="tiny" icon="info-circle" :label="$t('%19t')" :href="$domains.getDocs('transactiekosten-inhouding')" target="_blank" />
                    </template>
                </STDefinitionListItem>
                <STDefinitionListItem v-if="payment.serviceFeeManualCharged" icon="calculator" :label="$t('%1Zu')" :value="formatPrice(payment.serviceFeeManualCharged)" :description="$t('%1by')" />
                <STDefinitionListItem v-else-if="payment.serviceFeeManual" icon="calculator" :label="$t('%1Zu')" :value="formatPrice(payment.serviceFeeManual)" :description="$t('%1Yn')" />
                <STDefinitionListItem v-if="payment.method === PaymentMethod.Transfer" icon="feedback-line" :label="$t('%J8')" :value="payment.transferDescription" copyable />
                <STDefinitionListItem v-if="payment.method === PaymentMethod.Transfer && payment.transferSettings" icon="bank" :label="payment.price >= 0 ? $t('%hG') : $t('%hH')" :value="payment.transferSettings.iban ? Formatter.iban(payment.transferSettings.iban) : payment.transferSettings.creditor" :description="payment.transferSettings.iban ? payment.transferSettings.creditor : null" copyable />
                <STDefinitionListItem v-if="payment.iban" icon="bank" :label="payment.method === PaymentMethod.CreditCard ? $t('%MH') : $t('%hJ')" :value="Formatter.iban(payment.iban)" :description="payment.ibanName ? $t('%hK', {name: payment.ibanName}) : null" copyable />
                <STDefinitionListItem v-else icon="bank" :label="$t('%Zba')" :value="payment.ibanName" />
                <STDefinitionListItem v-if="canWrite && payment.invoiceId" icon="file" :label="$t('%1Mm')" :value="$t('%1JO')" selectable @click="openInvoice">
                    <template #suffix>
                        <STIcon name="success" size="small" variant="success" />
                    </template>
                </STDefinitionListItem>
                <!-- With access to its outstanding balance, the paying organization already has a row above -->
                <STDefinitionListItem v-if="payment.payingOrganization && !receivableBalances.some(b => b.objectId === payment.payingOrganizationId)" icon="company" :label="$t('%1PI')" :value="payment.payingOrganization.name" copyable>
                    <template #actions>
                        <OrganizationThumbnail :organization="payment.payingOrganization" />
                    </template>
                </STDefinitionListItem>
                <STDefinitionListItem v-if="payment.customer" icon="file-filled" :label="$t('%1Ke')" :value="payment.customer.dynamicName" copyable>
                    <template #footer>
                        <STDefinitionList size="small">
                            <CustomerDefinitionListItems :customer="payment.customer" hide-name />
                        </STDefinitionList>
                    </template>
                </STDefinitionListItem>
            </STDefinitionList>

            <template v-if="payment.balanceItemPayments.length">
                <STSeparator />
                <PaymentItemsBox :payment="payment" :can-write="canWrite" />
            </template>

            <ActionButtonsBox :title="$t('%16X')" :actions="paymentActions" />

            <template v-if="showPaidAt || (payment.provider && payment.providerPaymentId) || payment.payingOrganization">
                <STSeparator />
                <STTitle :level="2">
                    {{ $t('Technisch') }}
                </STTitle>
                <STDefinitionList>
                    <STDefinitionListItem v-if="payment.provider" :label="$t('ID bij {provider}', {provider: getPaymentProviderName(payment.provider)})" :value="payment.providerPaymentId" copyable data-testid="provider-payment-id" />
                    <STDefinitionListItem :label="$t('%5')" :value="payment.payingOrganization?.uri" copyable />
                    <STDefinitionListItem v-if="showPaidAt" :label="$t('%1JJ')" :value="formatDateTime(payment.createdAt)" />
                </STDefinitionList>
            </template>
        </main>
    </div>
</template>

<script lang="ts" setup>

import { reportCaughtException } from '#errors/reportCaughtException';
import { useAppContext } from '#context/appContext.ts';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import { useErrors } from '#errors/useErrors.ts';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus.ts';
import { useAuth } from '#hooks/useAuth.ts';
import { useBackForward } from '#hooks/useBackForward.ts';
import { useContext } from '#hooks/useContext.ts';
import { useFeatureFlagComputed } from '#hooks/useFeatureFlag.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import STNavigationBar from '#navigation/STNavigationBar.vue';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { Decoder, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder, PatchableArray } from '@stamhoofd/common-encoding';
import type { BalanceItem } from '@stamhoofd/structures';
import { profilePictureFeatureFlag } from '@stamhoofd/structures/helpers/profilePictureFeature.js';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { BalanceItemPaymentDetailed, BalanceItemRelationType, Company, DetailedReceivableBalance, getPaymentProviderName, getReceivableBalanceTypeName, Invoice, LimitedFilteredRequest, Payment, PaymentCustomer, PaymentGeneral, PaymentMethod, PaymentProvider, PaymentStatus, PaymentType, PaymentTypeHelper, ReceivableBalanceType } from '@stamhoofd/structures';

import { AsyncComponent } from '#containers/AsyncComponent.ts';
import PromiseView from '#containers/PromiseView.vue';
import { useInvoicesObjectFetcher } from '#fetchers/useInvoicesObjectFetcher.ts';
import { SimpleError } from '@stamhoofd/common-errors';
import { ComponentWithProperties, NavigationController, usePresent, useShow } from '@stamhoofd/browser-navigation';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { useMemberPictures } from '#members/hooks/useMemberPictures.ts';
import { Formatter } from '@stamhoofd/utility';
import { computed, ref } from 'vue';
import NameWithThumbnail from '../thumbnails/NameWithThumbnail.vue';
import OrganizationThumbnail from '../thumbnails/OrganizationThumbnail.vue';

import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import STTag from '@stamhoofd/ui/typography/STTag.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import type { ActionButton } from './components/ActionButtonsBox.vue';
import ActionButtonsBox from './components/ActionButtonsBox.vue';
import { getPaymentStatusStyle } from './paymentIcons.ts';
import PaymentItemsBox from './PaymentItemsBox.vue';
import CustomerDefinitionListItems from './components/CustomerDefinitionListItems.vue';

const props = withDefaults(
    defineProps<{
        payment: PaymentGeneral;
        getNext?: ((payment: PaymentGeneral) => PaymentGeneral | null) | null;
        getPrevious?: ((payment: PaymentGeneral) => PaymentGeneral | null) | null;
    }>(), {
        getNext: null,
        getPrevious: null,
    },
);

const { hasNext, hasPrevious, goBack, goForward, showBackForward } = useBackForward('payment', props);
const errors = useErrors();
const title = computed(() => props.payment.title);
const isManualMethod = computed(() => props.payment.method === PaymentMethod.Transfer || props.payment.method === PaymentMethod.PointOfSale || props.payment.method === PaymentMethod.Unknown);
const showPaidAt = computed(() => !!props.payment.paidAt && (props.payment.type === PaymentType.Payment || props.payment.type === PaymentType.Refund));
const paidAtLabel = computed(() => {
    if (props.payment.price === 0) {
        return $t('%16v');
    }
    return props.payment.price > 0 ? $t('%wY') : $t('%h1');
});
const statusLabel = computed(() => {
    if (props.payment.isPending) {
        return $t('%1OL');
    }
    if (props.payment.isFailed) {
        return $t('%1D5');
    }
    if (!props.payment.isSucceeded) {
        return null;
    }
    switch (props.payment.type) {
        case PaymentType.Payment: return $t('%1OD');
        case PaymentType.Refund: return $t('Terugbetaald');
        default: return null;
    }
});
const auth = useAuth();
const app = useAppContext();
const canWrite = computed(() => app === 'dashboard' && auth.canAccessPayment(props.payment, PermissionLevel.Write));

// Refunding via the payment provider is only possible for Mollie payments (for now)
// (note: refundedAmount and pendingRefundAmount are negative)
const canRefundOnline = computed(() => {
    return props.payment.provider === PaymentProvider.Mollie
        && props.payment.isSucceeded
        && props.payment.type === PaymentType.Payment
        && props.payment.price + props.payment.refundedAmount + props.payment.pendingRefundAmount > 0
        && props.payment.organizationId === organization.value?.id;
});

// The action buttons are only shown for manual methods, when invoices are enabled or when an online refund is possible
const canShowActions = computed(() => canWrite.value && (isManualMethod.value || !!organization.value?.meta.invoicesEnabled || canRefundOnline.value));

const paymentActions = computed<ActionButton[]>(() => {
    const payment = props.payment;
    const canShow = canShowActions.value;

    return [
        {
            name: $t('%ZaM'),
            description: $t('%Zaj'),
            icon: 'card',
            iconClass: 'error',
            asideIcon: 'undo small',
            listItemClass: 'theme-error',
            testId: 'refund-online-button',
            enabled: canShow && canRefundOnline.value,
            action: refundOnline,
        },
        {
            name: $t('%hP'),
            description: $t('%hW'),
            icon: 'bank',
            iconClass: 'primary',
            asideIcon: 'hourglass small',
            enabled: canShow && payment.isFailed && payment.type === PaymentType.Payment,
            action: markPending,
        },
        {
            name: $t('%1JQ'),
            description: payment.webshopIds.length ? $t('%hQ') : undefined,
            icon: 'bank',
            iconClass: 'success',
            asideIcon: 'success small',
            enabled: canShow && ((payment.canChangeStatus && payment.isPending && payment.type === PaymentType.Payment) || (payment.isFailed && payment.type !== PaymentType.Payment)),
            action: markPaid,
        },
        {
            name: $t('%hR'),
            description: payment.method === PaymentMethod.Transfer ? $t('%hS') : $t('%hT'),
            icon: 'bank',
            iconClass: 'primary',
            asideIcon: 'hourglass small',
            enabled: canShow && payment.isSucceeded && payment.type === PaymentType.Payment && payment.canChangeStatus,
            action: markPending,
        },
        {
            name: $t('%1Lh'),
            description: payment.type !== PaymentType.Payment ? $t('%hU') : (payment.method === PaymentMethod.Transfer ? $t('%1K0') : $t('%1K1')),
            icon: 'bank',
            iconClass: 'error',
            asideIcon: 'canceled small',
            enabled: canShow && !payment.invoiceId && payment.canChangeStatus && (payment.isPending || (payment.isSucceeded && payment.type !== PaymentType.Payment && payment.type !== PaymentType.Reallocation)),
            action: markFailed,
        },
        {
            name: $t('%1K2'),
            description: $t('%1K3'),
            icon: 'receipt',
            iconClass: 'primary',
            asideIcon: 'add small',
            enabled: canShow && !!organization.value?.meta.invoicesEnabled && !payment.invoiceId,
            action: createInvoice,
        },
    ];
});

const VATPercentage = 21; // todo
const context = useContext();
const owner = useRequestOwner();
const markingPaid = ref(false);
const platform = usePlatform();
const present = usePresent();
const show = useShow();
const organization = useOrganization();

async function reload() {
    try {
        const response = await context.value.authenticatedServer.request({
            method: 'GET',
            path: `/payments/${props.payment.id}`,
            decoder: PaymentGeneral as Decoder<PaymentGeneral>,
            owner,
            shouldRetry: true,
        });
        props.payment.deepSet(response.data);
    } catch (e) {
        Toast.fromError(e).show();
    }
}

async function editPayment() {
    await reload();
    await present({
        components: [
            AsyncComponent(() => import('./EditPaymentView.vue'), {
                payment: props.payment,
                isNew: false,
                balanceItems: [],
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

async function markPaid() {
    if (!await CenteredMessage.confirm({
        title: $t('%1K5'),
        confirmText: $t('%1K6'),
        destructive: false,
    })) {
        return;
    }
    await mark(PaymentStatus.Succeeded);
}

async function markPending() {
    if (props.payment.status === PaymentStatus.Succeeded) {
        if (!await CenteredMessage.confirm({
            title: $t('%1K7'),
            confirmText: $t('%1K8'),
            description: $t('%1K9'),
            destructive: false,
        })) {
            return;
        }
    } else {
        if (!await CenteredMessage.confirm({
            title: $t('%1KA'),
            confirmText: $t('%1KB'),
            description: $t('%1KC'),
            destructive: false,
        })) {
            return;
        }
    }
    await mark(PaymentStatus.Pending);
}

async function markFailed() {
    if (!await CenteredMessage.confirm({
        title: $t('%1KD'),
        confirmText: $t('%1Jy'),
        description: $t('%1KE'),
    })) {
        return;
    }
    await mark(PaymentStatus.Failed);
}

async function mark(status: PaymentStatus) {
    if (markingPaid.value) {
        return;
    }

    markingPaid.value = true;

    try {
        const data: PatchableArrayAutoEncoder<Payment> = new PatchableArray();
        data.addPatch(Payment.patch({
            id: props.payment.id,
            status,
        }));

        // Create a patch for this payment
        const response = await context.value.authenticatedServer.request({
            method: 'PATCH',
            path: '/organization/payments',
            body: data,
            decoder: new ArrayDecoder(PaymentGeneral as Decoder<PaymentGeneral>),
            shouldRetry: false,
        });
        props.payment.deepSet(response.data[0]);
        GlobalEventBus.sendEvent('paymentPatch', props.payment).catch(reportCaughtException('browser.application.event_listener'));
        Toast.success($t('%Mb')).setHide(1000).show();
    } catch (e) {
        Toast.fromError(e).show();
    }
    markingPaid.value = false;
}

async function refundOnline() {
    await reload();

    // Default: fully reverse the items of this payment (the user can deselect or lower amounts)
    const fullPrices = new Map<string, number>();
    for (const item of props.payment.balanceItemPayments) {
        fullPrices.set(item.balanceItem.id, (fullPrices.get(item.balanceItem.id) ?? 0) - item.price);
    }
    const balanceItems = [...new Map(props.payment.balanceItemPayments.map(p => [p.balanceItem.id, p.balanceItem])).values()];

    const refund = PaymentGeneral.create({
        type: PaymentType.Refund,
        // Refund online via this payment by default (the user can still switch to
        // e.g. a manual transfer in the view)
        reversingPaymentId: props.payment.id,
        method: props.payment.method,
        status: PaymentStatus.Succeeded,
        paidAt: new Date(),
        customer: props.payment.customer,
        payingOrganization: props.payment.payingOrganization,
        payingOrganizationId: props.payment.payingOrganizationId,
        payingUserId: props.payment.payingUserId,
        balanceItemPayments: balanceItems.map(balanceItem => BalanceItemPaymentDetailed.create({
            balanceItem,
            price: fullPrices.get(balanceItem.id) ?? 0,
        })),
    });

    await present({
        components: [
            AsyncComponent(() => import('./EditPaymentView.vue'), {
                payment: refund,
                isNew: true,
                balanceItems,
                getFullPrice: (item: BalanceItem) => fullPrices.get(item.id) ?? 0,
                refundablePayments: [props.payment],
                saveHandler: async () => {
                    // Reload the refunded payment (refundedAmount changed)
                    await reload();
                },
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

async function viewAudit() {
    await present({
        components: [
            AsyncComponent(() => import('#audit-logs/AuditLogsView.vue'), {
                objectIds: [props.payment.id],
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

async function createInvoice() {
    if (!canWrite.value) {
        return;
    }

    try {
        const invoice = Invoice.create({
            seller: organization.value?.defaultCompanies[0] ?? Company.create({}),
            customer: props.payment.customer ?? PaymentCustomer.create({}),
            payments: [props.payment],
        });
        invoice.buildFromPayments();

        // Payments that cancel each other out completely can only be booked with a receipt
        if (invoice.totalWithVAT === 0 && invoice.items.length === 0) {
            invoice.isReceipt = true;
        }

        const component = AsyncComponent(() => import('./EditInvoiceView.vue'), {
            invoice,
            isNew: true,
            saveHandler: (updated: Invoice) => {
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
    } catch (e) {
        Toast.fromError(e).show();
    }
}
type ReceivableBalanceRef = {
    objectType: ReceivableBalanceType;
    objectId: string;
    name: string;
};

const receivableBalances = computed<ReceivableBalanceRef[]>(() => {
    const payment = props.payment;
    if (app !== 'dashboard' || !auth.hasAccessRight(AccessRight.OrganizationFinanceDirector) || payment.organizationId !== organization.value?.id) {
        return [];
    }

    const map = new Map<string, ReceivableBalanceRef>();
    const add = (objectType: ReceivableBalanceType, objectId: string, name: string | null) => {
        const key = objectType + '/' + objectId;
        if (!map.has(key)) {
            map.set(key, { objectType, objectId, name: name || Formatter.capitalizeFirstLetter(getReceivableBalanceTypeName(objectType)) });
        }
    };

    if (payment.payingOrganizationId) {
        add(ReceivableBalanceType.organization, payment.payingOrganizationId, payment.payingOrganization?.name ?? null);
    }

    for (const { balanceItem } of payment.balanceItemPayments) {
        if (balanceItem.payingOrganizationId) {
            add(ReceivableBalanceType.organization, balanceItem.payingOrganizationId, balanceItem.payingOrganizationId === payment.payingOrganizationId ? (payment.payingOrganization?.name ?? null) : null);
        } else if (balanceItem.memberId) {
            add(ReceivableBalanceType.member, balanceItem.memberId, balanceItem.relations.get(BalanceItemRelationType.Member)?.name.toString() ?? null);
        } else if (balanceItem.userId) {
            add(ReceivableBalanceType.userWithoutMembers, balanceItem.userId, balanceItem.userId === payment.payingUserId ? (payment.customer?.name ?? null) : null);
        }
    }

    return [...map.values()];
});

const hasProfilePictures = useFeatureFlagComputed(profilePictureFeatureFlag);
const memberPictures = useMemberPictures(() => receivableBalances.value.filter(b => b.objectType === ReceivableBalanceType.member).map(b => b.objectId));

function getPicture({ objectType, objectId }: ReceivableBalanceRef) {
    if (objectType === ReceivableBalanceType.member) {
        return memberPictures.value.get(objectId);
    }
    // The picture of an account is only visible for its owner
    return hasProfilePictures.value && context.value.user?.id === objectId ? context.value.user.profilePicture : null;
}

async function openReceivableBalance(balance: ReceivableBalanceRef) {
    await present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: new ComponentWithProperties(PromiseView, {
                    promise: async () => {
                        const response = await context.value.authenticatedServer.request({
                            method: 'GET',
                            path: `/receivable-balances/${balance.objectType}/${balance.objectId}`,
                            decoder: DetailedReceivableBalance as Decoder<DetailedReceivableBalance>,
                            owner,
                        });
                        return AsyncComponent(() => import('./ReceivableBalanceView.vue'), {
                            item: response.data,
                            getNext: () => null,
                            getPrevious: () => null,
                        });
                    },
                }),
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

const fetchInvoice = useInvoicesObjectFetcher();
async function openInvoice() {
    if (!props.payment.invoiceId) {
        return;
    }

    try {
        const result = await fetchInvoice.fetch(new LimitedFilteredRequest({
            filter: {
                id: props.payment.invoiceId,
            },
            limit: 1,
        }));
        if (result.results.length === 1) {
            const invoice = result.results[0];
            await show({
                components: [
                    AsyncComponent(() => import('./InvoiceView.vue'), {
                        invoice,
                    }),
                ],
            });
        } else {
            throw new SimpleError({
                code: 'not_found',
                message: $t('%1dK'),
            });
        }
    } catch (e) {
        Toast.fromError(e).show();
    }
}
</script>
