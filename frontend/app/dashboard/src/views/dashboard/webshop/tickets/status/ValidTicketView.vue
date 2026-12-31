<template>
    <div v-if="canShowTicket" ref="root" class="st-view valid-ticket-view" data-testid="valid-ticket-view">
        <STNavigationBar :title="$t(`%WB`)" :disable-dismiss="canPop" />

        <main v-if="!publicTicket.isSingle">
            <h1>
                <span class="icon green success" />
                <span>{{ $t('%x3') }}{{ order.number }}</span>
            </h1>

            <p v-if="order.pricePaid < order.totalToPay" class="warning-box">
                {{ $t('%W0') }}
            </p>
            <p v-if="order.pricePaid > order.totalToPay" class="warning-box">
                {{ $t('%W1') }}
            </p>

            <p v-if="order.status === 'Completed'" class="warning-box">
                {{ $t('%W2') }}
            </p>
            <p v-if="order.status === 'Canceled'" class="error-box">
                {{ $t('%W3') }}
            </p>

            <button v-if="order.pricePaid !== order.totalToPay && hasPaymentsWrite && isMissingPayments" class="button text" type="button" @click="createPayment">
                <span class="icon add" />
                <span>{{ $t('%VW') }}</span>
            </button>

            <div v-if="hasWarnings" class="hover-box container">
                <hr>
                <ul class="member-records">
                    <li v-for="warning in sortedWarnings" :key="warning.id" :class="{ [warning.type]: true }">
                        <span :class="'icon '+warning.icon" />
                        <span class="text">{{ warning.text }}</span>
                    </li>
                </ul>
                <hr>
            </div>

            <STList v-if="webshop">
                <CartItemRow v-for="cartItem of order.data.cart.items" :key="cartItem.id" :cart-item="cartItem" :cart="order.data.cart" :webshop="webshop" :editable="false" :admin="true" />
            </STList>

            <STSeparator />
            <STTitle :level="2">
                {{ $t('%YI') }}
            </STTitle>

            <STDefinitionList>
                <STDefinitionListItem v-long-press="(e: MouseEvent) => (hasWrite ? markAs(e) : null)" :label="$t('%1A')" :value="statusName" :selectable="hasWrite" arrow="down" data-testid="order-status-row" @click="markAs" />
                <STDefinitionListItem v-if="order.totalToPay || !webshop?.isAllFree" :label="$t('%VQ')" :value="formatPrice(order.totalToPay)" />
                <STDefinitionListItem v-if="(order.totalToPay || !webshop?.isAllFree) && (order.pricePaid > 0 && order.pricePaid !== order.totalToPay)" :label="$t('%1OD')" :value="formatPrice(order.pricePaid)" />
                <STDefinitionListItem v-if="order.data.administrationFee > 0" :label="$t('%xK')" :value="formatPrice(order.data.administrationFee)" />
                <STDefinitionListItem v-if="order.validAt" :label="$t('%VR')" :value="formatDateTime(order.validAt)" />
            </STDefinitionList>

            <template v-if="order.payments.length">
                <STSeparator />
                <STTitle :level="2">
                    {{ $t('%1JH') }}
                </STTitle>

                <STList>
                    <STListItem v-for="(payment, index) in order.payments" :key="payment.id" v-long-press="(e: MouseEvent) => (hasPaymentsWrite && (payment.method === 'Transfer' || payment.method === 'PointOfSale') && order.payments.length === 1 ? changePaymentStatus(e) : null)" data-testid="order-payment-row" :selectable="hasPaymentsWrite" right-layout="stack" @click="openPayment(payment)" @contextmenu.prevent="hasPaymentsWrite && (payment.method === 'Transfer' || payment.method === 'PointOfSale') && order.payments.length === 1 ? changePaymentStatus($event) : null">
                        <STListItemTitle :title="getOrderPaymentTitle(payment, index, order.payments)">
                            <template #suffix>
                                <STIcon v-if="payment.status === 'Succeeded'" name="success" size="small" variant="success" :label="$t('%1OD')" />
                                <STIcon v-else name="hourglass" size="small" :label="$t('%1OL')" />
                            </template>
                        </STListItemTitle>
                        <STSecondaryText :label="getName(payment.method)" />

                        <template v-if="order.payments.length > 1 || hasPaymentsWrite" #right>
                            <STPrice v-if="order.payments.length > 1" :label="formatPrice(payment.price)" />
                            <STListItemArrow v-if="hasPaymentsWrite" />
                        </template>
                    </STListItem>
                </STList>
            </template>

            <template v-if="order.data.checkoutMethod">
                <STSeparator />
                <STTitle :level="2">
                    <template v-if="order.data.checkoutMethod.type === 'Takeout'">
                        {{ $t('%xG') }}
                    </template>
                    <template v-else-if="order.data.checkoutMethod.type === 'Delivery'">
                        {{ $t('%VX') }}
                    </template>
                    <template v-else-if="order.data.checkoutMethod.type === 'OnSite'">
                        {{ $t('%VY') }}
                    </template>
                    <template v-else>
                        {{ $t('%VZ') }}
                    </template>
                </STTitle>

                <STDefinitionList>
                    <CheckoutMethodDefinitionListItems :data="order.data" />
                </STDefinitionList>
            </template>

            <STSeparator />
            <STTitle :level="2">
                {{ $t('%1J1') }}
            </STTitle>

            <STDefinitionList>
                <STDefinitionListItem :label="$t('%1Os')" :value="order.data.customer.name" />
                <STDefinitionListItem v-if="order.data.customer.email" :label="$t('%1FK')">
                    <EmailAddresses :emails="[order.data.customer.email]" />
                </STDefinitionListItem>
                <STDefinitionListItem :label="$t('%2k')" :value="order.data.customer.phone" copyable />
                <STDefinitionListItem v-for="a in order.data.fieldAnswers" :key="a.field.id" layout="stacked" :label="a.field.name" :value="a.answer" :placeholder="$t('%1CJ')" />
                <STDefinitionListItem layout="stacked" :label="$t('%Ve')" :value="order.data.comments" />
            </STDefinitionList>

            <!-- Questions about the customer belong to the customer details: no separate title -->
            <RecordCategoryAnswersBox v-if="customerRecordCategory" :category="customerRecordCategory" :value="order.data" />

            <ViewRecordCategoryAnswersBox v-for="category in recordCategories" :key="'category-'+category.id" :category="category" :value="order.data" />
        </main>

        <main v-else-if="item">
            <h1>
                <span class="icon green success" />
                <span>{{ item.product.name }}</span>
            </h1>
            <p class="ticket-secret">
                {{ ticket.secret }}
            </p>

            <p v-if="order.status === 'Canceled'" class="error-box">
                {{ $t('%W3') }}
            </p>

            <p v-if="order.pricePaid < order.totalToPay" class="warning-box">
                {{ $t('%W0') }}
            </p>

            <p v-if="changedSeatString" class="warning-box">
                {{ changedSeatString }}
            </p>

            <div v-if="hasWarnings" class="hover-box container">
                <hr>
                <ul class="member-records">
                    <li v-for="warning in sortedWarnings" :key="warning.id" :class="{ [warning.type]: true }">
                        <span :class="'icon '+warning.icon" />
                        <span class="text">{{ warning.text }}</span>
                    </li>
                </ul>
                <hr>
            </div>

            <STDefinitionList :aria-label="$t('%YI')">
                <STDefinitionListItem v-if="item.customer" :label="$t('%1Os')" :value="item.customer.name" />
                <STDefinitionListItem v-for="answer of item.getTicketAnswers(webshop)" :key="answer.id" :label="answer.name" :value="answer.value" data-testid="ticket-answer" />
                <STDefinitionListItem v-if="item.product.dateRange" :label="$t('%ag')" :value="formatDateRange(item.product.dateRange)" />
                <STDefinitionListColumns :items="indexDescription.map(part => ({ label: part.title, value: part.value }))">
                    <template v-if="hasSeatOnPlan" #footer>
                        <STButton variant="text" data-testid="show-seats-button" @click="showSeats">
                            {{ $t('%k6') }}
                            <template #suffix>
                                <STIcon name="arrow-right-small" />
                            </template>
                        </STButton>
                    </template>
                </STDefinitionListColumns>
                <STDefinitionListItem v-if="item.product.prices.length > 1" :label="$t('%62')" :value="item.productPrice.name" />
                <STDefinitionListItem :label="$t('%W6')" :value="order.number?.toString()" :placeholder="$t('%1CJ')" selectable @click="openOrder" />
                <STDefinitionListItem v-for="option of item.options" :key="option.optionMenu.id" :label="option.optionMenu.name" :value="option.option.name" />
                <STDefinitionListItem v-for="answer of item.fieldAnswers" :key="answer.field.id" layout="stacked" :label="answer.field.name" :value="answer.answer" :placeholder="$t('%1CJ')" />
            </STDefinitionList>
        </main>

        <main v-else>
            <h1>
                {{ $t('%W7') }}
            </h1>
            <p>{{ $t('%W8') }}</p>
        </main>

        <STToolbar v-if="webshopManager.tickets.canScan">
            <template #right>
                <button v-if="ticket.scannedAt" class="button secundary" type="button" data-testid="cancel-scan-button" :disabled="savingScan" @click="saveScan(false)">
                    {{ $t('%W9') }}
                </button>
                <button class="button primary" type="button" data-testid="scan-button" :disabled="savingScan" @click="saveScan(true)">
                    <span class="icon qr-code" />
                    <span>{{ $t('%WA') }}</span>
                </button>
            </template>
        </STToolbar>
    </div>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { ComponentWithProperties, useCanPop, useNavigationController, usePop, usePresent, useShow } from '@stamhoofd/browser-navigation';
