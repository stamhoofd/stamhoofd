import type { SimpleErrors } from '@stamhoofd/common-errors';
import type { Request, RequestMiddleware } from '@stamhoofd/common-networking';
import { Server } from '@stamhoofd/common-networking';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { Version } from '@stamhoofd/structures';

import { getNetworkingConfiguration } from './NetworkingConfiguration';
import { waitForNetworkOnline } from './utility/waitForNetworkOnline';

/** Waits for a timer in milliseconds without blocking the event loop. */
export function sleep(ms: number) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Applies Stamhoofd's transport middleware to the API and renderer servers. Both servers
 * use the `X-Version` response header to select a decoding version when it is available.
 */
export class NetworkManagerStatic implements RequestMiddleware {
    /** Shared retry notification, cleared when no requests remain in the retry cycle. */
    networkErrorToast: Toast | null = null;
    /** The highest platform version advertised so far, or null until one is received. */
    platformLatestVersion: number | null = null;
    /** The last server name reported in an `X-Server` header. Responses without the header leave it unchanged. */
    serverName: string | null = null;

    /**
     * Counts requests retrying after a transport failure, including while an attempt is in flight.
     * Each request is counted once until it gets an HTTP response or stops retrying.
     */
    retryingRequestsCount = 0;

    /**
     * Creates a server for the main API without session authentication. Each access returns a fresh
     * instance, so callers can change its host or add middleware without affecting other callers.
     */
    get server() {
        const server = new Server('https://' + STAMHOOFD.domains.api);
        server.middlewares.push(this);

        server.setVersionHeaders(['X-Version']);
        return server;
    }

    /**
     * Creates a server for the renderer API without session authentication. Each access returns a
     * fresh instance with the same transport middleware as {@link server}.
     */
    get rendererServer() {
        const server = new Server('https://' + STAMHOOFD.domains.rendererApi);
        server.middlewares.push(this);

        server.setVersionHeaders(['X-Version']);
        return server;
    }

    /**
     * Sets the client API version and merges configured headers into the request. Reads the
     * headers on every attempt, so a retry can pick up changes to the locale or app metadata.
     */
    async onBeforeRequest(request: Request<any>): Promise<void> {
        request.version = Version;
        (request as any).retryCount = ((request as any).retryCount ?? 0) + 1;

        Object.assign(request.headers, await getNetworkingConfiguration().getRequestHeaders());
    }

    /**
     * Allows transport retries without a count limit while the request permits them. If the
     * browser reports being online, waits one second per attempt, up to ten seconds. Otherwise,
     * waits for the browser's `online` event or ten seconds, whichever comes first.
     * A failure on the second or later attempt shows a toast shared by all retrying requests.
     */
    async shouldRetryNetworkError(request: Request<any>, error: Error): Promise<boolean> {
        console.error('network error', error);
        if (!(request as any).isRetrying) {
            (request as any).isRetrying = true;
            this.retryingRequestsCount++;
        }

        if ((request as any).retryCount > 1 && !this.networkErrorToast) {
            this.networkErrorToast = new Toast($t('%ks'), 'spinner').setHide(null).show();
        }

        if (navigator.onLine) {
            // The browser can report being online even when the API is unreachable.
            await sleep(Math.min(((request as any).retryCount ?? 0) * 1000, 10 * 1000));
            return Promise.resolve(true);
        } else {
            await waitForNetworkOnline(10000);
            return Promise.resolve(true);
        }
    }

    /** Leaves invalid server responses, such as malformed JSON, to the caller rather than retrying. */
    async shouldRetryServerError(request: Request<any>, response: XMLHttpRequest, error: Error): Promise<boolean> {
        console.error('server error', error);
        console.error(error);
        console.error(response);
        return Promise.resolve(false);
    }

    /** Reports `client_update_required` to the host and does not request a retry of decoded API errors. */
    async shouldRetryError(request: Request<any>, response: XMLHttpRequest, error: SimpleErrors): Promise<boolean> {
        console.error('response error');
        console.error(error);

        try {
            if (error.hasCode('client_update_required')) {
                getNetworkingConfiguration().onClientUpdateRequired(error);
            }
        } catch (e) {
            console.error(e);
        }

        return Promise.resolve(false);
    }

    onFatalNetworkError(request: Request<any>, error: Error) {
        if ((request as any).isRetrying) {
            (request as any).isRetrying = false;
            this.retryingRequestsCount--;
        }

        if (this.networkErrorToast && this.retryingRequestsCount == 0) {
            this.networkErrorToast.hide();
            this.networkErrorToast = null;
        }
    }

    /**
     * Clears the request's retry state as soon as any HTTP response arrives, including an error
     * response. Reports a platform update only if the advertised version exceeds both the client
     * version and any version previously seen by this manager.
     */
    onNetworkResponse(request: Request<any>, response: XMLHttpRequest) {
        if ((request as any).isRetrying) {
            (request as any).isRetrying = false;
            this.retryingRequestsCount--;
        }

        if (this.networkErrorToast && this.retryingRequestsCount == 0) {
            this.networkErrorToast.hide();
            this.networkErrorToast = null;
        }

        const str = response.getResponseHeader('X-Platform-Latest-Version');
        if (str) {
            const latestVersion = parseInt(str);
            if (!this.platformLatestVersion || this.platformLatestVersion < latestVersion) {
                console.log('Latest platform version is ' + latestVersion);
                this.platformLatestVersion = latestVersion;

                if (this.platformLatestVersion > Version) {
                    getNetworkingConfiguration().onNewerVersion(this.platformLatestVersion);
                }
            }
        }

        const serverName = response.getResponseHeader('X-Server');
        if (serverName) {
            this.serverName = serverName;
        }
    }
}

/** Shares retry notifications and observed server details across frontend callers. */
export const NetworkManager = new NetworkManagerStatic();
