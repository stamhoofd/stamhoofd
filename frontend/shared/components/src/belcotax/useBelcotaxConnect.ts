import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import { UrlHelper } from '@stamhoofd/browser-navigation';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import { BelcotaxConnectRequest, BelcotaxConnectResponse } from '@stamhoofd/structures/belcotax/BelcotaxConnectRequest.js';
import { BelcotaxConnection } from '@stamhoofd/structures/belcotax/BelcotaxConnection.js';
import { useRequestOwner } from '#hooks/networking/useRequestOwner.ts';
import { useContext } from '#hooks/useContext.ts';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';

const stateStorageKey = 'belcotax-connect-state';
const resultParameters = ['belcotax_result', 'belcotax_error', 'belcotax_state'];

export type BelcotaxConnectTarget = { companyId: string } | { companyNumber: string };

export function formatBelcotaxCompanyNumber(companyNumber: string) {
    return companyNumber.replace(/^(\d{4})(\d{3})(\d{3})$/, '$1.$2.$3');
}

function currentUrlWithoutResult() {
    const url = new URL(window.location.href);
    for (const parameter of resultParameters) {
        url.searchParams.delete(parameter);
    }
    return url;
}

/**
 * Connecting sends the browser to the login of FOD Financiën. The API exchanges the code and sends
 * the browser back to this page with the result in the URL: call `checkResult` when the page loads.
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
     * Only returns when the request failed: otherwise the browser leaves the page
     */
    async function connect(target: BelcotaxConnectTarget) {
        const bytes = crypto.getRandomValues(new Uint8Array(32));
        const spaState = btoa(String.fromCharCode(...bytes));
        await Storage.keyValue.setItem(stateStorageKey, spaState);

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
        window.location.href = response.data.authorizeUrl;
    }

    /**
     * Shows the result once, and only for a login this browser started: a link can't put a
     * made-up message on the page
     */
    async function checkResult(): Promise<'connected' | 'error' | null> {
        const search = UrlHelper.initial.getSearchParams();
        const result = search.get('belcotax_result');
        if (!result) {
            return null;
        }

        const savedState = await Storage.keyValue.getItem(stateStorageKey);
        if (!savedState || savedState !== search.get('belcotax_state')) {
            return null;
        }
        await Storage.keyValue.removeItem(stateStorageKey);

        const url = currentUrlWithoutResult();
        window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);

        if (result === 'connected') {
            Toast.success($t('De koppeling met Belcotax is gelukt')).show();
            return 'connected';
        }
        new CenteredMessage($t('Koppelen met Belcotax is niet gelukt'), search.get('belcotax_error') ?? '', 'error')
            .addCloseButton()
            .show();
        return 'error';
    }

    return { loadConnections, connect, checkResult };
}
