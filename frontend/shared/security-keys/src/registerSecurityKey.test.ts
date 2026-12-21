import { decodeBase64Url, unlockPrivateKey } from '@stamhoofd/encryption';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { expect, test, vi } from 'vitest';
import { registerSecurityKey } from './registerSecurityKey.ts';

const { register, authenticate } = vi.hoisted(() => ({ register: vi.fn(), authenticate: vi.fn() }));
vi.mock('@simplewebauthn/browser', () => ({ startRegistration: register, startAuthentication: authenticate }));
vi.mock('@stamhoofd/frontend-application/passkeyAvailability.ts', () => ({ getPasskeyDomain: () => 'example.org', getPasskeyUnavailableReason: () => null }));

function setup() {
    register.mockReset();
    authenticate.mockReset();
    const registrationOptions = { rp: { id: 'example.org' }, user: { id: 'dXNlcg', name: 'Beveiligingssleutel Scouts', displayName: 'Beveiligingssleutel Scouts' }, authenticatorSelection: { userVerification: 'required' } };
    const request = vi.fn().mockResolvedValueOnce({ data: { registrationOptions } }).mockResolvedValueOnce({ data: { name: 'Test' } });
    const context = { authenticatedServer: { request } } as unknown as SessionContext;
    const secondTouch = { onStart: vi.fn(), onFailed: vi.fn().mockResolvedValue(false) };
    return { request, secondTouch, add: () => registerSecurityKey({ context, owner: {}, name: 'Test', runFresh: action => action(), secondTouch }) };
}

test.each([
    { name: 'without an output at creation', atCreation: null },
    { name: 'with another output at creation', atCreation: new Uint8Array(32).fill(41) },
])('the key pair is made with the output of the second touch ($name)', async ({ atCreation }) => {
    const { request, add } = setup();
    const output = new Uint8Array(32).fill(42);
    register.mockResolvedValue({ id: 'test', rawId: 'test', type: 'public-key', response: { clientDataJSON: 'test', attestationObject: 'test' }, clientExtensionResults: { prf: { enabled: true, results: atCreation ? { first: atCreation.buffer } : undefined } } });
    authenticate.mockResolvedValue({ clientExtensionResults: { prf: { results: { first: output.buffer } } } });
    await expect(add()).resolves.toEqual({ name: 'Test' });

    // Neither output stays in memory
    expect(output).toEqual(new Uint8Array(32));
    expect(atCreation ?? new Uint8Array(32)).toEqual(new Uint8Array(32));

    expect(authenticate).toHaveBeenCalledOnce();
    const options = authenticate.mock.calls[0][0].optionsJSON;
    expect(options.userVerification).toBe('required');
    expect(options.allowCredentials[0].id).toBe('test');

    const { path, body } = request.mock.calls[1][0];
    expect(path).toBe('/encryption-keys');
    expect(options.extensions.prf).toEqual({ eval: { first: decodeBase64Url(body.prfSalt) } });
    expect(body.response).not.toHaveProperty('clientExtensionResults');
    await expect(unlockPrivateKey({ keyId: 'test', algorithm: body.algorithm, publicKey: body.publicKey, encryptedPrivateKey: body.encryptedPrivateKey }, new Uint8Array(32).fill(42))).resolves.toBeTruthy();
});

test('does not save a credential without PRF support', async () => {
    const { request, add } = setup();
    register.mockResolvedValue({ clientExtensionResults: {} });
    await expect(add()).rejects.toMatchObject({ code: 'security_key_unsupported' });
    expect(request).toHaveBeenCalledTimes(1);
});

test('cancellation leaves the server unchanged', async () => {
    const { request, add } = setup();
    register.mockRejectedValue(new DOMException('Cancelled', 'NotAllowedError'));
    await expect(add()).resolves.toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
});

function registrationWithoutPrfOutput() {
    register.mockResolvedValue({ id: 'test', rawId: 'test', type: 'public-key', response: { clientDataJSON: 'test', attestationObject: 'test' }, clientExtensionResults: { prf: { enabled: true } } });
}

