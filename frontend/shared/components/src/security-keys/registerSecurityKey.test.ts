import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { expect, test, vi } from 'vitest';
import { registerSecurityKey } from './registerSecurityKey.ts';

const { register, authenticate } = vi.hoisted(() => ({ register: vi.fn(), authenticate: vi.fn() }));
vi.mock('@simplewebauthn/browser', () => ({ startRegistration: register, startAuthentication: authenticate }));
vi.mock('#auth/passkeyAvailability.ts', () => ({ getPasskeyDomain: () => 'example.org', getPasskeyUnavailableReason: () => null }));

function setup() {
    register.mockReset();
    authenticate.mockReset();
    const registrationOptions = { rp: { id: 'example.org' }, authenticatorSelection: { userVerification: 'required' } };
    const request = vi.fn().mockResolvedValueOnce({ data: { registrationOptions } }).mockResolvedValueOnce({ data: { name: 'Test' } });
    const context = { authenticatedServer: { request } } as unknown as SessionContext;
    const secondTouch = { onStart: vi.fn(), onFailed: vi.fn().mockResolvedValue(false) };
    return { request, secondTouch, add: () => registerSecurityKey({ context, name: 'Test', runFresh: action => action(), secondTouch }) };
}

test.each([true, false])('stores only the wrapped key and clears the PRF result (second touch: %s)', async (secondTouch) => {
    const { request, add } = setup();
    const first = new Uint8Array(32).fill(42);
    const result = { prf: { enabled: true, results: { first: first.buffer } } };
    register.mockResolvedValue({ id: 'test', rawId: 'test', type: 'public-key', response: { clientDataJSON: 'test', attestationObject: 'test' }, clientExtensionResults: secondTouch ? { prf: { enabled: true } } : result });
    authenticate.mockResolvedValue({ clientExtensionResults: result });
    await expect(add()).resolves.toEqual({ name: 'Test' });
    expect(first).toEqual(new Uint8Array(32));
    expect(authenticate).toHaveBeenCalledTimes(secondTouch ? 1 : 0);
    if (secondTouch) {
        const options = authenticate.mock.calls[0][0].optionsJSON;
        expect(options.userVerification).toBe('required');
        expect(options.allowCredentials[0].id).toBe('test');
        expect(options.extensions.prf.eval.first).toEqual(register.mock.calls[0][0].optionsJSON.extensions.prf.eval.first);
    }
    const { path, body } = request.mock.calls[1][0];
    expect(path).toBe('/encryption-keys');
    expect(body.encryptedPrivateKey).toBeTruthy();
    expect(body.prfSalt).toBeTruthy();
    expect(body.response).not.toHaveProperty('clientExtensionResults');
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
