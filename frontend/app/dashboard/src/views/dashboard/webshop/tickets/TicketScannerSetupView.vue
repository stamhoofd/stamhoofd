<template>
    <div class="st-view">
        <STNavigationBar :title="$t(`%Vk`)" />

        <main>
            <h1>
                {{ $t('%Vk') }}
            </h1>

            <STErrorsDefault :error-box="visibleLoadErrorBox" />
            <p v-if="visibleLoadErrorBox">
                <STButton variant="text" icon="retry" data-testid="ticket-scanner-setup-retry-button" @click="loadWebshop">
                    {{ $t('%1EU') }}
                </STButton>
            </p>

            <Spinner v-if="(isLoading && shouldFilter && !loadErrorBox) || isChecking" />
            <p v-else-if="shouldFilter && !isLoading && (ticketProducts.length > 1 || disabledProducts.length)">
                {{ $t(`%Vn`) }}
            </p>
            <p v-else>
                {{ $t(`%Vo`) }}
            </p>

            <p v-if="noDatabaseSupport" class="error-box">
                {{ $t('%Vl') }}
            </p>

            <a class="info-box icon external selectable" :href="LocalizedDomains.getDocs('tickets-scannen')" target="_blank">
                {{ $t('%1KZ') }}
            </a>

            <p v-if="!noDatabaseSupport && isCatchingUp" class="loading-box" data-testid="ticket-scanner-setup-catching-up">
                <TicketSyncProgressRing :progress-percentage="progressPercentage" />
                {{ $t('%Ztm') }}
            </p>

            <template v-if="shouldFilter && !isLoading && (ticketProducts.length > 1 || disabledProducts.length)">
                <div v-for="category of categories" :key="category.id" class="container">
                    <hr v-if="categories.length > 1">
                    <h2 v-if="categories.length > 1">
                        {{ category.name }}
                    </h2>
                    <STList>
                        <STListItem v-for="product in getCategoryProducts(category)" :key="product.id" :selectable="true" element-name="label">
                            <template #left>
                                <Checkbox :model-value="isProductSelected(product)" @update:model-value="setProductSelected(product, $event)" />
                            </template>

                            <h3 class="style-title-list">
                                {{ product.name }}
                            </h3>
                            <p v-if="(product.type === 'Ticket' || product.type === 'Voucher') && product.location" class="style-description-small" v-text="product.location.name" />
                            <p v-if="(product.type === 'Ticket' || product.type === 'Voucher') && product.dateRange" class="style-description-small" v-text="formatDateRange(product.dateRange)" />
                        </STListItem>
                    </STList>
                </div>
            </template>
        </main>

        <STToolbar v-if="!noDatabaseSupport">
            <template #right>
                <button class="button primary" type="button" data-testid="start-scan-tickets-button" @click="start">
                    <span class="icon play" />
                    <span>{{ $t('%Vm') }}</span>
                </button>
            </template>
        </STToolbar>
    </div>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import Checkbox from '@stamhoofd/components/inputs/Checkbox.vue';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';
import STToolbar from '@stamhoofd/components/navigation/STToolbar.vue';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage';
import Spinner from '@stamhoofd/components/Spinner.vue';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import type { Product, ProductDateRange } from '@stamhoofd/structures';
import { Category, ProductType, WebshopTicketType } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import { LocalizedDomains } from '@stamhoofd/frontend-i18n/LocalizedDomains';
import type { Ref } from 'vue';
import { computed, onBeforeUnmount, ref } from 'vue';
import type { WebshopManager } from '../WebshopManager';
import { isSyncCancelled } from '../repositories/syncProgress';
import TicketSyncProgressRing from './TicketSyncProgressRing.vue';
import { useTicketSync } from './useTicketSync';

const props = defineProps<{
    webshopManager: WebshopManager;

}>();

const present = usePresent();
const disabledProducts = ref([]) as Ref<Product[]>;
const isChecking = ref(false);
const noDatabaseSupport = ref(false);
const loadErrorBox = ref<ErrorBox | null>(null);
let didReadDisabledProducts = false;
const { isCatchingUp, progressPercentage } = useTicketSync(() => props.webshopManager);

let active = true;
onBeforeUnmount(() => {
    active = false;
});

function handleSyncError(signal: AbortSignal, error: unknown) {
    if (!isSyncCancelled(signal, error)) {
        reportCaughtException('browser.dashboard.ticket_scanner_setup_view')(error);
    }
}

