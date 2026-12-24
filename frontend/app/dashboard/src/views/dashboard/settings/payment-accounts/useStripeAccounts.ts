import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder, AutoEncoder, field, StringDecoder } from '@stamhoofd/common-encoding';
import { reportBrowserException, reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { useRequestOwner } from '@stamhoofd/components/hooks/networking/useRequestOwner';
import { useContext } from '@stamhoofd/components/hooks/useContext';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { PaymentMethod } from '@stamhoofd/structures';
import { StripeAccount } from '@stamhoofd/structures';
import { ConnectStandardStripeBody } from '@stamhoofd/structures/endpoints/ConnectStandardStripeBody.js';
import type { ConnectStripeBody } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import { PatchStripeAccountBody } from '@stamhoofd/structures/endpoints/PatchStripeAccountBody.js';
import { StripeBalanceResponse } from '@stamhoofd/structures/endpoints/StripeBalanceResponse.js';
import type { Ref } from 'vue';
import { ref } from 'vue';
import { openStripeTab } from './openStripeTab';
import { saveStripeVisit } from './stripeVisitStorage';

class StripeUrlResponse extends AutoEncoder {
    @field({ decoder: StringDecoder })
    url: string;
}

/** Same as the interval in which the backend refreshes an account. */
const balanceInterval = 15 * 60 * 1000;

/**
 * The Stripe accounts of the organization and the requests to manage them.
 *
 * @param getReturnUrl The page to return to from Stripe. With an account when its form was closed or completed.
 */
export function useStripeAccounts(getReturnUrl: (accountId?: string) => string) {
    const context = useContext();
    const owner = useRequestOwner();

    const accounts = ref([]) as Ref<StripeAccount[]>;
    const balances = ref(new Map()) as Ref<Map<string, { response: StripeBalanceResponse | null; requestedAt: number; payoutsEnabled: boolean }>>;
    const isLoading = ref(true);
    /** The accounts were loaded at least once. */
    const isLoaded = ref(false);
    const isCreating = ref(false);
    let lastLoad = 0;
    /** Only for the first load and after opening the form of Stripe, when the accounts probably changed. */
    let shouldShowLoader = true;
    /** The answers of a load that is still running can contain an account that is already deleted. */
    const deletedIds = new Set<string>();

    async function refreshAccount(id: string): Promise<StripeAccount | null> {
        try {
            const response = await context.value.authenticatedServer.request({
                method: 'POST',
                path: '/stripe/accounts/' + encodeURIComponent(id),
                decoder: StripeAccount as Decoder<StripeAccount>,
                owner,
            });
            return response.data;
        } catch (e) {
            reportBrowserException('browser.dashboard.payment_settings_view', e);
            console.error(e);
            return null;
        }
    }

    /** Load one account again, without showing that the list is loading. */
    async function reload(id: string): Promise<StripeAccount | null> {
        const refreshed = await refreshAccount(id);
        if (refreshed) {
            accounts.value.find(a => a.id === id)?.deepSet(refreshed);
        }
        return refreshed;
    }

    /** The answers of a load that is still running don't contain the account that is being created. */
    function cancelLoad() {
        lastLoad++;
        isLoading.value = false;
    }

    async function load() {
        if (isCreating.value) {
            // Opening the tab of Stripe can already cause a load
            return;
        }

        // Loads can overlap: only the answers to the last one count
        const id = ++lastLoad;
        const isOutdated = () => id !== lastLoad;

        if (shouldShowLoader) {
            isLoading.value = true;
            shouldShowLoader = false;
        }
        try {
            const response = await context.value.authenticatedServer.request({
                method: 'GET',
                path: '/stripe/accounts',
                decoder: new ArrayDecoder(StripeAccount as Decoder<StripeAccount>),
                owner,
            });
            if (isOutdated()) {
                return;
            }
            accounts.value = response.data.filter(a => !deletedIds.has(a.id));
            isLoaded.value = true;

            // The backend decides which accounts have to be loaded from Stripe again
            for (const account of accounts.value) {
                if (deletedIds.has(account.id)) {
                    continue;
                }
                const refreshed = await refreshAccount(account.id);
                if (isOutdated()) {
                    return;
                }
                if (refreshed) {
                    account.deepSet(refreshed);
                }
            }
        } catch (e) {
            reportBrowserException('browser.dashboard.payment_settings_view', e);
            console.error(e);
            if (isOutdated()) {
                return;
            }
        }
        isLoading.value = false;

        // Not needed to use the view, so this doesn't keep it loading
        await Promise.all(accounts.value.filter(a => a.meta.details_submitted).map(async (account) => {
            const payoutsEnabled = account.meta.payouts_enabled;
            const requestedAt = Date.now();
            const known = balances.value.get(account.id);
            if (known?.response && known.payoutsEnabled === payoutsEnabled && known.requestedAt > requestedAt - balanceInterval) {
                return;
            }
            const response = await loadBalance(account.id);
            // Also when the load is outdated, because the next one can be a while away. Only a newer balance has priority.
            const current = balances.value.get(account.id);
            const hasNewerBalance = !!current?.response && current.requestedAt > requestedAt;
            if (!hasNewerBalance && (response || !current?.response)) {
                balances.value.set(account.id, { response, requestedAt, payoutsEnabled });
            }
        }));
    }

    async function loadBalance(id: string): Promise<StripeBalanceResponse | null> {
        try {
            const response = await context.value.authenticatedServer.request({
                method: 'GET',
                path: '/stripe/accounts/' + encodeURIComponent(id) + '/balance',
                decoder: StripeBalanceResponse as Decoder<StripeBalanceResponse>,
                owner,
            });
            return response.data;
        } catch (e) {
            reportBrowserException('browser.dashboard.payment_settings_view', e);
            console.error(e);
            return null;
        }
    }

    async function requestUrl(path: string, body: Record<string, string>) {
        const response = await context.value.authenticatedServer.request({
            method: 'POST',
            body,
            path,
            decoder: StripeUrlResponse as Decoder<StripeUrlResponse>,
            owner,
        });
        return response.data.url;
    }

    function openUrl(url: string, tab: Window | null) {
        if (tab) {
            tab.location = url;
            tab.focus();
        } else {
            window.location.href = url;
        }
    }

    /** A link to the form of Stripe that can be used once. */
    async function requestFormUrl(account: StripeAccount) {
        await saveStripeVisit(account);
        return await requestUrl('/stripe/account-link', {
            accountId: account.id,
            returnUrl: getReturnUrl(account.id),
            refreshUrl: getReturnUrl(),
        });
    }

    function handleError(e: unknown, tab: Window | null) {
        reportBrowserException('browser.dashboard.payment_settings_view', e);
        console.error(e);
        Toast.fromError(e).show();
        tab?.close();
    }

    /** Throws when the account could not be created, so the view can show why. */
    async function create(body: ConnectStripeBody) {
        await createAccount('/stripe/connect', body);
    }

    /** An account that the organization manages with its own Stripe login. Throws when it could not be created. */
    async function createStandard(paymentMethods: PaymentMethod[]) {
        await createAccount('/stripe/connect/standard', ConnectStandardStripeBody.create({ paymentMethods }));
    }

    /** Throws when the account could not be created, so the dialog can show why. */
    async function duplicate(accountId: string) {
        await createAccount('/stripe/accounts/' + encodeURIComponent(accountId) + '/duplicate');
    }

    async function createAccount(path: string, body?: ConnectStripeBody | ConnectStandardStripeBody) {
        isCreating.value = true;
        cancelLoad();
        const tab = openStripeTab({
            title: $t('We maken je Stripe-account aan'),
            description: $t('Dit kan even duren. Laat dit tabblad open, je gaat vanzelf verder naar Stripe.'),
        });
        try {
            const response = await context.value.authenticatedServer.request({
                method: 'POST',
                path,
                body,
                decoder: StripeAccount as Decoder<StripeAccount>,
                shouldRetry: false,
                owner,
            });
            accounts.value.push(response.data);
            await openForm(response.data, tab);
        } catch (e) {
            tab?.close();
            isCreating.value = false;
            // Instead of the load that was cancelled
            load().catch(reportCaughtException('browser.dashboard.payment_settings_view'));
            throw e;
        }
        isCreating.value = false;
    }

    /** Open the form of Stripe to complete the data of an account. */
    async function openForm(account: StripeAccount, tab = openStripeTab()) {
        try {
            openUrl(await requestFormUrl(account), tab);
            shouldShowLoader = true;
        } catch (e) {
            handleError(e, tab);
        }
    }

    async function openDashboard(accountId: string) {
        const tab = openStripeTab();
        try {
            openUrl(await requestUrl('/stripe/login-link', { accountId }), tab);
        } catch (e) {
            handleError(e, tab);
        }
    }

    /** Returns the changed account. Throws when Stripe or the backend refuses the change, so the view can show why. */
    async function patch(account: StripeAccount, body: PatchStripeAccountBody): Promise<StripeAccount> {
        const response = await context.value.authenticatedServer.request({
            method: 'PATCH',
            path: '/stripe/accounts/' + encodeURIComponent(account.id),
            body,
            decoder: StripeAccount as Decoder<StripeAccount>,
            shouldRetry: false,
            owner,
        });

        // A load that is still running doesn't contain the change, and could already have replaced the account
        cancelLoad();
        accounts.value.find(a => a.id === account.id)?.deepSet(response.data);
        load().catch(reportCaughtException('browser.dashboard.payment_settings_view'));
        return response.data;
    }

    async function rename(account: StripeAccount, displayName: string) {
        await patch(account, PatchStripeAccountBody.create({ displayName }));
    }

    async function setPaymentMethods(account: StripeAccount, paymentMethods: PaymentMethod[]) {
        return await patch(account, PatchStripeAccountBody.create({ paymentMethods }));
    }

    async function remove(accountId: string) {
        try {
            await context.value.authenticatedServer.request({
                method: 'DELETE',
                path: '/stripe/accounts/' + encodeURIComponent(accountId),
                owner,
            });
            deletedIds.add(accountId);
            accounts.value = accounts.value.filter(a => a.id !== accountId);
            Toast.success($t('Het Stripe-account is verwijderd')).show();
        } catch (e) {
            handleError(e, null);
        }
    }

    return { accounts, balances, isLoading, isLoaded, isCreating, load, reload, create, createStandard, duplicate, openForm, requestFormUrl, openDashboard, rename, setPaymentMethods, remove };
}
