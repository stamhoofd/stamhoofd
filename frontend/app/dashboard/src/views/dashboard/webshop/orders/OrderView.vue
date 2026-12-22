<template>
    <div v-if="canShowOrder" class="st-view order-view" data-testid="order-view">
        <STNavigationBar :title="$t(`%x3`) + order.number">
            <template #right>
                <button v-if="hasPrevious || hasNext" v-tooltip="$t('%VO')" type="button" class="button icon arrow-up" :disabled="!hasPrevious" @click="goBack" />
                <button v-if="hasNext || hasPrevious" v-tooltip="$t('%VP')" type="button" class="button icon arrow-down" :disabled="!hasNext" @click="goForward" />
                <button v-long-press="(e: MouseEvent) => showContextMenu(e)" class="button icon more" type="button" @click.prevent="showContextMenu" @contextmenu.prevent="showContextMenu" />
            </template>
        </STNavigationBar>
        <main>
            <h1>
                {{ $t('%x3') }}{{ order.number }}
            </h1>

            <div v-if="hasWarnings" class="hover-box container">
                <ul class="member-records">
                    <li v-for="warning in sortedWarnings" :key="warning.id" :class="{ [warning.type]: true }">
                        <span :class="'icon '+warning.icon" />
                        <span class="text">{{ warning.text }}</span>
                    </li>
                </ul>
                <hr>
            </div>

            <STList v-if="webshop" class="info">
                <STListItem v-if="order.totalToPay || !webshop.isAllFree">
                    <h3 class="style-definition-label">
                        {{ $t('%VQ') }}
                    </h3>
                    <p class="style-definition-text">
                        {{ formatPrice(order.totalToPay) }}
                    </p>
                </STListItem>

                <STListItem v-if="(order.totalToPay || !webshop.isAllFree) && (isMissingPayments || (order.pricePaid > 0 && order.pricePaid !== order.totalToPay))">
                    <h3 class="style-definition-label">
                        {{ $t('%Ml') }}
                    </h3>
                    <p class="style-definition-text">
                        {{ formatPrice(order.pricePaid) }}
                    </p>
                </STListItem>

                <STListItem v-if="order.validAt">
                    <h3 class="style-definition-label">
                        {{ $t('%VR') }}
                    </h3>
                    <p class="style-definition-text">
                        {{ capitalizeFirstLetter(formatDateTime(order.validAt)) }}
                    </p>
                </STListItem>

                <STListItem v-long-press="(e: MouseEvent) => (hasWrite ? markAs(e) : null)" class="right-description right-stack" :selectable="hasWrite" @click="hasWrite ? markAs($event) : null">
                    <h3 :class="'style-definition-label '+statusColor">
                        {{ $t('%1A') }}
                    </h3>
                    <p class="style-definition-text">
                        <span>{{ statusName }}</span>
                        <span v-if="isCanceled" class="icon canceled" />
                    </p>
                    <template v-if="hasWrite" #right>
                        <span class="icon arrow-down-small gray" />
                    </template>
                </STListItem>

                <STListItem v-for="(payment, index) in order.payments" :key="payment.id" v-long-press="(e: MouseEvent) => (hasPaymentsWrite && (payment.method === 'Transfer' || payment.method === 'PointOfSale') && order.payments.length === 1 ? changePaymentStatus(e) : null)" data-testid="order-payment-row" :selectable="hasPaymentsWrite" class="right-description" @click="openPayment(payment)" @contextmenu.prevent="hasPaymentsWrite && (payment.method === 'Transfer' || payment.method === 'PointOfSale') && order.payments.length === 1 ? changePaymentStatus($event) : null">
                    <h3 class="style-definition-label">
                        {{ payment.price >= 0 ? $t('%kP') : $t('%ZdS') }} {{ order.payments.length > 1 ? index + 1 : '' }}
                    </h3>
                    <p class="style-definition-text with-icons">
                        <span>{{ getName(payment.method) }}</span>
                        <span v-if="payment.status === 'Succeeded'" class="icon primary success small" />
                        <span v-else class="icon clock small" />
                    </p>

                    <template v-if="order.payments.length > 1 || hasPaymentsWrite" #right>
                        <span v-if="order.payments.length > 1">{{ formatPrice(payment.price) }}</span>
                        <span v-if="hasPaymentsWrite" class="icon arrow-right-small gray" />
                    </template>
                </STListItem>

                <STListItem v-if="hasTickets" class="right-description right-stack" :selectable="tickets.length > 0" data-testid="tickets-button" @click="tickets.length > 0 ? openTickets() : null">
                    <h3 v-if="tickets.length > 1 || (!hasSingleTickets && tickets.length === 0)" class="style-definition-label">
                        {{ $t('%1t') }}
                    </h3>
                    <h3 v-else class="style-definition-label">
                        {{ $t('%2K') }}
                    </h3>

                    <p class="style-definition-text">
                        <template v-if="loadingTickets">
                            -
                        </template>
                        <span v-else-if="hasSingleTickets && tickets.length === 0" class="gray">
                            {{ $t('%VS') }}
                        </span>
                        <span v-else-if="tickets.length === 0" class="gray">
                            {{ $t('%QS') }}
                        </span>
                        <span v-else-if="hasSingleTickets && tickets.length === 1 && scannedCount === 1">
                            {{ $t('%V1') }}
                        </span>
                        <span v-else-if="hasSingleTickets && tickets.length === 1 && scannedCount === 0">
                            {{ $t('%1MZ') }}
                        </span>
                        <span v-else>
                            {{ scannedCount }} / {{ tickets.length }} {{ $t('%VT') }}
                        </span>
                    </p>

                    <template v-if="tickets.length > 0" #right>
                        <span class="icon arrow-right-small" />
                    </template>
                </STListItem>
            </STList>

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

            <template v-if="order.data.checkoutMethod">
                <hr>
                <h2 v-if="order.data.checkoutMethod.type === 'Takeout'">
                    {{ $t('%xG') }}
                </h2>
                <h2 v-else-if="order.data.checkoutMethod.type === 'Delivery'">
                    {{ $t('%VX') }}
                </h2>
                <h2 v-else-if="order.data.checkoutMethod.type === 'OnSite'">
                    {{ $t('%VY') }}
                </h2>
                <h2 v-else>
                    {{ $t('%VZ') }}
                </h2>

                <STList class="info">
                    <STListItem v-if="order.data.checkoutMethod.name" class="right-description">
                        <h3 class="style-definition-label">
                            <template v-if="order.data.checkoutMethod.type === 'Takeout'">
                                {{ $t('%Uq') }}
                            </template>
                            <template v-else-if="order.data.checkoutMethod.type === 'OnSite'">
                                {{ $t('%8a') }}
                            </template>
                            <template v-else>
                                {{ $t('%Va') }}
                            </template>
                        </h3>

                        <p class="style-definition-text">
                            {{ order.data.checkoutMethod.name }}
                        </p>
                    </STListItem>
                    <STListItem v-if="(order.data.checkoutMethod as WebshopTakeoutMethod).address" class="right-description">
                        <h3 class="style-definition-label">
                            {{ $t('%Cn') }}
                        </h3>

                        <p class="style-definition-text">
                            {{ (order.data.checkoutMethod as WebshopTakeoutMethod).address }}
                        </p>
                    </STListItem>
                    <STListItem v-if="order.data.address" class="right-description">
                        <h3 class="style-definition-label">
                            {{ $t('%Us') }}
                        </h3>

                        <p class="style-definition-text">
                            {{ order.data.address }}
                        </p>
                    </STListItem>
                    <STListItem v-if="order.data.timeSlot" class="right-description">
                        <h3 class="style-definition-label">
                            <template v-if="order.data.checkoutMethod.type === 'Takeout'">
                                {{ $t('%Vb') }}
                            </template>
                            <template v-else-if="order.data.checkoutMethod.type === 'OnSite'">
                                {{ $t('%Vc') }}
                            </template>
                            <template v-else>
                                {{ $t('%Vd') }}
                            </template>
                        </h3>

                        <p class="style-definition-text">
                            {{ capitalizeFirstLetter(order.data.timeSlot.toString()) }}<br>
                        </p>
                    </STListItem>
                    <STListItem v-if="order.data.deliveryPrice > 0" class="right-description">
                        <h3 class="style-definition-label">
                            {{ $t('%Sn') }}
                        </h3>

                        <p class="style-definition-text">
                            {{ formatPrice(order.data.deliveryPrice) }}
                        </p>
                    </STListItem>
                </STList>
            </template>

            <hr>
            <h2>{{ $t('%zM') }}</h2>

            <STList class="info">
                <STListItem>
                    <h3 class="style-definition-label">
                        {{ $t('%1Os') }}
                    </h3>
                    <p class="style-definition-text with-icons">
                        <span>{{ order.data.customer.name }}</span>
                        <span v-if="order.data.customer.gender === Gender.Male" v-tooltip="$t('%XK')" class="icon male blue" />
                        <span v-if="order.data.customer.gender === Gender.Female" v-tooltip="$t('%XM')" class="icon female pink" />
                    </p>
                </STListItem>

                <STListItem>
                    <h3 class="style-definition-label">
                        {{ $t('%1FK') }}
                    </h3>
                    <p class="style-definition-text">
                        <EmailAddress :email="order.data.customer.email" />
                    </p>
                </STListItem>

                <STListItem v-if="order.data.customer.phone">
                    <h3 class="style-definition-label">
                        {{ $t("%2k") }}
                    </h3>
                    <p class="style-definition-text">
                        {{ order.data.customer.phone }}
                    </p>
                </STListItem>

                <STListItem v-if="order.data.customer.birthDay">
                    <h3 class="style-definition-label">
                        {{ $t('%17w') }}
                    </h3>
                    <p class="style-definition-text">
                        {{ formatDate(order.data.customer.birthDay) }}
                    </p>
                </STListItem>

                <STListItem v-if="order.data.customer.address && !order.data.address">
                    <h3 class="style-definition-label">
                        {{ $t('%Cn') }}
                    </h3>
                    <p class="style-definition-text">
                        {{ order.data.customer.address }}
                    </p>
                </STListItem>

                <STListItem v-if="webshop && order.consumerLanguage !== (webshop.meta.defaultLanguage ?? $organization?.language)">
                    <h3 class="style-definition-label">
                        {{ $t('%14T') }}
                    </h3>
                    <p class="style-definition-text">
                        {{ LanguageHelper.getName(order.consumerLanguage) }}
                    </p>
                </STListItem>

                <STListItem v-for="a in order.data.fieldAnswers" :key="a.field.id">
                    <h3 class="style-definition-label">
                        {{ a.field.name }}
                    </h3>

                    <p class="style-definition-text">
                        {{ a.answer || "/" }}
                    </p>
                </STListItem>

                <STListItem v-if="order.data.comments" :selectable="true" @click="editComments()">
                    <h3 class="style-definition-label">
                        {{ $t('%Ve') }}
                    </h3>

                    <p class="style-definition-text pre-wrap" v-text="order.data.comments" />
                    <template v-if="hasWrite" #right>
                        <span class="icon edit" />
                    </template>
                </STListItem>
            </STList>

            <!-- Questions about the customer belong to the customer details: no separate title -->
            <RecordCategoryAnswersBox v-if="customerRecordCategory" :category="customerRecordCategory" :value="order.data" />

            <div v-if="!order.data.comments && hasWrite" class="container">
                <button class="button text" type="button" @click="editComments()">
                    <span class="icon edit" />
                    <span>{{ $t('%Ve') }}</span>
                </button>
            </div>

            <ViewRecordCategoryAnswersBox v-for="category in recordCategories" :key="'category-'+category.id" :category="category" :value="order.data" />

            <div v-if="order.data.checkoutMethod && order.data.checkoutMethod.description" class="container">
                <hr>
                <h2 v-if="order.data.checkoutMethod.type === 'Takeout'">
                    {{ $t('%Vf') }}
                </h2>
                <h2 v-else>
                    {{ $t('%Vg') }}
                </h2>

                <p class="pre-wrap" v-text="order.data.checkoutMethod.description" />
            </div>

            <hr>
            <p v-for="code of order.data.discountCodes" :key="code.id" class="discount-box icon label">
                <span>{{ $t('%1MX') }} <span class="style-discount-code">{{ code.code }}</span></span>
            </p>

            <STList v-if="webshop">
                <CartItemRow v-for="cartItem of order.data.cart.items" :key="cartItem.id" :cart-item="cartItem" :cart="order.data.cart" :webshop="webshop" :editable="false" :admin="true" />
            </STList>

            <hr>
            <PriceBreakdownBox :price-breakdown="order.data.priceBreakown" />
        </main>
    </div>
    <STNavigationBar v-else />
