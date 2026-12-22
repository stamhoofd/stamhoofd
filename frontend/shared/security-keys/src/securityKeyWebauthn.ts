import { SimpleError } from '@stamhoofd/common-errors';
import { decodeBase64Url } from '@stamhoofd/encryption';
import { getPasskeyDomain, getPasskeyUnavailableReason } from '@stamhoofd/frontend-application/passkeyAvailability.ts';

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
 * Safari 26.4 can give the output of a hardware key without decrypting it
 * (https://bugs.webkit.org/show_bug.cgi?id=311099). A key pair made with that output could not be opened
 * in another browser, or after an update of Safari.
 */
export function assertCorrectHardwareKeyOutput() {
    const version = / Version\/(\d{1,3})\.(\d{1,3})(?:\.\d+)*(?: Mobile\/\w+)? Safari\//.exec(navigator.userAgent);
    if (!version) {
        return;
    }
    const [major, minor] = [Number(version[1]), Number(version[2])];
    if (major < 26 || (major === 26 && minor < 5)) {
        throw new SimpleError({
            code: 'security_key_outdated_browser',
            message: 'This version of Safari can give a wrong PRF output for a hardware key',
            human: $t('Deze versie van Safari werkt niet goed samen met een hardware key. Werk Safari bij of gebruik een andere browser.'),
        });
    }
}

const FOCUS_TIMEOUT = 2000;
const FOCUS_INTERVAL = 25;

/**
 * Wait until the page has the focus. Safari refuses a touch without it, and its own window of the
 * previous touch still has the focus right after that touch. Gives up without an error: the browser
 * decides whether it allows the touch.
 */
export async function waitForFocus() {
    const deadline = Date.now() + FOCUS_TIMEOUT;
    while (!document.hasFocus() && Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, FOCUS_INTERVAL));
    }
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
 * The input of the PRF extension that asks the output of any of `keys` in one touch.
 *
 * Asks with `eval` whenever the keys share their salt, as all new keys do: see PRF_SALT.
 */
export function getPrfInput(keys: { credentialId: string; prfSalt: string }[]) {
    if (new Set(keys.map(key => key.prfSalt)).size === 1) {
        return { eval: { first: decodeBase64Url(keys[0].prfSalt) } };
    }
    return { evalByCredential: Object.fromEntries(keys.map(key => [key.credentialId, { first: decodeBase64Url(key.prfSalt) }])) };
}

function isByteArray(value: unknown): value is number[] {
    return Array.isArray(value) && value.length > 0 && value.every(byte => Number.isInteger(byte) && byte >= 0 && byte <= 255);
}

/**
 * The 32 bytes of the PRF extension, or null when the response has none. Wiping the returned bytes
 * leaves none in the response: they are a view on its memory, or its array is already wiped.
 */
export function getPrfSecret(results: unknown): Uint8Array<ArrayBuffer> | null {
    const first = (results as PrfResults).prf?.results?.first;
    if (first instanceof ArrayBuffer) {
        return new Uint8Array(first);
    }
    if (ArrayBuffer.isView(first)) {
        return new Uint8Array(first.buffer as ArrayBuffer, first.byteOffset, first.byteLength);
    }
    if (isByteArray(first)) {
        // The browser extension of 1Password answers with a plain array instead of a BufferSource
        const bytes = Uint8Array.from(first);
        first.fill(0);
        return bytes;
    }
    return null;
}
