import { SimpleError } from '@stamhoofd/common-errors';
import { decryptItem, encryptItem, unlockPrivateKey } from '@stamhoofd/encryption';
import { ApproveEncryptionKeyRequest, EncryptionKey, EncryptionKeyChallengeResponse, EncryptionKeyWrap } from '@stamhoofd/structures';
import { beforeEach, expect, test, vi } from 'vitest';
import type { TestSecurityKey } from '../tests/securityKeys.ts';
import { answerAsSecurityKey, createTestSecurityKey, createTestSession } from '../tests/securityKeys.ts';
import { approveSecurityKey } from './approveSecurityKey.ts';

const { authenticate } = vi.hoisted(() => ({ authenticate: vi.fn() }));
vi.mock('@simplewebauthn/browser', () => ({ startRegistration: vi.fn(), startAuthentication: authenticate }));
vi.mock('@stamhoofd/frontend-application/passkeyAvailability.ts', () => ({ getPasskeyDomain: () => 'example.org', getPasskeyUnavailableReason: () => null }));

beforeEach(() => {
    authenticate.mockReset();
});

async function createItem(organizationId: string, key: TestSecurityKey, text: string) {
    const dataId = crypto.randomUUID();
    const { ciphertext, wrappedKeys } = await encryptItem({
        data: new TextEncoder().encode(text),
        organizationId,
        dataId,
        recipients: [{ keyId: key.id, algorithm: key.publicKey.algorithm, publicKey: key.publicKey.publicKey }],
    });
    return { dataId, organizationId, ciphertext, wrap: EncryptionKeyWrap.create({ dataId, algorithm: wrappedKeys[0].algorithm, wrappedKey: wrappedKeys[0].wrappedKey }) };
}

async function setup() {
    const { context, authenticatedServer } = createTestSession();
    const organizationId = context.organization!.id;
    const active = await createTestSecurityKey({ organizationId });
    const pending = await createTestSecurityKey({ organizationId });
    const key = EncryptionKey.create({ ...pending.publicKey, name: 'Reserve' });
    const items = [await createItem(organizationId, active, 'een')];
    const approvals: ApproveEncryptionKeyRequest[] = [];
    const onApprove = vi.fn(() => EncryptionKey.create({ ...key, approvedAt: new Date(), approvedByKeyId: active.id }));

    authenticatedServer.request.mockImplementation((request: { path: string; body?: unknown }) => {
        switch (request.path) {
            case '/encryption-keys/challenge': return Promise.resolve({ data: EncryptionKeyChallengeResponse.create({ challenge: 'van-de-server' }) });
            case '/encryption-keys/unlock-data': return Promise.resolve({ data: [active.unlockData] });
            case `/encryption-keys/${active.id}/wraps`: return Promise.resolve({ data: items.map(item => item.wrap) });
            case `/encryption-keys/${pending.id}/approve`:
                approvals.push(request.body as ApproveEncryptionKeyRequest);
                return new Promise(resolve => resolve({ data: onApprove() }));
            default: throw new Error('Unexpected request ' + request.path);
        }
    });
    authenticate.mockImplementation(async (options) => {
        const answer = await answerAsSecurityKey(active).answer(options);
        return { ...answer, response: { clientDataJSON: 'client', authenticatorData: 'authenticator', signature: 'signature' } };
    });

    const run = () => approveSecurityKey({ context, owner: {}, key, runFresh: action => action() });
    return { organizationId, active, pending, items, approvals, onApprove, run, requests: authenticatedServer.request };
}

async function read(item: Awaited<ReturnType<typeof createItem>>, key: TestSecurityKey, body: ApproveEncryptionKeyRequest) {
    const { id, algorithm, publicKey, encryptedPrivateKey } = key.unlockData;
    const wrap = body.wraps.find(wrap => wrap.dataId === item.dataId)!;
    const data = await decryptItem({
        ...item,
        wrappedKey: { keyId: id, algorithm: wrap.algorithm, wrappedKey: wrap.wrappedKey },
        privateKey: await unlockPrivateKey({ keyId: id, algorithm, publicKey, encryptedPrivateKey }, key.prfSecret.slice()),
    });
    return new TextDecoder().decode(data);
}

test('signs the challenge of the server and makes all data readable for the pending key', async () => {
    const { active, pending, items, approvals, run } = await setup();
    const approved = await run();
    expect(approved?.isPending).toBe(false);

    expect(authenticate).toHaveBeenCalledTimes(1);
    expect(authenticate.mock.calls[0][0].optionsJSON).toMatchObject({ challenge: 'van-de-server', userVerification: 'required' });
    expect(approvals).toHaveLength(1);
    expect(approvals[0]).toBeInstanceOf(ApproveEncryptionKeyRequest);
    expect(approvals[0].approvedByKeyId).toBe(active.id);
    expect(approvals[0].response).toMatchObject({ id: active.unlockData.credentialId, response: { clientDataJSON: 'client', authenticatorData: 'authenticator', signature: 'signature' } });
    expect(await read(items[0], pending, approvals[0])).toBe('een');
});

test('wraps again without another touch when data was added in the meantime', async () => {
    const { organizationId, active, pending, items, approvals, onApprove, run } = await setup();
    const added = await createItem(organizationId, active, 'twee');
    onApprove.mockImplementationOnce(() => {
        items.push(added);
        throw new SimpleError({ code: 'encrypted_data_changed', message: 'Changed' });
    });

    expect((await run())?.isPending).toBe(false);
    expect(authenticate).toHaveBeenCalledTimes(1);
    expect(approvals).toHaveLength(2);
    expect(await read(added, pending, approvals[1])).toBe('twee');
});

test('does not try again after another error', async () => {
    const { approvals, onApprove, run } = await setup();
    onApprove.mockImplementation(() => {
        throw new SimpleError({ code: 'invalid_encryption_key_proof', message: 'Refused' });
    });
    await expect(run()).rejects.toMatchObject({ code: 'invalid_encryption_key_proof' });
    expect(approvals).toHaveLength(1);
});

test('approves nothing when the user cancels the touch', async () => {
    const { approvals, run } = await setup();
    authenticate.mockRejectedValue(new DOMException('Cancelled', 'NotAllowedError'));
    await expect(run()).resolves.toBeNull();
    expect(approvals).toHaveLength(0);
});
