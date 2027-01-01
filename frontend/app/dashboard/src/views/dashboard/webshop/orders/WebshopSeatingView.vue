<template>
    <LoadingViewTransition>
        <div v-if="!loading && webshop" class="st-view full-width webshop-seating-view" :class="{ 'has-masterplan': !!masterplan }">
            <STNavigationBar :title="$t('%aXs')">
                <template v-if="hasFullPermissions && seatingPlan" #right>
                    <button class="icon edit button" type="button" :aria-label="$t('%a2B')" data-testid="edit-seating-plan-button" @click="editSeatingPlan" />
                </template>
            </STNavigationBar>

            <main>
                <h1 class="larger">
                    {{ $t('%aXs') }}
                </h1>

                <STMessageBox v-if="!seatingPlan">
                    {{ hasFullPermissions ? $t('%aWi') : $t('%aYL') }}
                </STMessageBox>

                <button v-if="selectedProduct && availableProducts.length > 1" class="button text inline" type="button" @click="chooseProduct">
                    <span>{{ selectedProduct.name }}</span>
                    <span class="icon arrow-down-small" />
                </button>

                <p v-if="webshop !== null && selectedProduct && duplicateSeats.length" class="error-box">
                    {{ $t('%Vi') }}: {{ duplicateSeats.map(s => s.getNameString(webshop!, selectedProduct!)).join(', ') }}
                </p>

                <SeatingPlanChooser v-if="seatingPlan && masterplan" :key="planKey" :seating-plan="seatingPlan" :reserved-seats="reservedSeats" :seats="highlightedSeats" :highlight-seats="scannedSeats" :on-click-seat="onClickSeat" :on-hover-seat="onHoverSeat" admin />

                <template v-else>
                    <div v-for="section of sections" :key="section.id" class="container">
                        <hr>
                        <h2>{{ section.name }}</h2>

                        <div>
                            <SeatSelectionBox v-if="seatingPlan && section" :seating-plan="seatingPlan" :seating-plan-section="section" :reserved-seats="reservedSeats" :seats="highlightedSeats" :highlight-seats="scannedSeats" :on-click-seat="onClickSeat" :on-hover-seat="onHoverSeat" :admin="true" />
                        </div>
                    </div>
                </template>
            </main>
        </div>
    </LoadingViewTransition>
</template>

<script lang="ts" setup>
import { reportBrowserException, reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { ComponentWithProperties, NavigationController, usePresent, useShow } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { ContextMenu, ContextMenuItem } from '@stamhoofd/components/overlays/ContextMenu.ts';
import LoadingViewTransition from '@stamhoofd/components/containers/LoadingViewTransition.vue';
import SeatingPlanChooser from '@stamhoofd/components/views/SeatingPlanChooser.vue';
import SeatSelectionBox from '@stamhoofd/components/views/SeatSelectionBox.vue';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import { useAuth } from '@stamhoofd/components/hooks/useAuth.ts';
import { useIsMobile } from '@stamhoofd/components/hooks/useIsMobile.ts';
import type { PrivateOrder, PrivateWebshop, Product, ReservedSeat } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PrivateOrderWithTickets, Version } from '@stamhoofd/structures';

import { useRequestOwner } from '@stamhoofd/components/hooks/networking/useRequestOwner';
import type { Ref } from 'vue';
import { computed, onBeforeUnmount, ref, watch } from 'vue';

import type { WebshopManager } from '../WebshopManager';
import { isSyncAccessDenied, isSyncCancelled } from '../repositories/syncProgress';
import { createTicketPresenter } from '../tickets/createTicketPresenter';

const props = defineProps<{
    webshopManager: WebshopManager;
}>();

const present = usePresent();
const show = useShow();
const isMobile = useIsMobile();
const preview = computed(() => props.webshopManager.preview);
const webshop = computed(() => props.webshopManager.webshop);
const loading = ref(false);
const orders = ref([]) as Ref<PrivateOrderWithTickets[]>;
const ordersById = computed(() => new Map(orders.value.map(order => [order.id, order])));
const selectedProductId = ref<string | null>(null);
const requestOwner = useRequestOwner();
const isLoadingOrders = ref(true);
const isRefreshingOrders = ref(false);