import { ColorHelper } from '@stamhoofd/components/ColorHelper.ts';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus.ts';
import { useAuth } from '@stamhoofd/components/hooks/useAuth.ts';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform.ts';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';
import STToolbar from '@stamhoofd/components/navigation/STToolbar.vue';

import RecordCategoryAnswersBox from '@stamhoofd/components/records/components/RecordCategoryAnswersBox.vue';
import ViewRecordCategoryAnswersBox from '@stamhoofd/components/records/components/ViewRecordCategoryAnswersBox.vue';

import CartItemRow from '@stamhoofd/components/views/CartItemRow.vue';
import EmailAddresses from '@stamhoofd/components/email/EmailAddresses.vue';
import { getOrderPaymentTitle } from '@stamhoofd/components/payments/getOrderPaymentTitle.ts';
import CheckoutMethodDefinitionListItems from '@stamhoofd/components/views/CheckoutMethodDefinitionListItems.vue';
import ShowSeatsView from '@stamhoofd/components/views/ShowSeatsView.vue';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STListItemArrow from '@stamhoofd/ui/layout/STListItemArrow.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListColumns from '@stamhoofd/ui/typography/STDefinitionListColumns.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import STPrice from '@stamhoofd/ui/typography/STPrice.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import type { Payment, PrivateOrder, ProductDateRange, TicketPublicPrivate } from '@stamhoofd/structures';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { OrderStatusHelper, PaymentGeneral, PaymentMethod, PaymentMethodHelper, PaymentProvider, PaymentStatus, PaymentType, PrivateOrderWithTickets, RecordCategory, RecordWarning, TicketPrivate } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import { useOrganizationManager } from '@stamhoofd/frontend-application/OrganizationManager';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { OrderActionBuilder } from '../../orders/OrderActionBuilder';

