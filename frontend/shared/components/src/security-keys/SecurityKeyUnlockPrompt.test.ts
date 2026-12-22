import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { answerAsSecurityKey, createTestSecurityKey, createTestSession } from '../../tests/helpers/securityKeys.ts';
import SecurityKeyUnlockPrompt from './SecurityKeyUnlockPrompt.vue';
import { getUnlockedSecurityKey } from './unlockedSecurityKeys.ts';

enableAutoUnmount(afterEach);
const { authenticate, current } = vi.hoisted(() => ({ authenticate: vi.fn(), current: { value: null as unknown } }));
vi.mock('@simplewebauthn/browser', () => ({ startRegistration: vi.fn(), startAuthentication: authenticate }));
vi.mock('#auth/passkeyAvailability.ts', () => ({ getPasskeyDomain: () => 'example.org', getPasskeyUnavailableReason: () => null }));
vi.mock('#hooks/useContext.ts', () => ({ useContext: () => current }));

beforeEach(() => {
    authenticate.mockReset();
});

async function setup() {
    const test = createTestSession();
    current.value = test.context;
    const key = await createTestSecurityKey({ organizationId: test.context.organization!.id });
    test.authenticatedServer.request.mockResolvedValue({ data: [key.unlockData] });
    const wrapper = mount(SecurityKeyUnlockPrompt, { global: { mocks: { $t } } });
    return { ...test, key, wrapper };
}

test('shows that it waits for the key, and unlocks the session after the touch', async () => {
    const { context, key, wrapper } = await setup();
    let answer!: () => void;
    authenticate.mockImplementation(options => new Promise((resolve) => {
        answer = () => resolve(answerAsSecurityKey(key).answer(options));
    }));

    await wrapper.get('[data-testid="security-key-unlock"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-testid="security-key-unlock-waiting"]').exists()).toBe(true);

    answer();
    await flushPromises();
    expect(wrapper.find('[data-testid="security-key-unlock-waiting"]').exists()).toBe(false);
    expect(getUnlockedSecurityKey(context)?.keyId).toBe(key.id);
});

test('shows that the touch was cancelled, without an error, and can try again', async () => {
    const { context, key, wrapper } = await setup();
    authenticate.mockRejectedValueOnce(new DOMException('Cancelled', 'NotAllowedError'));

    await wrapper.get('[data-testid="security-key-unlock"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-testid="security-key-unlock-cancelled"]').exists()).toBe(true);
    expect(wrapper.find('.error-box').exists()).toBe(false);

    authenticate.mockImplementation(answerAsSecurityKey(key).answer);
    await wrapper.get('[data-testid="security-key-unlock"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-testid="security-key-unlock-cancelled"]').exists()).toBe(false);
    expect(getUnlockedSecurityKey(context)?.keyId).toBe(key.id);
});

test('shows why the key could not be unlocked', async () => {
    const { authenticatedServer, wrapper } = await setup();
    authenticatedServer.request.mockResolvedValue({ data: [] });

    await wrapper.get('[data-testid="security-key-unlock"]').trigger('click');
    await flushPromises();
    expect(authenticate).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain('Er is geen beveiligingssleutel waarmee je deze gegevens kan openen');
});
