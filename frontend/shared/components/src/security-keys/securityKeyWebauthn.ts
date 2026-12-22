import { SimpleError } from '@stamhoofd/common-errors';

import { getPasskeyDomain, getPasskeyUnavailableReason } from '#auth/passkeyAvailability.ts';

/**
 * The part of the WebAuthn PRF extension that the types of the WebAuthn library do not know.
 */
export type PrfResults = { prf?: { enabled?: boolean; results?: { first?: unknown } } };

export function unsupportedError() {
    return new SimpleError({
        code: 'security_key_unsupported',
        message: 'The authenticator or the browser does not support the WebAuthn PRF extension',
        human: $t('Deze sleutel of browser kan niet versleutelen. Gebruik een recente versie van Chrome, Safari of Edge, of probeer een andere hardware key of passkey.'),
    });
}

/**
 * Whether the user cancelled the ceremony, it timed out or the browser refused the interaction.
 */
export function isCancelled(error: unknown) {
    return error instanceof Error && error.name === 'NotAllowedError';
}

/**
 * @param wrongDomainMessage Shown when this page is served from a domain the security keys do not
 * belong to. `{domain}` is replaced by the domain where they can be used.
 */
export function assertCanUseSecurityKeys(wrongDomainMessage: (domain: string) => string) {
    const reason = getPasskeyUnavailableReason();
    if (reason === 'unsupported') {
        throw unsupportedError();
    }
    if (reason === 'domain') {
        throw new SimpleError({
            code: 'security_key_wrong_domain',
            message: 'Security keys cannot be used on this domain',
            human: wrongDomainMessage(getPasskeyDomain()),
        });
    }
}

/**
 * The 32 bytes of the PRF extension, or null when the response has none. A view on the memory of
 * the response, so wiping it also wipes the response.
 */
export function getPrfOutput(results: unknown): Uint8Array<ArrayBuffer> | null {
    const first = (results as PrfResults).prf?.results?.first;
    if (first instanceof ArrayBuffer) {
        return new Uint8Array(first);
    }
    if (ArrayBuffer.isView(first)) {
        return new Uint8Array(first.buffer as ArrayBuffer, first.byteOffset, first.byteLength);
    }
    return null;
}
