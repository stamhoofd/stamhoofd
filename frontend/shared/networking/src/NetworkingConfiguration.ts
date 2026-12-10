import type { SimpleErrors } from '@stamhoofd/common-errors';

/** Host hooks for current request metadata and presentation of platform updates. */
export type NetworkingConfiguration = {
    /** Supplies current headers for each attempt. Returned keys overwrite matching request headers. */
    getRequestHeaders(): Promise<Record<string, string>>;
    /** Handles a decoded `client_update_required` API error, for example by prompting a reload. */
    onClientUpdateRequired(error: SimpleErrors): void;
    /** Handles an advertised platform version newer than the client and any version already observed. */
    onNewerVersion(version: number): void;
};

let configuration: NetworkingConfiguration | undefined;

/**
 * Installs the host callbacks before the first request. Calling this again replaces the full
 * configuration; existing servers use the new callbacks the next time they look them up.
 */
export function configureNetworking(callbacks: NetworkingConfiguration) {
    configuration = callbacks;
}

/**
 * Returns the currently installed host callbacks.
 *
 * @throws Error if {@link configureNetworking} has not been called.
 */
export function getNetworkingConfiguration(): NetworkingConfiguration {
    if (!configuration) {
        throw new Error('Configure networking before making requests');
    }
    return configuration;
}