</template>

<script lang="ts" setup>
import { reportBrowserException, reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/common-networking';
import { isSyncAccessDenied, isSyncCancelled } from '../repositories/syncProgress';
import { usePop, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import EmailAddress from '@stamhoofd/components/email/EmailAddress.vue';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus.ts';
import { useRequestOwner } from '@stamhoofd/components/hooks/networking/useRequestOwner';
import { useAuth } from '@stamhoofd/components/hooks/useAuth.ts';
import { useBackForward } from '@stamhoofd/components/hooks/useBackForward.ts';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform.ts';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';

import RecordCategoryAnswersBox from '@stamhoofd/components/records/components/RecordCategoryAnswersBox.vue';
import ViewRecordCategoryAnswersBox from '@stamhoofd/components/records/components/ViewRecordCategoryAnswersBox.vue';
import type { TableActionSelection } from '@stamhoofd/components/tables/classes/TableAction.ts';

import CartItemRow from '@stamhoofd/components/views/CartItemRow.vue';
import PriceBreakdownBox from '@stamhoofd/components/views/PriceBreakdownBox.vue';
import type { BalanceItemWithPrivatePayments, PrivateOrder, PrivateOrderWithTickets, PrivatePayment, TicketPrivate, WebshopTakeoutMethod } from '@stamhoofd/structures';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { Gender, LanguageHelper, LimitedFilteredRequest, OrderStatus, OrderStatusHelper, PaymentGeneral, PaymentMethod, PaymentMethodHelper, PaymentProvider, PaymentStatus, PaymentType, ProductType, RecordCategory, RecordWarning, WebshopTicketType } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import { useOrganizationManager } from '@stamhoofd/frontend-application/OrganizationManager';
import type { ComputedRef } from 'vue';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import type { WebshopManager } from '../WebshopManager';
import type { OpenTicketHandler } from '../tickets/TicketNavigation';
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
const organizationManager = useOrganizationManager();
const platform = usePlatform();

const { hasNext, hasPrevious, goBack, goForward } = useBackForward('initialOrder', props);

const webshop = computed(() => props.webshopManager.webshop);
const auth = useAuth();

const canShowOrder = ref(false);

const isMissingPayments = computed(() => order.value.payments.reduce((a, b) => a + b.price, 0) !== order.value.totalToPay);
const didChangePrice = computed(() => order.value.balanceItems.flatMap(b => b.payments).length > 1 || isMissingPayments.value);

const order = computed(() => props.initialOrder) as ComputedRef<PrivateOrderWithTickets>;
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

const hasSingleTickets = computed(() => {
    if (!webshop.value) {
        return false;
    }

    return webshop.value.meta.ticketType === WebshopTicketType.SingleTicket;
});

const hasTickets = computed(() => {
    if (!webshop.value) {
        return false;
    }

    return webshop.value.meta.ticketType === WebshopTicketType.SingleTicket || !!order.value.data.cart.items.find(i => i.product.type === ProductType.Voucher || i.product.type === ProductType.Ticket);
});

const scannedCount = computed(() => {
    return tickets.value.reduce((c, ticket) => c + (ticket.scannedAt ? 1 : 0), 0);
});

const actionBuilder = new OrderActionBuilder({
    present: usePresent(),
    organizationManager: organizationManager.value,
    webshopManager: props.webshopManager,
    platform: platform.value,
});

const statusName = computed(() => {
    return order.value ? OrderStatusHelper.getName(order.value.status) : '';
});

const statusColor = computed(() => {
    return order.value ? OrderStatusHelper.getColor(order.value.status) : '';
});

const isCanceled = computed(() => {
    return order.value.status === OrderStatus.Canceled;
});

function showContextMenu(event: MouseEvent) {
    const el = event.currentTarget as HTMLElement;
    const bounds = el.getBoundingClientRect();

    const displayedComponent = AsyncComponent(() => import('@stamhoofd/components/tables/TableActionsContextMenu.vue'), {
        x: bounds.left,
        y: bounds.bottom,
        xPlacement: 'right',
        yPlacement: 'bottom',
        actions: actionBuilder.getActions(),
        selection: {
            filter: new LimitedFilteredRequest({
                filter: {
                    id: props.initialOrder.id,
                },
                limit: 2,
            }),
            fetcher: {}, // todo
            markedRows: new Map([[order.value.id, order.value]]),
            markedRowsAreSelected: true,
        } as TableActionSelection<PrivateOrderWithTickets>,
    });
    present(displayedComponent.setDisplayStyle('overlay')).catch(reportCaughtException('browser.navigation.present'));
}

function markAs(event: MouseEvent) {
    const el: HTMLElement = (event.currentTarget as HTMLElement).querySelector('.right') ?? event.currentTarget as HTMLElement;
    const displayedComponent = AsyncComponent(() => import('@stamhoofd/components/tables/TableActionsContextMenu.vue'), {
        x: el.getBoundingClientRect().left + el.offsetWidth,
        y: el.getBoundingClientRect().top + el.offsetHeight,
        xPlacement: 'left',
        yPlacement: 'bottom',
        actions: actionBuilder.getStatusActions(),
        selection: {
            filter: {}, // todo
            fetcher: {}, // todo
            markedRows: new Map([[order.value.id, order.value]]),
            markedRowsAreSelected: true,
        } as TableActionSelection<PrivateOrderWithTickets>,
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
        selection: {
            filter: {}, // todo
            fetcher: {}, // todo
            markedRows: new Map([[order.value.id, order.value]]),
            markedRowsAreSelected: true,
        } as TableActionSelection<PrivateOrderWithTickets>,
    });
    present(displayedComponent.setDisplayStyle('overlay')).catch(reportCaughtException('browser.navigation.present'));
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
