<template>
    <div v-if="canShowOrder" class="st-view order-view" data-testid="order-view">
        <STNavigationBar :title="$t(`%x3`) + order.number">
            <template #right>
                <button v-if="showBackForward" v-tooltip="$t('%VO')" type="button" class="button icon arrow-up" :disabled="!hasPrevious" @click="goBack" />
                <button v-if="showBackForward" v-tooltip="$t('%VP')" type="button" class="button icon arrow-down" :disabled="!hasNext" @click="goForward" />
                <button v-if="hasWrite" v-tooltip="$t('%f9')" type="button" class="button icon edit" :aria-label="$t('%f9')" data-testid="edit-order-button" @click="editOrder" />
                <button v-long-press="(e: MouseEvent) => showContextMenu(e)" v-tooltip="$t('%GZ')" class="button icon more" type="button" :aria-label="$t('%GZ')" @click.prevent="showContextMenu" @contextmenu.prevent="showContextMenu" />
            </template>
        </STNavigationBar>
        <main>
            <STTitle>
                {{ $t('%x3') }}{{ order.number }}
                <template #suffix>
                    <STButton v-if="hasWrite" variant="outline" size="small" :icon="statusStyle.icon" :icon-variant="statusStyle.color" :label="$t('%1A') + ': ' + statusName" aria-haspopup="menu" data-testid="order-status-button" @click="markAs">
                        {{ statusName }}
                        <template #suffix>
                            <STIcon name="arrow-down-small" size="small" />
                        </template>
                    </STButton>
                    <STTag v-else :label="statusName" :icon="statusStyle.icon" :variant="statusStyle.color" />
                </template>
            </STTitle>

            <div v-if="hasWarnings" class="hover-box container">
                <ul class="member-records">
                    <li v-for="warning in sortedWarnings" :key="warning.id" :class="{ [warning.type]: true }">
                        <span :class="'icon '+warning.icon" />
                        <span class="text">{{ warning.text }}</span>
                    </li>
                </ul>
                <hr>
            </div>

            <STDefinitionList :aria-label="$t('%YI')">
                <STDefinitionListItem :label="$t('%ZwU')" :value="order.data.customer.name || order.data.customer.email" :description="order.data.customer.name ? order.data.customer.email : null" truncate-description :placeholder="$t('%1CJ')" :variant="emailWarning ? 'warning' : undefined" :variant-label="emailWarning ?? undefined" selectable data-testid="order-customer-row" @click="openCustomer" />
                <STDefinitionListItem v-if="order.data.checkoutMethod" :label="order.data.checkoutMethod.typeName" :description="order.data.timeSlot ? Formatter.capitalizeFirstLetter(order.data.timeSlot.toString()) : null" selectable data-testid="order-checkout-method-row" @click="openCheckoutMethod">
                    <NameWithThumbnail plain :icon="checkoutMethodIcons[order.data.checkoutMethod.type]" :name="order.data.checkoutMethod.name || order.data.checkoutMethod.typeName" />
                </STDefinitionListItem>
                <STDefinitionListItem v-if="order.totalToPay || !webshop?.isAllFree" :label="$t('%VQ')" :value="formatPrice(order.totalToPay)" />
                <STDefinitionListItem v-if="(order.totalToPay || !webshop?.isAllFree) && (isMissingPayments || (order.pricePaid > 0 && order.pricePaid !== order.totalToPay))" :label="$t('%1OD')" :value="formatPrice(order.pricePaid)" :variant="order.openBalance > 0 ? 'warning' : undefined" :description="order.openBalance > 0 ? $t('%aKG', {price: formatPrice(order.openBalance)}) : null" />
                <STDefinitionListItem v-if="order.validAt" :label="$t('%VR')" :value="formatDateTime(order.validAt)" />
                <STDefinitionListItem v-for="(payment, index) in order.payments" :key="payment.id" v-long-press="(e: MouseEvent) => (hasPaymentsWrite && (payment.method === 'Transfer' || payment.method === 'PointOfSale') && order.payments.length === 1 ? changePaymentStatus(e) : null)" :label="getOrderPaymentTitle(payment, index, order.payments)" :selectable="hasPaymentsWrite" data-testid="order-payment-row" @click="openPayment(payment)" @contextmenu.prevent="hasPaymentsWrite && (payment.method === 'Transfer' || payment.method === 'PointOfSale') && order.payments.length === 1 ? changePaymentStatus($event) : null">
                    <PaymentMethodName :name="getName(payment.method)" :method="payment.method" :type="payment.type" />
                    <template v-if="payment.status !== 'Succeeded'" #suffix>
                        <STIcon name="hourglass" size="small" :label="$t('%1OL')" />
                    </template>
                    <template v-if="order.payments.length > 1" #right>
                        <STPrice :label="formatPrice(payment.price)" />
                    </template>
                </STDefinitionListItem>
                <STDefinitionListItem v-if="hasTickets" :label="tickets.length > 1 || (!hasSingleTickets && tickets.length === 0) ? $t('%1t') : $t('%2K')" :value="loadingTickets ? '-' : ticketStatus" :selectable="tickets.length > 0" data-testid="tickets-button" @click="openTickets()" />
                <STDefinitionListItem v-for="a in order.data.fieldAnswers" :key="a.field.id" layout="stacked" :label="a.field.name" :value="a.answer" :placeholder="$t('%1CJ')" />
                <STDefinitionListItem layout="stacked" :label="$t('%Ve')" :value="order.data.comments" data-testid="order-comments-row">
                    <template v-if="hasWrite" #actions>
                        <STButton variant="icon" size="small" icon="edit" :label="$t('%ZoU')" @click="editComments()" />
                    </template>
                </STDefinitionListItem>
            </STDefinitionList>

            <!-- Questions about the customer belong to the customer details: no separate title -->
            <RecordCategoryAnswersBox v-if="customerRecordCategory" :category="customerRecordCategory" :value="order.data" />

            <p v-if="didChangePrice" class="warning-box">
                {{ $t('%VU') }}
            </p>

            <p v-if="hasPaymentsWrite && isMissingPayments" class="warning-box">
                {{ $t('%VV') }}
            </p>

            <button v-if="hasPaymentsWrite && isMissingPayments" class="button text" type="button" @click="createPayment">
                <span class="icon add" />
                <span>{{ $t('%VW') }}</span>
            </button>

            <hr>
            <p v-for="code of order.data.discountCodes" :key="code.id" class="discount-box icon label">
                <span>{{ $t('%1MX') }} <span class="style-discount-code">{{ code.code }}</span></span>
            </p>

            <STMessageBox v-if="uitpasRegistrations.some(r => r.isFailed)" class="uitpas-message" variant="warning" data-testid="uitpas-failed-message">
                {{ $t('Niet alle kansentarieven zijn in orde bij UiTPAS.') }}
                <template v-if="hasWrite" #button>
                    <STButton variant="outline" size="small" icon="retry" :loading="retryingUitpas" @click="retryUitpas">
                        {{ $t('%1EU') }}
                    </STButton>
                </template>
            </STMessageBox>
            <STMessageBox v-else-if="uitpasLoadingFailed" class="uitpas-message" variant="warning" data-testid="uitpas-loading-failed-message">
                {{ $t('We konden niet nakijken of de kansentarieven geregistreerd zijn bij UiTPAS.') }}
                <template #button>
                    <STButton variant="outline" size="small" icon="retry" @click="reloadUitpasRegistrations">
                        {{ $t('%1EU') }}
                    </STButton>
                </template>
            </STMessageBox>

            <UitpasNotRegisteredMessage v-if="notRegisteredUitpas.length > 0" :count="notRegisteredUitpas.length" :can-register="hasWrite" @register="registerUitpas" />

            <STList v-if="webshop">
                <CartItemRow v-for="cartItem of order.data.cart.items" :key="cartItem.id" :cart-item="cartItem" :cart="order.data.cart" :webshop="webshop" :editable="false" :admin="true">
                    <template #details>
                        <OrderItemUitpasStatus :cart-item="cartItem" :registrations="uitpasRegistrations" />
                    </template>
                </CartItemRow>
            </STList>

            <hr>
            <PriceBreakdownBox :price-breakdown="order.data.priceBreakown" />

            <ViewRecordCategoryAnswersBox v-for="category in recordCategories" :key="'category-'+category.id" :category="category" :value="order.data" />
        </main>
    </div>
    <STNavigationBar v-else />