const availableProducts = computed(() => {
    return webshop.value?.products.filter(p => p.seatingPlanId) ?? [];
});

/** Continues with another ticket when the chosen one no longer has a seating plan */
const selectedProduct = computed((): Product | null => availableProducts.value.find(p => p.id === selectedProductId.value) ?? availableProducts.value[0] ?? null);

const canShowOrders = ref(false);

const onNewOrders = async (updates: PrivateOrder[]) => {
    if (!canShowOrders.value) {
        return;
    }
    const signal = props.webshopManager.syncSignal;
    const added: PrivateOrderWithTickets[] = [];
    const current = ordersById.value;
    for (const order of updates) {
        const existing = current.get(order.id);
        if (existing) {
            existing.set(order);
        } else {
            added.push(PrivateOrderWithTickets.create(order));
        }
    }
    if (added.length) {
        orders.value.push(...added);
        if (preview.value.hasTickets) {
            // The ticket cursor can already be ahead of the order download.
            const ids = added.map(order => order.id);
            try {
                const tickets = await props.webshopManager.tickets.getForOrders(ids, signal);
                if (signal.aborted) {
                    return;
                }
                for (const [index, id] of ids.entries()) {
                    ordersById.value.get(id)?.addTickets(tickets[index]);
                }
            } catch (error) {
                if (isSyncCancelled(signal, error)) {
                    return;
                }
                throw error;
            }
        }
    }

    // If we received new orders, the webshop will also have changed reserved seats for the products
    await props.webshopManager.loadWebshopIfNeeded(false, true);

    // Remove highlight (order might have changed)
    highlightedSeats.value = [];

    return Promise.resolve();
};

const onDeleteOrders = async (deleted: PrivateOrder[]): Promise<void> => {
    const ids = new Set(deleted.map(order => order.id));
    orders.value = orders.value.filter(order => !ids.has(order.id));

    // If we received new orders, the webshop will also have changed reserved seats for the products
    await props.webshopManager.loadWebshopIfNeeded(false, true);

    // Remove highlight (order might have changed)
    highlightedSeats.value = [];

    return Promise.resolve();
};

function created() {
    const ordersEventBus = props.webshopManager.orders.eventBus;
    ordersEventBus.addListener(requestOwner, 'fetched', onNewOrders);
    ordersEventBus.addListener(requestOwner, 'deleted', onDeleteOrders);
    const tickets = props.webshopManager.tickets;
    tickets.eventBus.addListener(requestOwner, 'fetched', async (downloaded) => {
        const signal = props.webshopManager.syncSignal;
        const byOrder = ordersById.value;
        const current = await tickets.withPendingPatches(downloaded.filter(ticket => byOrder.has(ticket.orderId)));
        if (signal.aborted) {
            return;
        }
        for (const ticket of current) {
            byOrder.get(ticket.orderId)?.addTickets([ticket]);
        }
    });
    tickets.patchesEventBus.addListener(requestOwner, 'patched', (patches) => {
        PrivateOrderWithTickets.addTicketPatches(orders.value, patches);
    });

    reload();
    loadOrders().catch(reportCaughtException('browser.dashboard.webshop_seating_view'));
}

const unsubscribeAccess = props.webshopManager.onOrderAccessDenied(clearOrders);
created();

onBeforeUnmount(() => {
    unsubscribeAccess();
    props.webshopManager.orders.eventBus.removeListener(requestOwner);
    props.webshopManager.tickets.eventBus.removeListener(requestOwner);
    props.webshopManager.tickets.patchesEventBus.removeListener(requestOwner);
});

const seatingPlan = computed(() => {
    return webshop.value?.meta.seatingPlans.find(p => p.id === selectedProduct.value?.seatingPlanId) ?? null;
});

const masterplan = computed(() => seatingPlan.value?.completeMasterplan ?? null);

/** Draws the plan again after it was edited, but keeps the zoom when only the orders changed */
const planKey = computed(() => JSON.stringify(seatingPlan.value?.encode({ version: Version })));

const sections = computed(() => {
    const plan = seatingPlan.value;
    if (!plan) {
        return [];
    }
    return plan.sections;
});

const reservedSeats = computed(() => {
    return canShowOrders.value ? selectedProduct.value?.reservedSeats ?? [] : [];
});