import type { WebshopManager } from '../../WebshopManager';
import type { OpenTicketHandler } from '../TicketNavigation';
import { SimpleError } from '@stamhoofd/common-errors';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { isSyncCancelled } from '../../repositories/syncProgress';
import { useOrderAccess } from '../../orders/useOrderAccess';

const props = defineProps<{
    webshopManager: WebshopManager;
    openTicketHandler: OpenTicketHandler;
    ticket: TicketPrivate | TicketPublicPrivate;
    order: PrivateOrder;
}>();

const { visible: canShowTicket } = useOrderAccess(props.webshopManager, props.webshopManager.syncSignal, close);
const root = ref<HTMLElement | null>(null);

watch(root, (el) => {
    if (el) {
        ColorHelper.setColor('#0CBB69', el);
    }
});

const present = usePresent();
const show = useShow();
const pop = usePop();
const navigationController = useNavigationController();
const canPop = useCanPop();
const context = useContext();
const organizationManager = useOrganizationManager();
const platform = usePlatform();

const webshop = computed(() => props.webshopManager.webshop);
props.webshopManager.loadWebshopIfNeeded(false, true).catch(reportCaughtException('browser.dashboard.valid_ticket_view'));

const recordAnswers = computed(() => props.order.data.recordAnswers);
const isMissingPayments = computed(() => props.order.payments.reduce((a, b) => a + b.price, 0) !== props.order.totalToPay);
const hasWarnings = computed(() => warnings.value.length > 0);
const publicTicket = computed(() => props.ticket.getPublic(props.order));
const indexDescription = computed(() => publicTicket.value.getIndexDescription(props.webshopManager.preview));
const changedSeatString = computed(() => webshop.value ? publicTicket.value.getChangedSeatString(webshop.value, false) : '');
/** False when the seat was removed from the seating plan after the order */
const hasSeatOnPlan = computed(() => {
    const { seat } = publicTicket.value;
    const id = publicTicket.value.getSeatingPlanId();
    return !!seat && !!webshop.value?.meta.seatingPlans.find(p => p.id === id)?.getSeat(seat);
});
const warnings = computed(() => {
    const warnings: RecordWarning[] = [];

    for (const answer of recordAnswers.value.values()) {
        warnings.push(...answer.getWarnings());
    }

    return warnings;
});