test('a failed second touch is retried with the same credential when the user asks', async () => {
    const { request, secondTouch, add } = setup();
    registrationWithoutPrfOutput();
    secondTouch.onFailed.mockResolvedValueOnce(true);
    authenticate
        .mockRejectedValueOnce(new DOMException('Cancelled', 'NotAllowedError'))
        .mockResolvedValueOnce({ clientExtensionResults: { prf: { results: { first: new Uint8Array(32).fill(7).buffer } } } });

    await expect(add()).resolves.toEqual({ name: 'Test' });
    expect(register).toHaveBeenCalledOnce();
    expect(authenticate).toHaveBeenCalledTimes(2);
    expect(secondTouch.onStart).toHaveBeenCalledTimes(2);
    expect(secondTouch.onFailed).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledTimes(2);
});

test('giving up after a failed second touch stores nothing and asks to forget the credential', async () => {
    const { request, secondTouch, add } = setup();
    registrationWithoutPrfOutput();
    authenticate.mockRejectedValue(new DOMException('Cancelled', 'NotAllowedError'));
    const signalUnknownCredential = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('PublicKeyCredential', { signalUnknownCredential });

    await expect(add()).resolves.toBeNull();
    expect(secondTouch.onFailed).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledTimes(1);
    expect(signalUnknownCredential).toHaveBeenCalledWith({ rpId: 'example.org', credentialId: 'test' });
    vi.unstubAllGlobals();
});

test.each([
    { name: 'the creation shows no PRF support', enabled: false, touch: null },
    { name: 'the second touch gives no output', enabled: true, touch: { prf: {} } },
    { name: 'the second touch gives an unusable output', enabled: true, touch: { prf: { results: { first: new Uint8Array(8).buffer } } } },
])('asks to forget the credential when $name', async ({ enabled, touch }) => {
    const { request, add } = setup();
    register.mockResolvedValue({ id: 'test', rawId: 'test', type: 'public-key', response: {}, clientExtensionResults: { prf: { enabled } } });
    authenticate.mockResolvedValue({ clientExtensionResults: touch });
    const signalUnknownCredential = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('PublicKeyCredential', { signalUnknownCredential });

    try {
        await expect(add()).rejects.toMatchObject({ code: 'security_key_unsupported' });
        expect(request).toHaveBeenCalledTimes(1);
        expect(signalUnknownCredential).toHaveBeenCalledWith({ rpId: 'example.org', credentialId: 'test' });
    } finally {
        vi.unstubAllGlobals();
    }
});

test('accepts an output that is a plain array of bytes, and wipes it', async () => {
    const { request, add } = setup();
    const output = Array.from({ length: 32 }, (_, index) => index + 1);
    const atCreation = Array.from({ length: 32 }, () => 9);
    register.mockResolvedValue({ id: 'test', rawId: 'test', type: 'public-key', response: { clientDataJSON: 'test', attestationObject: 'test' }, clientExtensionResults: { prf: { results: { first: atCreation } } } });
    authenticate.mockResolvedValue({ clientExtensionResults: { prf: { results: { first: output } } } });

    await expect(add()).resolves.toEqual({ name: 'Test' });
    const { body } = request.mock.calls[1][0];
    await expect(unlockPrivateKey({ keyId: 'test', algorithm: body.algorithm, publicKey: body.publicKey, encryptedPrivateKey: body.encryptedPrivateKey }, Uint8Array.from({ length: 32 }, (_, index) => index + 1))).resolves.toBeTruthy();
    expect(output.every(byte => byte === 0)).toBe(true);
    expect(atCreation.every(byte => byte === 0)).toBe(true);
});

test('waits with the second touch until the page has the focus again', async () => {
    const { secondTouch, add } = setup();
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    // Safari refuses a touch while its own window of the previous one still has the focus
    register.mockImplementation(async () => {
        const registration = { id: 'test', rawId: 'test', type: 'public-key', response: { clientDataJSON: 'test', attestationObject: 'test' }, clientExtensionResults: { prf: { enabled: true } } };
        hasFocus.mockReturnValue(false);
        setTimeout(() => hasFocus.mockReturnValue(true), 200);
        return registration;
    });
    authenticate.mockImplementation(async () => {
        if (!document.hasFocus()) {
            throw new DOMException('The document is not focused', 'NotAllowedError');
        }
        return { clientExtensionResults: { prf: { results: { first: new Uint8Array(32).fill(7).buffer } } } };
    });

    try {
        await expect(add()).resolves.toEqual({ name: 'Test' });
        expect(authenticate).toHaveBeenCalledOnce();
        expect(secondTouch.onFailed).not.toHaveBeenCalled();
    } finally {
        hasFocus.mockRestore();
    }
});