const duplicateSeats = computed(() => {
    // Try to find all seats that are reserved twice
    const duplicateSeats = new Map<string, ReservedSeat>();
    const foundSeats = new Set<string>();

    // We need to look at the reserved seats of orders, not of the product
    const correctedReservedSeats = orders.value.flatMap(o => o.data.cart.items.flatMap(item => item.product.id === selectedProduct.value?.id ? item.reservedSeats : []));

    for (const seat of correctedReservedSeats ?? []) {
        const id = seat.section + ':::' + seat.row + ':::' + seat.seat;
        if (foundSeats.has(id)) {
            duplicateSeats.set(id, seat);
        }
        foundSeats.add(id);
    }

    return [...duplicateSeats.values()];
});

const scannedSeats = computed(() => {
    return orders.value.flatMap(o => o.tickets.flatMap((t) => {
        const ticket = t.getPublic(o);
        if (!ticket.isSingle || !ticket.items[0]) {
            return [];
        }
        const item = ticket.items[0];
        if (item.product.id !== selectedProduct.value?.id) {
            return [];
        }
        return t.scannedAt && t.seat ? [t.seat] : [];
    }));
});

const highlightedSeats = ref<ReservedSeat[]>([]);
watch(() => selectedProduct.value?.id, () => {
    highlightedSeats.value = [];
});

function editSeatingPlan() {
    present({
        components: [
            AsyncComponent(() => import('../edit/seating/EditSeatingPlanView.vue'), {
                webshop: webshop.value,
                seatingPlan: seatingPlan.value,
                isNew: false,
                linkProducts: true,
                saveHandler: async (patch: AutoEncoderPatchType<PrivateWebshop>) => {
                    await props.webshopManager.patchWebshop(patch);
                },
            }),
        ],
        modalDisplayStyle: 'popup',
    }).catch(reportCaughtException('browser.navigation.present'));
}

function chooseProduct(event: MouseEvent) {
    const contextMenu = new ContextMenu([
        availableProducts.value.map((product) => {
            return new ContextMenuItem({
                name: product.name.toString(),
                action: () => {
                    selectedProductId.value = product.id;
                    return true;
                },
            });
        }),
    ]);
    contextMenu.show({
        button: event.currentTarget as HTMLElement,
        xPlacement: 'right',
    }).catch(reportCaughtException('browser.navigation.context_menu'));
}

function onClickSeat(seat: ReservedSeat) {
    if (!canShowOrders.value) {
        return;
    }
    for (const order of orders.value) {
        for (const item of order.data.cart.items) {
            if (item.product.id !== selectedProduct.value?.id) {
                continue;
            }
            for (const s of item.reservedSeats) {
                if (s.equals(seat)) {
                    openOrder(order);

                    highlightedSeats.value = order.data.cart.items.flatMap(i => i.product.id !== selectedProduct.value?.id ? [] : i.reservedSeats);
                    return;
                }
            }
        }
    }
    highlightedSeats.value = [];

    // Check if this seat is reserved in the product
    if (selectedProduct.value?.reservedSeats.find(r => r.equals(seat))) {
        new Toast($t('%a1e'), 'info').show();
    } else {
        new Toast($t('%a3B'), 'info').show();
    }
}

function onHoverSeat(seat: ReservedSeat) {
    for (const order of orders.value) {
        for (const item of order.data.cart.items) {
            if (item.product.id !== selectedProduct.value?.id) {
                continue;
            }
            for (const s of item.reservedSeats) {
                if (s.equals(seat)) {
                    highlightedSeats.value = order.data.cart.items.flatMap(i => i.product.id !== selectedProduct.value?.id ? [] : i.reservedSeats);
                    return;
                }
            }
        }
    }
    highlightedSeats.value = [];
}

