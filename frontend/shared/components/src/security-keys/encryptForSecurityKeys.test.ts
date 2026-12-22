import { SimpleError } from '@stamhoofd/common-errors';
import { decodeBase64Url, MAX_DATA_LENGTH } from '@stamhoofd/encryption';
import { EncryptionPublicKeys } from '@stamhoofd/structures';
import { expect, test, vi } from 'vitest';
import { createTestSecurityKey, createTestSession } from '../../tests/helpers/securityKeys.ts';
import { encryptForSecurityKeys, storeEncrypted } from './encryptForSecurityKeys.ts';

const data = new TextEncoder().encode('Fictief strafregister van Jan Peeters');

async function setup() {
    const { context, server } = createTestSession();
    const organizationId = context.organization!.id;
    const organizationKey = await createTestSecurityKey({ organizationId });
    const platformKey = await createTestSecurityKey({ organizationId: null });
    const response = EncryptionPublicKeys.create({ organizationId, keys: [organizationKey.publicKey, platformKey.publicKey] });
    server.request.mockResolvedValue({ data: response });
    return { context, server, organizationId, organizationKey, platformKey };
}

function keysChanged() {
    return new SimpleError({ code: 'encryption_keys_changed', message: 'The keys changed' });
}

test('encrypts for every public key of the level with the organization of the response', async () => {
    const { context, server, organizationId, organizationKey, platformKey } = await setup();
    const item = await encryptForSecurityKeys({ context, data });

    expect(server.request).toHaveBeenCalledOnce();
    expect(server.request.mock.calls[0][0]).toMatchObject({ method: 'GET', path: '/encryption-keys/public' });
    expect(item.organizationId).toBe(organizationId);
    expect(item.dataId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(item.wrappedKeys.map(wrap => wrap.keyId)).toEqual([organizationKey.id, platformKey.id]);
    expect(item.wrappedKeys.every(wrap => wrap.algorithm === organizationKey.publicKey.algorithm)).toBe(true);
    expect(item.ciphertext).toMatch(/^[\w-]+$/);
    expect(decodeBase64Url(item.ciphertext).byteLength).toBeGreaterThan(data.byteLength);
});

test('gives every item its own data id', async () => {
    const { context } = await setup();
    const first = await encryptForSecurityKeys({ context, data });
    const second = await encryptForSecurityKeys({ context, data });
    expect(first.dataId).not.toBe(second.dataId);
});

test('passes on that the level has no active key', async () => {
    const { context, server } = await setup();
    const error = new SimpleError({ code: 'no_active_encryption_key', message: 'No key', human: 'Er is nog geen beveiligingssleutel.' });
    server.request.mockRejectedValue(error);
    await expect(encryptForSecurityKeys({ context, data })).rejects.toBe(error);
});

test('refuses keys without a key of the level itself', async () => {
    const { context, server, platformKey } = await setup();
    server.request.mockResolvedValue({ data: EncryptionPublicKeys.create({ organizationId: context.organization!.id, keys: [platformKey.publicKey] }) });
    await expect(encryptForSecurityKeys({ context, data })).rejects.toMatchObject({ code: 'no_active_encryption_key', human: expect.stringContaining('beveiligingssleutel') });
});

test('refuses data above the size limit before asking the keys', async () => {
    const { context, server } = await setup();
    await expect(encryptForSecurityKeys({ context, data: new Uint8Array(MAX_DATA_LENGTH + 1) })).rejects.toMatchObject({ code: 'data_too_large', human: expect.stringContaining('20 MB') });
    expect(server.request).not.toHaveBeenCalled();
});

test('encrypts again from fresh public keys once when the keys changed', async () => {
    const { context, server } = await setup();
    const store = vi.fn().mockRejectedValueOnce(keysChanged()).mockResolvedValueOnce('stored');

    await expect(storeEncrypted({ context, data, store })).resolves.toBe('stored');
    expect(server.request).toHaveBeenCalledTimes(2);
    expect(store).toHaveBeenCalledTimes(2);
    expect(store.mock.calls[0][0].dataId).not.toBe(store.mock.calls[1][0].dataId);
});

test('passes on a second change of the keys in a row', async () => {
    const { context } = await setup();
    const store = vi.fn().mockRejectedValue(keysChanged());
    await expect(storeEncrypted({ context, data, store })).rejects.toMatchObject({ code: 'encryption_keys_changed' });
    expect(store).toHaveBeenCalledTimes(2);
});

test('does not retry other errors', async () => {
    const { context, server } = await setup();
    const store = vi.fn().mockRejectedValue(new SimpleError({ code: 'invalid_encrypted_item', message: 'Invalid' }));
    await expect(storeEncrypted({ context, data, store })).rejects.toMatchObject({ code: 'invalid_encrypted_item' });
    expect(store).toHaveBeenCalledOnce();
    expect(server.request).toHaveBeenCalledOnce();
});
