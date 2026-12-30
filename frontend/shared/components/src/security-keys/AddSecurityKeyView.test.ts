import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, expect, test, vi } from 'vitest';
import AddSecurityKeyView from './AddSecurityKeyView.vue';

enableAutoUnmount(afterEach);
const { register, authenticate } = vi.hoisted(() => ({ register: vi.fn(), authenticate: vi.fn() }));
vi.mock('@simplewebauthn/browser', () => ({ startRegistration: register, startAuthentication: authenticate }));
vi.mock('@stamhoofd/frontend-application/passkeyAvailability.ts', () => ({ getPasskeyDomain: () => 'example.org', getPasskeyUnavailableReason: () => null }));

test('validates the name before requesting a challenge and allows retry after cancellation', async () => {
    const onAdded = vi.fn();
    const request = vi.fn().mockResolvedValue({ data: { registrationOptions: { rp: { id: 'example.org' }, user: { name: 'Beveiligingssleutel Scouts' } } } });
    const wrapper = mount(AddSecurityKeyView, {
        props: { onAdded },
        global: {
            mocks: { $t },
            provide: { $context: { authenticatedServer: { request } } },
        },
    });
    const submit = wrapper.get('[data-testid="add-security-key-submit"]');
    await submit.trigger('click');
    await flushPromises();
    expect(request).not.toHaveBeenCalled();
    await wrapper.get('input').setValue('Laptop');
    register.mockRejectedValue(new DOMException('Cancelled', 'NotAllowedError'));
    await submit.trigger('click');
    await flushPromises();
    expect(register).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledTimes(1);
    expect(onAdded).not.toHaveBeenCalled();
    await submit.trigger('click');
    await flushPromises();
    expect(register).toHaveBeenCalledTimes(2);
});

function mountWithSecondTouch(request: ReturnType<typeof vi.fn>) {
    register.mockReset();
    authenticate.mockReset();
    // Like a hardware key: no PRF output until the credential is used
    register.mockResolvedValue({ id: 'test', rawId: 'test', type: 'public-key', response: { clientDataJSON: 'test', attestationObject: 'test' }, clientExtensionResults: { prf: { enabled: true } } });
    authenticate.mockRejectedValueOnce(new DOMException('Cancelled', 'NotAllowedError'));
    return mount(AddSecurityKeyView, {
        props: { onAdded: vi.fn() },
        global: {
            mocks: { $t },
            provide: { $context: { authenticatedServer: { request } } },
        },
    });
}

test('a failed second touch shows what happened and retries with the same credential', async () => {
    const request = vi.fn()
        .mockResolvedValueOnce({ data: { registrationOptions: { rp: { id: 'example.org' }, user: { name: 'Beveiligingssleutel Scouts' } } } })
        .mockResolvedValueOnce({ data: { name: 'YubiKey' } });
    const wrapper = mountWithSecondTouch(request);
    await wrapper.get('input').setValue('YubiKey');
    await wrapper.get('[data-testid="add-security-key-submit"]').trigger('click');
    await flushPromises();

    expect(wrapper.find('[data-testid="security-key-second-touch-failed"]').exists()).toBe(true);
    expect(request).toHaveBeenCalledTimes(1);

    authenticate.mockResolvedValueOnce({ clientExtensionResults: { prf: { results: { first: new Uint8Array(32).fill(7).buffer } } } });
    await wrapper.get('[data-testid="security-key-second-touch-retry"]').trigger('click');
    // Creates a real key pair, which takes longer than a tick
    await vi.waitFor(() => expect(wrapper.props('onAdded')).toHaveBeenCalledWith({ name: 'YubiKey' }));
    expect(register).toHaveBeenCalledOnce();
    expect(authenticate).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenCalledTimes(2);
});

test('giving up after a failed second touch returns to the form without adding the key', async () => {
    const request = vi.fn().mockResolvedValueOnce({ data: { registrationOptions: { rp: { id: 'example.org' }, user: { name: 'Beveiligingssleutel Scouts' } } } });
    const wrapper = mountWithSecondTouch(request);
    await wrapper.get('input').setValue('YubiKey');
    await wrapper.get('[data-testid="add-security-key-submit"]').trigger('click');
    await flushPromises();

    await wrapper.get('[data-testid="security-key-second-touch-cancel"]').trigger('click');
    // First asks the real browser to forget the credential, which takes longer than a tick
    await vi.waitFor(() => expect(wrapper.find('[data-testid="security-key-second-touch-failed"]').exists()).toBe(false));
    expect(wrapper.get<HTMLInputElement>('input').element.value).toBe('YubiKey');
    expect(request).toHaveBeenCalledTimes(1);
    expect(wrapper.props('onAdded')).not.toHaveBeenCalled();
});