async function loadOrders() {
    const signal = props.webshopManager.syncSignal;
    console.log('Loading orders...');
    orders.value = [];
    isLoadingOrders.value = true;

    async function showOrders(loadedOrders: PrivateOrderWithTickets[]) {
        await props.webshopManager.assertCachedOrderAccess(signal);
        orders.value = loadedOrders;
        isLoadingOrders.value = loadedOrders.length === 0;
    }

    try {
        await props.webshopManager.checkOrderAccess();
        signal.throwIfAborted();
        canShowOrders.value = true;
    } catch (error) {
        isLoadingOrders.value = false;
        if (!isSyncCancelled(signal, error)) {
            Toast.fromError(error).show();
        }
        return;
    }

    try {
        await showOrders(await props.webshopManager.getAllOrdersWithPatchedTickets(showOrders));
    } catch (e) {
        if (isSyncCancelled(signal, e)) {
            return;
        }
        if (isSyncAccessDenied(e)) {
            clearOrders();
            Toast.fromError(e).show();
            return;
        }
        // Database error. We can ignore this and simply move on.
        reportBrowserException('browser.dashboard.webshop_seating_view', e);
        console.error(e);
    }
    if (!signal.aborted) {
        await refresh(signal);
    }
}

const hasTickets = computed(() => preview.value.hasTickets);

function clearOrders() {
    canShowOrders.value = false;
    orders.value = [];
    highlightedSeats.value = [];
    isLoadingOrders.value = false;
}

async function refresh(signal: AbortSignal) {
    async function stopIfDenied(error: unknown) {
        if (!isSyncAccessDenied(error)) {
            return false;
        }
        clearOrders();
        await props.webshopManager.rememberOrderDenial(signal, error);
        return true;
    }

    isRefreshingOrders.value = true;
    isLoadingOrders.value = orders.value.length === 0;
    try {
        try {
            await props.webshopManager.orders.fetchAllUpdated({ signal });
        } catch (e) {
            if (isSyncCancelled(signal, e)) {
                return;
            }
            Toast.fromError(e).show();
            if (await stopIfDenied(e)) {
                return;
            }
        }

        if (!signal.aborted && hasTickets.value) {
            try {
                await props.webshopManager.tickets.fetchAllUpdated({ signal });
            } catch (e) {
                if (isSyncCancelled(signal, e)) {
                    return;
                }
                Toast.fromError(e).show();
                if (await stopIfDenied(e)) {
                    return;
                }
            }
            if (!signal.aborted) {
                props.webshopManager.tickets.trySavePatches().catch((e: Error) => {
                    if (!isSyncCancelled(signal, e)) {
                        reportBrowserException('browser.dashboard.webshop_seating_view', e);
                        console.error(e);
                        Toast.fromError(e).show();
                    }
                });
            }
        }
        await props.webshopManager.assertCachedOrderAccess(signal);
    } catch (error) {
        if (!isSyncCancelled(signal, error)) {
            if (isSyncAccessDenied(error)) {
                clearOrders();
            }
            Toast.fromError(error).show();
        }
    } finally {
        isLoadingOrders.value = false;
        isRefreshingOrders.value = false;
    }
}

const auth = useAuth();
const hasFullPermissions = computed(() => auth.canAccessWebshop(props.webshopManager.preview, PermissionLevel.Full));

function reload() {
    const signal = props.webshopManager.syncSignal;
    loading.value = true;

    props.webshopManager.loadWebshopIfNeeded().catch((e) => {
        if (isSyncCancelled(signal, e)) {
            return;
        }
        reportBrowserException('browser.dashboard.webshop_seating_view', e);
        console.error(e);
        Toast.fromError(e).show();
    }).finally(() => {
        loading.value = false;
    });
}

function openOrder(order: PrivateOrderWithTickets) {
    const component = new ComponentWithProperties(NavigationController, {
        root: AsyncComponent(() => import('./OrderView.vue'), {
            initialOrder: order,
            webshopManager: props.webshopManager,
            openTicketHandler: createTicketPresenter(props.webshopManager),
        }),
    });

    if (isMobile) {
        show(component).catch(reportCaughtException('browser.navigation.show'));
    } else {
        component.modalDisplayStyle = 'popup';
        present(component).catch(reportCaughtException('browser.navigation.present'));
    }
}
</script>

<style lang="scss">
.webshop-seating-view.has-masterplan > main {
    display: flex;
    flex-direction: column;
    // Up to the edge, or the tab bar on a phone
    padding-bottom: var(--st-safe-area-bottom, 0px);

    > .button {
        align-self: flex-start;
    }

    > .seating-plan-chooser {
        margin-top: 15px;
    }
}
</style>