const sortedWarnings = computed(() => warnings.value.slice().sort(RecordWarning.sort));
const item = computed(() => publicTicket.value.isSingle ? publicTicket.value.items[0] : null);

function formatDateRange(dateRange: ProductDateRange) {
    return Formatter.capitalizeFirstLetter(dateRange.toString());
}

function getName(paymentMethod: PaymentMethod): string {
    return Formatter.capitalizeFirstLetter(PaymentMethodHelper.getName(paymentMethod));
}

const actionBuilder = computed(() => new OrderActionBuilder({
    present,
    organizationManager: organizationManager.value,
    webshopManager: props.webshopManager,
    platform: platform.value,
}));

const statusName = computed(() => OrderStatusHelper.getName(props.order.status));
const auth = useAuth();

const hasWrite = computed(() => {
    return auth.canAccessWebshop(webshop.value ?? props.webshopManager.preview, PermissionLevel.Write);
});

const hasPaymentsWrite = computed(() => {
    if (auth.hasAccessRight(AccessRight.OrganizationManagePayments)) {
        return true;
    }

    if (auth.hasAccessRight(AccessRight.OrganizationFinanceDirector)) {
        return true;
    }

    return auth.canAccessWebshop(webshop.value ?? props.webshopManager.preview, PermissionLevel.Write);
});

