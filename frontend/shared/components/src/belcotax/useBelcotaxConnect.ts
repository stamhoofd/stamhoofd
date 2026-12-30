import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import { UrlHelper } from '@stamhoofd/browser-navigation';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import { BelcotaxCompleteConnectRequest, BelcotaxConnectRequest, BelcotaxConnectResponse } from '@stamhoofd/structures/belcotax/BelcotaxConnectRequest.js';
import { BelcotaxConnection } from '@stamhoofd/structures/belcotax/BelcotaxConnection.js';
import { useRequestOwner } from '#hooks/networking/useRequestOwner.ts';
import { useContext } from '#hooks/useContext.ts';
import { ErrorBox } from '#errors/ErrorBox.ts';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';

/**
 * One key per login, because several can be open in other tabs
 */
function getStateStorageKey(spaState: string) {
    return 'belcotax-connect-state:' + spaState;
}

const resultParameters = ['belcotax_result', 'belcotax_error', 'belcotax_key', 'belcotax_state'];

// The initial URL stays the same when the page is opened again
let resultHandled = false;

export type BelcotaxConnectTarget = { companyId: string } | { companyNumber: string };

export function formatBelcotaxCompanyNumber(companyNumber: string) {
    return companyNumber.replace(/^(\d{4})(\d{3})(\d{3})$/, '$1.$2.$3');
}

function currentUrlWithoutResult() {
    const url = new URL(window.location.href);
    for (const parameter of resultParameters) {
        url.searchParams.delete(parameter);
    }
    // The iOS app serves pages from capacitor://, which the API does not accept
    return new URL(url.href.replace(url.protocol, 'https:'));
}

/**
 * Connecting sends the browser to the login of FOD Financiën. The API sends the
 * browser back to this page with the result in the URL: call `checkResult` when the page loads, before
 * loading the connections, because it completes the new connection.
 *
 * Without an organization, this connects a company of the platform.
 */
export function useBelcotaxConnect() {
    const context = useContext();
    const owner = useRequestOwner();

    async function loadConnections(): Promise<BelcotaxConnection[]> {
        const response = await context.value.authenticatedServer.request({
            method: 'GET',
            path: '/belcotax/connections',
            decoder: new ArrayDecoder(BelcotaxConnection as Decoder<BelcotaxConnection>),
            owner,
            shouldRetry: false,
        });
        return response.data;
    }

    /**
     * The browser leaves the page, so this only returns when the user comes back with the back button and the
     * browser restores the page as it was
     */
    async function connect(target: BelcotaxConnectTarget) {
        const bytes = crypto.getRandomValues(new Uint8Array(32));
        const spaState = btoa(String.fromCharCode(...bytes));
        await Storage.keyValue.setItem(getStateStorageKey(spaState), new Date().toISOString());

        const response = await context.value.authenticatedServer.request({
            method: 'POST',
            path: '/belcotax/connect',
            body: BelcotaxConnectRequest.create({
                companyId: 'companyId' in target ? target.companyId : null,
                companyNumber: 'companyNumber' in target ? target.companyNumber : null,
                redirectUri: currentUrlWithoutResult().href,
                spaState,
            }),
            decoder: BelcotaxConnectResponse as Decoder<BelcotaxConnectResponse>,
            owner,
            shouldRetry: false,
        });
        await new Promise<void>((resolve) => {
            window.addEventListener('pageshow', () => resolve(), { once: true });
            window.location.href = response.data.startUrl;
        });
    }

    /**
     * Handles the result once, and only for a login this browser started: a link can't put a
     * made-up message on the page, and a login that was sent to someone else gives no connection
     */
    async function checkResult(): Promise<'connected' | 'error' | null> {
        const search = UrlHelper.initial.getSearchParams();
        const result = search.get('belcotax_result');
        if (!result || resultHandled) {
            return null;
        }
        resultHandled = true;

        const url = currentUrlWithoutResult();
        window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);

        const storageKey = getStateStorageKey(search.get('belcotax_state') ?? '');
        if (!await Storage.keyValue.getItem(storageKey)) {
            showError($t('Deze aanmelding werd niet in deze browser gestart. Start het koppelen zelf op deze pagina.'));
            return 'error';
        }
        await Storage.keyValue.removeItem(storageKey);

        if (result !== 'approved') {
            showError(search.get('belcotax_error') ?? '');
            return 'error';
        }

        try {
            await context.value.authenticatedServer.request({
                method: 'POST',
                path: '/belcotax/connect/complete',
                body: BelcotaxCompleteConnectRequest.create({ completionKey: search.get('belcotax_key') ?? '' }),
                decoder: BelcotaxConnection as Decoder<BelcotaxConnection>,
                // No owner: closing the page must not stop it, because the key only works once
                shouldRetry: false,
            });
        } catch (e) {
            showError(new ErrorBox(e).errors.getHuman());
            return 'error';
        }
        Toast.success($t('De koppeling met Belcotax is gelukt')).show();
        return 'connected';
    }

    function showError(message: string) {
        new CenteredMessage($t('Koppelen met Belcotax is niet gelukt'), message, 'error')
            .addCloseButton()
            .show();
    }

    return { loadConnections, connect, checkResult };
}
