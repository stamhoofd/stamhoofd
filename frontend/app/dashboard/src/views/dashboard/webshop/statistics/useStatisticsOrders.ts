import { reportBrowserException, reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { formDisplayError } from '@stamhoofd/components/errors/useErrors';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import { markReviewMoment } from '@stamhoofd/frontend-application/markReviewMoment';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { PrivateOrderWithTickets } from '@stamhoofd/structures';
import { WebshopTicketType } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { nextTick, onBeforeUnmount, ref, shallowRef, triggerRef } from 'vue';
import { isSyncAccessDenied, isSyncCancelled, syncFailureKind } from '../repositories/syncProgress';
import type { WebshopManager } from '../WebshopManager';
import type { StatisticsProgress } from './loadStatisticsOrders';
import { getFingerprint, getStatisticsVersion, loadStatisticsOrders } from './loadStatisticsOrders';
import { useLiveUpdates } from './useLiveUpdates';
import { getTotals } from './webshopStatistics';

/** The stock, names and categories can change without a new order. */
const maximumWebshopAge = 60 * 1000;
/** Long enough to explain why there is nothing to see yet. */
const slowAfter = 1500;

/** Also has the text for a problem with the internet connection. */
function getErrorToast(error: unknown) {
    return Toast.fromError(formDisplayError(error));
}

/** The orders and tickets of the webshop, which are downloaded first and then kept up to date while the page is open. */
export function useStatisticsOrders(webshopManager: WebshopManager) {
    const context = useContext();
    const hasTickets = webshopManager.preview.meta.ticketType !== WebshopTicketType.None;

    /** All orders that count, before the period and the filters. */
    const orders = shallowRef<PrivateOrderWithTickets[] | null>(null);
    const webshop = shallowRef(webshopManager.webshop);
    const ticketsLoaded = ref(false);
    /** The tickets are loaded, or will not be anymore because of an error. */
    const ticketsFinished = ref(!hasTickets);
    const failed = ref(false);
    const errorText = ref('');
    const progress = ref<StatisticsProgress | null>(null);
    const isSlow = ref(false);
    const updatedAt = ref<Date | null>(null);
    /** The moment up to which the numbers count. */
    const now = ref(new Date());
    /** Only what the user changes is animated, not what is loaded. */
    const animated = ref(false);

    /** What is shown now, to know when something changed. */
    let version: string | null = null;
    let isClosed = false;
    let slowTimer: ReturnType<typeof setTimeout> | null = null;
    let reviewTimer: ReturnType<typeof setTimeout> | null = null;

    /** The stock is part of the webshop, and changes with every order. */
    async function fetchWebshop() {
        try {
            await webshopManager.loadWebshop(false);
        } catch (error) {
            // Loading the orders already warns when something is wrong
            console.error(error);
        }
    }

    function showWebshop() {
        webshop.value = webshopManager.webshop;
        // Can be the same object with other values
        triggerRef(webshop);
    }

    /** The numbers count up to now again, without an animation. What is compared with can change without new orders. */
    function showUpToDate() {
        const wasAnimated = animated.value;
        animated.value = false;
        now.value = new Date();
        updatedAt.value = now.value;
        nextTick(() => animated.value = wasAnimated).catch(console.error);
    }

    /** Shows new orders and scans. Everything changes at once and without animation, and only when something is different. */
    async function update() {
        const signal = webshopManager.syncSignal;
        if (Formatter.dateIso(now.value) !== Formatter.dateIso(new Date())) {
            // The periods move along after midnight, also without internet
            now.value = new Date();
        }
        try {
            let isSynced = false;
            if (orders.value && version) {
                await webshopManager.syncAll({ verifyOrderAccess: true });
                isSynced = true;
                if (await getStatisticsVersion(webshopManager) === version) {
                    if (!webshopManager.lastFetchedWebshop || Date.now() - webshopManager.lastFetchedWebshop.getTime() > maximumWebshopAge) {
                        await fetchWebshop();
                        await webshopManager.assertCachedOrderAccess(signal);
                        showWebshop();
                    }
                    showUpToDate();
                    return;
                }
            }
            let latest: { orders: PrivateOrderWithTickets[]; withTickets: boolean } | null = null;
            const result = await loadStatisticsOrders(webshopManager, (loaded, { withTickets }) => {
                latest = { orders: loaded, withTickets };
            }, { isSynced });
            if (result.syncError) {
                throw result.syncError;
            }
            // Last, because the stock on the page changes as soon as the webshop is loaded
            await fetchWebshop();
            // The access can be gone since the orders were read
            await webshopManager.assertCachedOrderAccess(signal);
            showWebshop();
            const { orders: loaded, withTickets } = latest!;
            // The last orders are always downloaded again, also when nothing changed
            if (!orders.value || withTickets !== ticketsLoaded.value || getFingerprint(loaded) !== getFingerprint(orders.value ?? [])) {
                orders.value = [...loaded];
                ticketsLoaded.value = withTickets;
                ticketsFinished.value = true;
            }
            version = result.version;
            failed.value = false;
            showUpToDate();
        } catch (error) {
            if (!isSyncCancelled(signal, error)) {
                if (isSyncAccessDenied(error)) {
                    stopLive();
                    clearStatistics();
                    errorText.value = getErrorToast(error).message;
                } else if (isLive.value && syncFailureKind(error) === 'permanent') {
                    // Not for every next attempt
                    reportBrowserException('browser.dashboard.webshop_statistics_view', error);
                }
            }
            throw error;
        }
    }

    let running: Promise<void> | null = null;
    const { isLive, isStarted, start: startLive, stop: stopLive } = useLiveUpdates(() => running = update());

    function clearStatistics() {
        orders.value = null;
        ticketsLoaded.value = false;
        failed.value = true;
        if (reviewTimer) {
            clearTimeout(reviewTimer);
            reviewTimer = null;
        }
    }

    // Also when another tab finds out
    const unsubscribeAccess = webshopManager.onOrderAccessDenied(() => {
        clearStatistics();
        errorText.value = getErrorToast(webshopManager.orderAccessError()).message;
    });

    async function load() {
        const signal = webshopManager.syncSignal;
        let isDenied = false;
        let isUpToDate = false;
        slowTimer = setTimeout(() => isSlow.value = true, slowAfter);
        try {
            // Together, so what is left fits with what is sold
            const [{ syncError, version: loadedVersion }] = await Promise.all([loadStatisticsOrders(webshopManager, (loaded, { withTickets }) => {
                webshop.value = webshopManager.webshop;
                now.value = new Date();
                // A copy, so adding the tickets later updates the page
                orders.value = [...loaded];
                ticketsLoaded.value = withTickets;
            }, { onProgress: latest => progress.value = latest }), fetchWebshop()]);
            // The access can be gone since the orders were read
            await webshopManager.assertCachedOrderAccess(signal);
            showWebshop();
            version = loadedVersion;
            failed.value = false;
            if (syncError) {
                getErrorToast(syncError).setTestId('statistics-fetch-error-toast').show();
            } else {
                updatedAt.value = new Date();
                isUpToDate = true;
            }
            if (!isClosed && !reviewTimer && orders.value && (orders.value.length > 10 || getTotals(orders.value, null).revenue > 500_0000)) {
                reviewTimer = setTimeout(() => markReviewMoment(context.value.organization), 5 * 1000);
            }
        } catch (error) {
            if (isSyncCancelled(signal, error)) {
                return;
            }
            if (isSyncAccessDenied(error)) {
                isDenied = true;
                clearStatistics();
                await webshopManager.rememberOrderDenial(signal, error);
                if (signal.aborted) {
                    return;
                }
            }
            failed.value = true;
            const toast = getErrorToast(error);
            errorText.value = toast.message;
            if (orders.value) {
                // Only the tickets are missing, so the error does not replace the page
                toast.message = $t('De gescande tickets konden niet geladen worden.') + ' ' + toast.message;
                toast.show();
            }
            reportBrowserException('browser.dashboard.webshop_statistics_view', error);
        } finally {
            clearTimeout(slowTimer);
            isSlow.value = false;
            ticketsFinished.value = !hasTickets || !!orders.value;
            if (!signal.aborted && !isDenied) {
                startLive(isUpToDate);
            }
        }
    }

    async function retry() {
        // Such as after a double click
        if (!failed.value) {
            return;
        }
        failed.value = false;
        errorText.value = '';
        // An update that is still running would put its older orders back
        stopLive();
        await running?.catch(() => {});
        await load();
    }

    onBeforeUnmount(() => {
        isClosed = true;
        unsubscribeAccess();
        for (const timer of [slowTimer, reviewTimer]) {
            if (timer) {
                clearTimeout(timer);
            }
        }
    });

    return {
        orders,
        webshop,
        hasTickets,
        ticketsLoaded,
        ticketsFinished,
        failed,
        errorText,
        progress,
        isSlow,
        updatedAt,
        now,
        animated,
        isLive,
        /** Whether the page looks for new orders. Not yet while it loads. */
        isStarted,
        load,
        retry: () => retry().catch(reportCaughtException('browser.dashboard.webshop_statistics_view')),
    };
}