function openPayment(payment: Payment) {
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

function markAs(event: MouseEvent) {
    const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const displayedComponent = AsyncComponent(() => import('@stamhoofd/components/tables/TableActionsContextMenu.vue'), {
        x: bounds.left,
        y: bounds.bottom,
        xPlacement: 'right',
        yPlacement: 'bottom',
        actions: actionBuilder.value.getStatusActions(),
        selection: actionBuilder.value.getOrderSelection(props.order),
    });
    present(displayedComponent.setDisplayStyle('overlay')).catch(reportCaughtException('browser.navigation.present'));
}

function changePaymentStatus(event: Event) {
    const el: HTMLElement = (event.currentTarget as HTMLElement).querySelector('.right') ?? event.currentTarget as HTMLElement;
    const displayedComponent = AsyncComponent(() => import('@stamhoofd/components/tables/TableActionsContextMenu.vue'), {
        x: el.getBoundingClientRect().left + el.offsetWidth,
        y: el.getBoundingClientRect().top + el.offsetHeight,
        xPlacement: 'left',
        yPlacement: 'bottom',
        actions: actionBuilder.value.getPaymentActions(),
        selection: actionBuilder.value.getOrderSelection(props.order),
    });
    present(displayedComponent.setDisplayStyle('overlay')).catch(reportCaughtException('browser.navigation.present'));
}

const signal = props.webshopManager.syncSignal;
const savingScan = ref(false);
async function saveScan(scanned: boolean) {
    if (signal.aborted || savingScan.value || !canShowTicket.value) {
        return;
    }
    savingScan.value = true;
    const { ticket, webshopManager } = props;
    try {
        if (!!ticket.scannedAt !== scanned) {
            await webshopManager.tickets.putPatch(TicketPrivate.patch({
                id: ticket.id,
                secret: ticket.secret,
                scannedAt: scanned ? new Date() : null,
                scannedBy: scanned ? context.value.user?.firstName ?? null : null,
            }), ticket.scannedAt);
        }
    } catch (error) {
        if (isSyncCancelled(signal, error)) {
            return;
        }
        Toast.fromError(error).show();
        if (!(error instanceof SimpleError && error.code === 'ticket_scan_changed')) {
            savingScan.value = false;
            return;
        }
    }
    if (!signal.aborted && canShowTicket.value) {
        close();
    }
}

const recordCategories = computed(() => {
    if (webshop.value === null) {
        return [];
    }

    return RecordCategory.flattenCategories(
        webshop.value.meta.recordCategories,
        props.order.data,
    );
});

const customerRecordCategory = computed(() => {
    const category = webshop.value?.meta.customerSettings.recordCategory;
    return category?.isEnabled(props.order.data) ? category : null;
});

let seatsView: ComponentWithProperties | null = null;

/** Also closes the seating plan when it is open on top of the ticket. Not with dismiss, because that also closes the scanner. */
function close() {
    const isSeatsViewOpen = seatsView !== null && navigationController.value?.components.at(-1) === seatsView;
    pop({ force: true, count: isSeatsViewOpen ? 2 : 1 })?.catch(reportCaughtException('browser.navigation.pop'));
}

function showSeats() {
    // eslint-disable-next-line stamhoofd/async-component-with-properties -- Tickets are also scanned without a connection, so it can't be loaded on demand
    seatsView = new ComponentWithProperties(ShowSeatsView, {
        webshop: webshop.value,
        ticket: publicTicket.value,
        order: props.order,
        admin: true,
        // Only a back button, so closing the plan returns to the ticket
        allowDismiss: false,
    });
    show({ components: [seatsView] }).catch(reportCaughtException('browser.navigation.show'));
}

function openOrder() {
    present({
        components: [
            AsyncComponent(() => import('../../orders/OrderView.vue'), {
                initialOrder: PrivateOrderWithTickets.create(props.order),
                webshopManager: props.webshopManager,
                openTicketHandler: props.openTicketHandler,
            }),
        ],
        modalDisplayStyle: 'popup',
    }).catch(reportCaughtException('browser.navigation.present'));
}

const owner = {};

function created() {
    // Listen for patches in payments (a new refund is not in order.payments yet, but its
    // reversingPaymentId references the payment of the order that is being refunded)
    GlobalEventBus.addListener(owner, 'paymentPatch', async (payment) => {
        if (canShowTicket.value && payment && payment.id && props.order.payments.find(p => p.id === payment.id as string || p.id === payment.reversingPaymentId as string)) {
            await props.webshopManager.orders.fetchAllUpdated();
        }
        return Promise.resolve();
    });

    props.webshopManager.orders.eventBus.addListener(owner, 'fetched', (orders: PrivateOrder[]) => {
        for (const order of orders) {
            if (order.id === props.order.id) {
                props.order.deepSet(order);
            }
        }
        return Promise.resolve();
    });
}

created();

onBeforeUnmount(() => {
    props.webshopManager.orders.eventBus.removeListener(owner);
    GlobalEventBus.removeListener(owner);
});

function createPayment() {
    const payment = PaymentGeneral.create({
        method: PaymentMethod.PointOfSale,
        status: PaymentStatus.Succeeded,
        paidAt: new Date(),
    });

    // Online payments of this order that can still be (partially) refunded via the payment provider
    const refundablePayments = props.order.payments.filter(p => p.provider === PaymentProvider.Mollie && p.type === PaymentType.Payment && p.isSucceeded && p.price + p.refundedAmount + p.pendingRefundAmount > 0);

    const component = AsyncComponent(() => import('@stamhoofd/components/payments/EditPaymentView.vue'), {
        payment,
        balanceItems: props.order.balanceItems,
        isNew: true,
        customers: [
            props.order.data.customer.toPaymentCustomer(),
        ],
        refundablePayments,
        saveHandler: async () => {
            // Update order
            await props.webshopManager.orders.fetchAllUpdated();
        },
    });

    present({
        components: [component],
        modalDisplayStyle: 'popup',
    }).catch(reportCaughtException('browser.navigation.present'));
}
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;

.valid-ticket-view {
    // background: $color-success-background;
    // --color-current-background: #{$color-success-background};
    //--color-current-background-shade: #{$color-success-background-shade};

    // color: $color-success-dark;

    > main {
        > h1 {
            // The title is a flex container because of the icon
            justify-content: center;
            text-align: center;
            padding-bottom: 0 !important;
        }
    }

    .ticket-secret {
        text-align: center;
        color: $color-gray-text;
        font-size: 10px;
        font-weight: bold;
        padding-bottom: 20px;
        padding-top: 5px;
    }
}
</style>