</template>

<script lang="ts" setup>
import { reportBrowserException, reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/common-networking';
import { isSyncAccessDenied, isSyncCancelled } from '../repositories/syncProgress';
import type { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { usePop, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { checkoutMethodIcons, orderStatusGroup } from '@stamhoofd/components/webshops/orderListMetadata.ts';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus.ts';
import { useRequestOwner } from '@stamhoofd/components/hooks/networking/useRequestOwner';
import { useAuth } from '@stamhoofd/components/hooks/useAuth.ts';
import { useBackForward } from '@stamhoofd/components/hooks/useBackForward.ts';
import { useEmailWarningMessage } from '@stamhoofd/components/hooks/useEmailInformation.ts';
import { useGlobalEventListener } from '@stamhoofd/components/hooks/useGlobalEventListener.ts';
import { useFeatureFlag } from '@stamhoofd/components/hooks/useFeatureFlag.ts';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform.ts';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';
import { usePositionableSheet } from '@stamhoofd/components/tables/usePositionableSheet.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';

import RecordCategoryAnswersBox from '@stamhoofd/components/records/components/RecordCategoryAnswersBox.vue';
import ViewRecordCategoryAnswersBox from '@stamhoofd/components/records/components/ViewRecordCategoryAnswersBox.vue';

import NameWithThumbnail from '@stamhoofd/components/thumbnails/NameWithThumbnail.vue';
import CartItemRow from '@stamhoofd/components/views/CartItemRow.vue';
import PriceBreakdownBox from '@stamhoofd/components/views/PriceBreakdownBox.vue';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import { getOrderPaymentTitle } from '@stamhoofd/components/payments/getOrderPaymentTitle.ts';
import PaymentMethodName from '@stamhoofd/components/payments/components/PaymentMethodName.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import STPrice from '@stamhoofd/ui/typography/STPrice.vue';
import STTag from '@stamhoofd/ui/typography/STTag.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import type { BalanceItemWithPrivatePayments, PrivateOrder, PrivateOrderWithTickets, PrivatePayment, TicketPrivate } from '@stamhoofd/structures';
import { UitpasRegistrationStatus } from '@stamhoofd/structures/webshops/UitpasRegistration.js';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { OrderStatusHelper, PaymentGeneral, PaymentMethod, PaymentMethodHelper, PaymentProvider, PaymentStatus, PaymentType, ProductType, RecordCategory, RecordWarning, WebshopTicketType } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import { useOrganizationManager } from '@stamhoofd/frontend-application/OrganizationManager';
import type { ComputedRef } from 'vue';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import type { WebshopManager } from '../WebshopManager';
import type { OpenTicketHandler } from '../tickets/TicketNavigation';
import OrderItemUitpasStatus from '../uitpas/OrderItemUitpasStatus.vue';
import { useOrderUitpasRegistrations } from '../uitpas/useOrderUitpasRegistrations';
import UitpasNotRegisteredMessage from '../uitpas/UitpasNotRegisteredMessage.vue';
import { uitpasRegistrationsChangedEvent, useUitpasRegistrationActions } from '../uitpas/useUitpasRegistrationActions';
import { OrderActionBuilder } from './OrderActionBuilder';

const props = withDefaults(defineProps<{
    initialOrder: PrivateOrderWithTickets;
    webshopManager: WebshopManager;
    openTicketHandler: OpenTicketHandler;
    getNext?: ((order: PrivateOrderWithTickets) => PrivateOrderWithTickets) | null;
    getPrevious?: ((order: PrivateOrderWithTickets) => PrivateOrderWithTickets) | null;
}>(), {
    getNext: null,
    getPrevious: null,
});

const present = usePresent();
const pop = usePop();
const { presentPositionableSheet } = usePositionableSheet();
const organizationManager = useOrganizationManager();
const platform = usePlatform();

const { hasNext, hasPrevious, goBack, goForward, showBackForward } = useBackForward('initialOrder', props);

const webshop = computed(() => props.webshopManager.webshop);
const auth = useAuth();
const featureEnabled = useFeatureFlag();

const canShowOrder = ref(false);

const isMissingPayments = computed(() => order.value.payments.reduce((a, b) => a + b.price, 0) !== order.value.totalToPay);
const didChangePrice = computed(() => order.value.balanceItems.flatMap(b => b.payments).length > 1 || isMissingPayments.value);

const order = computed(() => props.initialOrder) as ComputedRef<PrivateOrderWithTickets>;
const emailWarning = useEmailWarningMessage(computed(() => canShowOrder.value ? order.value.data.customer.email : null));
const loadingTickets = ref(false);

watch(() => order.value?.balanceItems, (n: BalanceItemWithPrivatePayments[], old: BalanceItemWithPrivatePayments[]) => {
    if (n === null) {
        return;
    }

    const succeededPayments = n.flatMap(i => i.payments.map(p => p.payment)).filter(item => item.status === PaymentStatus.Succeeded);

    const oldSucceededPayments = old.flatMap(i => i.payments.map(p => p.payment)).filter(item => item.status === PaymentStatus.Succeeded);

    if (succeededPayments.length !== oldSucceededPayments.length) {
        downloadNewTickets();
    }
});

const tickets = computed(() => order.value.tickets);
const hasWarnings = computed(() => warnings.value.length > 0);
const warnings = computed(() => {
    const warnings: RecordWarning[] = [];

    for (const answer of recordAnswers.value.values()) {
        warnings.push(...answer.getWarnings());
    }

    return warnings;
});

const sortedWarnings = computed(() => {
    return warnings.value.slice().sort(RecordWarning.sort);
});

function openTickets() {
    present({
        components: [
            AsyncComponent(() => import('./OrderTicketsView.vue'), {
                initialOrder: order.value,
                webshopManager: props.webshopManager,
                openTicketHandler: props.openTicketHandler,
            }),
        ],
        modalDisplayStyle: 'popup',
    }).catch(reportCaughtException('browser.navigation.present'));
}

/** Opens below the description of the row, and wide enough for labels next to the values. */
function openSheet(event: MouseEvent, view: ComponentWithProperties) {
    presentPositionableSheet(event, { components: [view] }, { padding: 36, width: 600 }).catch(reportCaughtException('browser.navigation.present'));
}

function openCustomer(event: MouseEvent) {
    openSheet(event, AsyncComponent(() => import('./OrderCustomerView.vue'), { order: order.value, webshopManager: props.webshopManager }));
}

function openCheckoutMethod(event: MouseEvent) {
    openSheet(event, AsyncComponent(() => import('./OrderCheckoutMethodView.vue'), { order: order.value, webshopManager: props.webshopManager }));
}

function openPayment(payment: PrivatePayment) {
    if (!hasPaymentsWrite.value) {
        return;
    }
    present({
        components: [
            AsyncComponent(() => import('@stamhoofd/components/payments/AsyncPaymentView.vue'), {
                payment,
            }),
        ],
        modalDisplayStyle: 'popup',
    }).catch(reportCaughtException('browser.navigation.present'));
}

const hasPaymentsWrite = computed(() => {
    if (auth.hasAccessRight(AccessRight.OrganizationManagePayments)) {
        return true;
    }

    if (auth.hasAccessRight(AccessRight.OrganizationFinanceDirector)) {
        return true;
    }

    if (!webshop.value) {
        return false;
    }

    return auth.canAccessWebshop(webshop.value, PermissionLevel.Write);
});

const hasWrite = computed(() => {
    if (!webshop.value) {
        return false;
    }

    return auth.canAccessWebshop(webshop.value, PermissionLevel.Write);
});

const hasSingleTickets = computed(() => (webshop.value ?? props.webshopManager.preview).meta.ticketType === WebshopTicketType.SingleTicket);

const hasTickets = computed(() => hasSingleTickets.value || order.value.data.cart.items.some(i => i.product.type === ProductType.Voucher || i.product.type === ProductType.Ticket));

const scannedCount = computed(() => {
    return tickets.value.reduce((c, ticket) => c + (ticket.scannedAt ? 1 : 0), 0);
});

const actionBuilder = new OrderActionBuilder({
    present: usePresent(),
    organizationManager: organizationManager.value,
    webshopManager: props.webshopManager,
    platform: platform.value,
});

const ticketStatus = computed(() => {
    if (tickets.value.length === 0) {
        return hasSingleTickets.value ? $t('%VS') : $t('%QS');
    }
    if (hasSingleTickets.value && tickets.value.length === 1) {
        return scannedCount.value === 1 ? $t('%V1') : $t('%1MZ');
    }
    return `${scannedCount.value} / ${tickets.value.length} ${$t('%VT')}`;
});

const statusName = computed(() => OrderStatusHelper.getName(order.value.status));
const statusStyle = computed(() => orderStatusGroup.getStyle(order.value.status));

function showContextMenu(event: MouseEvent) {
    const el = event.currentTarget as HTMLElement;
    const bounds = el.getBoundingClientRect();

    const displayedComponent = AsyncComponent(() => import('@stamhoofd/components/tables/TableActionsContextMenu.vue'), {
        x: bounds.left,
        y: bounds.bottom,
        xPlacement: 'right',
        yPlacement: 'bottom',
        actions: [...actionBuilder.getActions({ excludeEditButton: true }), actionBuilder.getCommentsAction(order.value)],
        selection: actionBuilder.getOrderSelection(order.value),
    });
    present(displayedComponent.setDisplayStyle('overlay')).catch(reportCaughtException('browser.navigation.present'));
}

function markAs(event: MouseEvent) {
    const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const displayedComponent = AsyncComponent(() => import('@stamhoofd/components/tables/TableActionsContextMenu.vue'), {
        x: bounds.left,
        y: bounds.bottom,
        xPlacement: 'right',
        yPlacement: 'bottom',
        actions: actionBuilder.getStatusActions(),
        selection: actionBuilder.getOrderSelection(order.value),
    });
    present(displayedComponent.setDisplayStyle('overlay')).catch(reportCaughtException('browser.navigation.present'));
}

function changePaymentStatus(event: TouchEvent | MouseEvent) {
    const x = (event as TouchEvent).changedTouches ? (event as TouchEvent).changedTouches[0].pageX : (event as MouseEvent).clientX;
    const y = (event as TouchEvent).changedTouches ? (event as TouchEvent).changedTouches[0].pageY : (event as MouseEvent).clientY;

    const displayedComponent = AsyncComponent(() => import('@stamhoofd/components/tables/TableActionsContextMenu.vue'), {
        x,
        y,
        xPlacement: 'right',
        yPlacement: 'bottom',
        actions: actionBuilder.getPaymentActions(),
        selection: actionBuilder.getOrderSelection(order.value),
    });
    present(displayedComponent.setDisplayStyle('overlay')).catch(reportCaughtException('browser.navigation.present'));
}

function editOrder() {
    actionBuilder.editOrder(order.value).catch(reportCaughtException('browser.dashboard.order_view'));
}

function editComments() {
    actionBuilder.editOrder(order.value, 'comments').catch(reportCaughtException('browser.dashboard.order_view'));
}

async function onOrdersDeleted(orders: PrivateOrder[]): Promise<void> {
    if (orders.some(o => o.id === props.initialOrder.id)) {
        await pop();
    }
}

const owner = useRequestOwner();

function created() {
    props.webshopManager.tickets.eventBus.addListener(owner, 'fetched', tickets => onNewTickets(tickets));
    props.webshopManager.tickets.patchesEventBus.addListener(owner, 'patched', tickets => onNewTicketPatches(tickets));
    props.webshopManager.orders.eventBus.addListener(owner, 'deleted', orders => onOrdersDeleted(orders));
    if (featureEnabled('table-list-view')) {
        props.webshopManager.orders.eventBus.addListener(owner, 'fetched', (orders) => {
            // A selection from a collapsed group has no loaded table row to update.
            const current = order.value;
            const updated = orders.find(item => item.id === current.id);
            if (updated) {
                current.deepSet({ ...updated, tickets: current.tickets });
            }
        });
    }

    // Listen for patches in payments (a new refund is not in order.payments yet, but its
    // reversingPaymentId references the payment of the order that is being refunded)
    GlobalEventBus.addListener(owner, 'paymentPatch', async (payment) => {
        if (canShowOrder.value && payment && payment.id && order.value.payments.find(p => p.id === payment.id as string || p.id === payment.reversingPaymentId as string)) {
            const signal = props.webshopManager.syncSignal;
            try {
                await downloadNewOrders();
                if (!signal.aborted) {
                    downloadNewTickets();
                }
            } catch (error) {
                if (isSyncCancelled(signal, error)) {
                    return;
                }
                if (isSyncAccessDenied(error)) {
                    await props.webshopManager.rememberOrderDenial(signal, error);
                    return;
                }
                throw error;
            }
        }
        return Promise.resolve();
    });
}

onBeforeUnmount(() => {
    canShowOrder.value = false;
    props.webshopManager.tickets.eventBus.removeListener(owner);
    props.webshopManager.tickets.patchesEventBus.removeListener(owner);
    props.webshopManager.orders.eventBus.removeListener(owner);
});

created();

function hideOrder(error: unknown) {
    canShowOrder.value = false;
    Toast.fromError(error).show();
}

// Navigation can reuse the detail with a different order. Do not expose the new
// row or publish the previous row's late tickets before rechecking access.
watch(order, async (current, _, onCleanup) => {
    const manager = props.webshopManager;
    const signal = manager.syncSignal;
    let active = true;
    const unsubscribe = manager.onOrderAccessDenied(() => {
        if (active && !signal.aborted) {
            active = false;
            hideOrder(manager.orderAccessError());
        }
    });
    onCleanup(() => {
        active = false;
        unsubscribe();
    });
    canShowOrder.value = false;
    try {
        await manager.assertCachedOrderAccess(signal);
        if (!active) {
            return;
        }
        manager.loadWebshopIfNeeded().catch(reportCaughtException('browser.dashboard.order_view'));
        canShowOrder.value = true;
        if (!hasTickets.value) {
            return;
        }
        loadingTickets.value = true;
        const loaded = await manager.tickets.getForOrder(current.id, true);
        if (!active) {
            return;
        }
        await manager.assertCachedOrderAccess(signal);
        if (active && canShowOrder.value) {
            current.tickets = loaded;
        }
    } catch (error) {
        if (!active || isSyncCancelled(signal, error)) {
            return;
        }
        if (!canShowOrder.value || isSyncAccessDenied(error)) {
            hideOrder(error);
            return;
        }
        reportBrowserException('browser.dashboard.order_view', error);
    } finally {
        if (active) {
            loadingTickets.value = false;
        }
    }
    if (active && canShowOrder.value && !signal.aborted) {
        downloadNewTickets();
    }
}, { immediate: true });

function getName(paymentMethod: PaymentMethod): string {
    return Formatter.capitalizeFirstLetter(PaymentMethodHelper.getName(paymentMethod, order.value.data.paymentContext));
}

async function updateVisibleTickets(update: () => void) {
    const current = order.value;
    const signal = props.webshopManager.syncSignal;
    try {
        await props.webshopManager.assertCachedOrderAccess(signal);
        if (canShowOrder.value && current === order.value) {
            update();
        }
    } catch (error) {
        if (!isSyncCancelled(signal, error) && current === order.value && canShowOrder.value) {
            hideOrder(error);
        }
    }
}

async function onNewTickets(tickets: TicketPrivate[]) {
    const current = order.value;
    const relevant = tickets.filter(ticket => ticket.orderId === current.id);
    if (!canShowOrder.value || !relevant.length) {
        return;
    }
    const signal = props.webshopManager.syncSignal;
    const updated = await props.webshopManager.tickets.withPendingPatches(relevant);
    if (!signal.aborted && canShowOrder.value && current === order.value) {
        await updateVisibleTickets(() => current.addTickets(updated));
    }
}

async function onNewTicketPatches(patches: AutoEncoderPatchType<TicketPrivate>[]) {
    if (canShowOrder.value) {
        await updateVisibleTickets(() => order.value.addTicketPatches(patches));
    }
}

async function downloadNewOrders() {
    await props.webshopManager.orders.fetchAllUpdated();
}

function downloadNewTickets() {
    if (!canShowOrder.value || !hasTickets.value) {
        return;
    }
    const signal = props.webshopManager.syncSignal;
    props.webshopManager.tickets.fetchAllUpdated().catch((e: Error) => {
        if (isSyncCancelled(signal, e)) {
            return;
        }
        if (isSyncAccessDenied(e)) {
            return props.webshopManager.rememberOrderDenial(signal, e);
        }
        if (tickets.value.length === 0) {
            if (Request.isNetworkError(e)) {
                new Toast($t('%Zos'), 'error red').show();
            } else {
                Toast.fromError(e).show();
                new Toast($t('%Zp3'), 'error red').show();
            }
        }
    });
}

// Also without numbers: canceling the registration of a removed item can fail
const mayHaveUitpasRegistrations = computed(() => order.value.data.cart.items.some(i => i.uitpasNumbers.length > 0)
    || !!webshop.value?.products.some(p => p.prices.some(price => price.uitpasBaseProductPriceId !== null)));
const { registrations: uitpasRegistrations, loadingFailed: uitpasLoadingFailed, reload: reloadUitpasRegistrations } = useOrderUitpasRegistrations(
    props.webshopManager.preview.id,
    computed(() => canShowOrder.value && mayHaveUitpasRegistrations.value ? order.value : null),
);
const uitpasActions = useUitpasRegistrationActions(props.webshopManager.preview.id);
const retryingUitpas = ref(false);

async function retryUitpas() {
    retryingUitpas.value = true;
    try {
        await uitpasActions.retry(uitpasRegistrations.value);
    } finally {
        retryingUitpas.value = false;
    }
}

const notRegisteredUitpas = computed(() => uitpasRegistrations.value.filter(r => r.status === UitpasRegistrationStatus.NotRegistered));

async function registerUitpas() {
    try {
        await uitpasActions.register(() => notRegisteredUitpas.value);
    } catch (e) {
        Toast.fromError(e).show();
    }
}

// Registering can change the price, also when it was started from another view
useGlobalEventListener(uitpasRegistrationsChangedEvent, async () => {
    if (!canShowOrder.value || !mayHaveUitpasRegistrations.value) {
        return;
    }
    const current = order.value;
    const updated = await props.webshopManager.orders.fetchById(current.id);
    if (updated) {
        current.deepSet({ ...updated, tickets: current.tickets });
    }
});

const recordCategories = computed(() => {
    if (!webshop.value) {
        return [];
    }

    return RecordCategory.flattenCategories(
        webshop.value.meta.recordCategories,
        order.value.data,
    );
});

const customerRecordCategory = computed(() => {
    const category = webshop.value?.meta.customerSettings.recordCategory;
    return category?.isEnabled(order.value.data) ? category : null;
});

const recordAnswers = computed(() => order.value.data.recordAnswers);

function createPayment() {
    const payment = PaymentGeneral.create({
        method: PaymentMethod.Unknown,
        status: PaymentStatus.Succeeded,
        paidAt: new Date(),
    });

    // Online payments of this order that can still be (partially) refunded via the payment provider
    const refundablePayments = order.value.payments.filter(p => p.provider === PaymentProvider.Mollie && p.type === PaymentType.Payment && p.isSucceeded && p.price + p.refundedAmount + p.pendingRefundAmount > 0);

    const component = AsyncComponent(() => import('@stamhoofd/components/payments/EditPaymentView.vue'), {
        payment,
        balanceItems: order.value.balanceItems,
        customers: [
            order.value.data.customer.toPaymentCustomer(),
        ],
        isNew: true,
        refundablePayments,
        saveHandler: async () => {
            // Update order
            await downloadNewOrders();
        },
    });
    present({
        components: [component],
        modalDisplayStyle: 'popup',
    }).catch(reportCaughtException('browser.navigation.present'));
}
</script>

<style scoped>
.uitpas-message {
    margin-bottom: 15px;
}
</style>
