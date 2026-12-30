import { EncryptedItemKeys } from '@stamhoofd/structures';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { defineComponent, nextTick, shallowRef } from 'vue';
import { answerAsSecurityKey, createTestSecurityKey, createTestSession, encryptTestItem } from '../tests/securityKeys.ts';
import { useDecryptedItem } from './useDecryptedItem.ts';

enableAutoUnmount(afterEach);
const { authenticate, current } = vi.hoisted(() => ({ authenticate: vi.fn(), current: { value: null as unknown } }));
vi.mock('@simplewebauthn/browser', () => ({ startRegistration: vi.fn(), startAuthentication: authenticate }));
vi.mock('@stamhoofd/frontend-application/passkeyAvailability.ts', () => ({ getPasskeyDomain: () => 'example.org', getPasskeyUnavailableReason: () => null }));
vi.mock('@stamhoofd/frontend-session/useContext.ts', () => ({ useContext: () => current }));

beforeEach(() => {
    authenticate.mockReset();
});

async function setup() {
    const { context, authenticatedServer } = createTestSession();
    current.value = context;
    const organizationId = context.organization!.id;
    const key = await createTestSecurityKey({ organizationId });
    authenticatedServer.request.mockResolvedValue({ data: [key.unlockData] });
    authenticate.mockImplementation(answerAsSecurityKey(key).answer);

    const encrypt = (text: string) => encryptTestItem({ organizationId, keys: [key], data: new TextEncoder().encode(text) });
    const encrypted = shallowRef(await encrypt('eerste'));
    let result!: ReturnType<typeof useDecryptedItem>;
    mount(defineComponent({
        setup() {
            result = useDecryptedItem(encrypted);
            return () => null;
        },
    }));
    const text = () => result.data.value && new TextDecoder().decode(result.data.value);
    return { encrypt, encrypted, result, text };
}

test('stays closed until the user unlocks, and opens the next item without another touch', async () => {
    const { encrypt, encrypted, result, text } = await setup();
    await nextTick();
    expect(text()).toBeNull();
    expect(authenticate).not.toHaveBeenCalled();

    await result.unlock();
    await vi.waitFor(() => expect(text()).toBe('eerste'));

    encrypted.value = await encrypt('tweede');
    await nextTick();
    // Never show the previous item for the next one
    expect(text()).not.toBe('eerste');
    await vi.waitFor(() => expect(text()).toBe('tweede'));
    expect(authenticate).toHaveBeenCalledOnce();
});

test('gives the error of an item that does not open', async () => {
    const { encrypted, result, text } = await setup();
    const { item, ciphertext } = encrypted.value;
    encrypted.value = { item: EncryptedItemKeys.create({ ...item, wrappedKeys: [] }), ciphertext };
    await result.unlock();
    await vi.waitFor(() => expect(result.error.value).toMatchObject({ code: 'security_key_cannot_open_item' }));
    expect(text()).toBeNull();
});