function loadWebshop() {
    const manager = props.webshopManager;
    const signal = manager.syncSignal;
    loadErrorBox.value = null;

    manager.loadWebshopIfNeeded().then(async () => {
        signal.throwIfAborted();
        const value = await manager.settings.get('disabledProducts');
        if (signal.aborted) {
            return;
        }
        didReadDisabledProducts = true;
        if (Array.isArray(value)) {
            disabledProducts.value = ticketProducts.value.filter(p => value.includes(p.id));
        }
    }).catch((error) => {
        handleSyncError(signal, error);
        loadErrorBox.value = new ErrorBox(error);
    });
}

function created() {
    loadWebshop();

    const manager = props.webshopManager;
    const signal = manager.syncSignal;
    isChecking.value = true;
    manager.database.isSupported().then(async (isSupported) => {
        signal.throwIfAborted();
        noDatabaseSupport.value = !isSupported;
        isChecking.value = false;

        if (isSupported) {
            // Start downloading before the scanner opens, so tickets are available sooner
            await manager.syncAll({ verifyOrderAccess: true });
            await manager.tickets.recoverLegacyScans(signal, async (count) => {
                if (!active) {
                    return false;
                }
                const confirmed = await CenteredMessage.confirm({
                    title: $t('Oude ticketwijzigingen herstellen?'),
                    description: $t('Op dit toestel staan nog {count} niet-verstuurde ticketwijzigingen uit een oudere versie. Als je ze nu verstuurt met je huidige account, kunnen ze recentere scans of correcties overschrijven.', { count }),
                    requireCheckbox: $t('Ik heb deze wijzigingen zelf gemaakt en wil ze versturen.'),
                    confirmText: $t('Herstellen en versturen'),
                    cancelText: $t('Later'),
                });
                if (!confirmed || !active) {
                    return false;
                }
                await manager.assertCachedOrderAccess(signal);
                return active;
            });
        }
    }).catch(error => handleSyncError(signal, error));
}

created();

function formatDateRange(dateRange: ProductDateRange) {
    return Formatter.capitalizeFirstLetter(dateRange.toString());
}

const isLoading = computed(() => props.webshopManager.webshop === null);

// The webshop can still get loaded elsewhere after a failed load
const visibleLoadErrorBox = computed(() => isLoading.value ? loadErrorBox.value : null);

// Only filter if we sell tickets as products, not for tickets per order
const shouldFilter = computed(() => props.webshopManager.preview.meta.ticketType === WebshopTicketType.Tickets);

const ticketProducts = computed(() => {
    return props.webshopManager.webshop?.products.filter(p => p.type === ProductType.Ticket || p.type === ProductType.Voucher) ?? [];
});

const categories = computed(() => {
    const categories = props.webshopManager.webshop?.categories.filter(c => getCategoryProducts(c).length > 0) ?? [];
    if (categories.length <= 0) {
        return [
            Category.create({
                name: '',
                productIds: ticketProducts.value.map(p => p.id),
            }),
        ];
    }
    return categories;
});

function getCategoryProducts(category: Category) {
    return category.productIds.flatMap((p) => {
        const product = ticketProducts.value.find(pp => pp.id === p);
        if (product) {
            return [product];
        }
        return [];
    });
}

function isProductSelected(product: Product) {
    return !disabledProducts.value.find(p => p.id === product.id);
}

function setProductSelected(product: Product, selected: boolean) {
    if (selected === isProductSelected(product)) {
        return;
    }
    if (selected) {
        disabledProducts.value = disabledProducts.value.filter(p => p.id !== product.id);
    } else {
        disabledProducts.value.push(product);
    }
}

function start() {
    present(new ComponentWithProperties(NavigationController, {
        root: AsyncComponent(() => import('./TicketScannerView.vue'), {
            webshopManager: props.webshopManager,
            disabledProducts: disabledProducts.value,
        }),
    })).catch(reportCaughtException('browser.navigation.present'));

    // Saving before the stored selection was read would overwrite it with an empty one
    if (!didReadDisabledProducts) {
        return;
    }

    // Save disabled products in database
    props.webshopManager.settings.set('disabledProducts', disabledProducts.value.map(p => p.id)).catch(reportCaughtException('browser.dashboard.ticket_scanner_setup_view'));
}
</script>