test('every credential gets its own name, also when the same key is added again', async () => {
    const users: { id: string; name: string; displayName: string }[] = [];
    for (let attempt = 0; attempt < 2; attempt++) {
        const { add } = setup();
        register.mockRejectedValue(new DOMException('Cancelled', 'NotAllowedError'));
        await add();
        users.push(register.mock.calls[0][0].optionsJSON.user);
    }

    for (const user of users) {
        expect(user.id).toBe('dXNlcg');
        expect(user.name).toMatch(/^Beveiligingssleutel Scouts – Test \([A-Z2-9]{4}\)$/);
        expect(user.displayName).toBe(user.name);
    }
    expect(users[0].name).not.toBe(users[1].name);
});

test.each([
    { attachment: 'platform', waits: true },
    { attachment: 'cross-platform', waits: false },
])('only gives a password manager time to save the new passkey ($attachment)', async ({ attachment, waits }) => {
    const { secondTouch, add } = setup();
    let createdAt = 0;
    register.mockImplementation(async () => {
        createdAt = Date.now();
        return { id: 'test', rawId: 'test', type: 'public-key', response: { clientDataJSON: 'test', attestationObject: 'test' }, clientExtensionResults: { prf: { enabled: true } }, authenticatorAttachment: attachment };
    });
    let waited = 0;
    authenticate.mockImplementation(async () => {
        waited = Date.now() - createdAt;
        return { clientExtensionResults: { prf: { results: { first: new Uint8Array(32).fill(7).buffer } } } };
    });

    await expect(add()).resolves.toEqual({ name: 'Test' });
    expect(secondTouch.onStart).toHaveBeenCalledOnce();
    expect(waited >= 1900).toBe(waits);
});

const macSafari = (version: string) => `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${version} Safari/605.1.15`;

test.each([
    { name: 'a hardware key in Safari 26.4', userAgent: macSafari('26.4'), attachment: 'cross-platform', refused: true },
    { name: 'a hardware key in Safari 26.4.1', userAgent: macSafari('26.4.1'), attachment: 'cross-platform', refused: true },
    { name: 'a hardware key in Safari 26.5', userAgent: macSafari('26.5'), attachment: 'cross-platform', refused: false },
    { name: 'a hardware key in Safari 27.3.1', userAgent: macSafari('27.3.1'), attachment: 'cross-platform', refused: false },
    { name: 'a hardware key in Safari 26.4 on an iPhone', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.4 Mobile/15E148 Safari/604.1', attachment: 'cross-platform', refused: true },
    { name: 'a passkey in Safari 26.4', userAgent: macSafari('26.4'), attachment: 'platform', refused: false },
    { name: 'a hardware key in Chrome', userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36', attachment: 'cross-platform', refused: false },
])('$name: refused is $refused', async ({ userAgent, attachment, refused }) => {
    const { request, add } = setup();
    const spy = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);
    register.mockResolvedValue({ id: 'test', rawId: 'test', type: 'public-key', response: { clientDataJSON: 'test', attestationObject: 'test' }, clientExtensionResults: { prf: { enabled: true } }, authenticatorAttachment: attachment });
    authenticate.mockResolvedValue({ clientExtensionResults: { prf: { results: { first: new Uint8Array(32).fill(7).buffer } } } });

    try {
        if (refused) {
            await expect(add()).rejects.toMatchObject({ code: 'security_key_outdated_browser' });
            expect(authenticate).not.toHaveBeenCalled();
            expect(request).toHaveBeenCalledTimes(1);
        } else {
            await expect(add()).resolves.toEqual({ name: 'Test' });
        }
    } finally {
        spy.mockRestore();
    }
});
