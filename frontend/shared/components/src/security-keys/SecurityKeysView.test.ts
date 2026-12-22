import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, expect, test, vi } from 'vitest';
import SecurityKeysView from './SecurityKeysView.vue';

enableAutoUnmount(afterEach);
const request = vi.hoisted(() => vi.fn());
vi.mock('#hooks/useContext.ts', () => ({ useContext: () => ({ value: { authenticatedServer: { request } } }) }));

test('shows an empty state when this level has no keys', async () => {
    request.mockResolvedValueOnce({ data: [] });
    const wrapper = mount(SecurityKeysView, { global: { mocks: { $t } } });
    await flushPromises();
    expect(wrapper.find('[data-testid="no-security-keys"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="add-security-key"]').exists()).toBe(true);
});

test('lists active and pending keys with their creators', async () => {
    const key = { createdAt: new Date(), createdBy: { name: 'Test Admin' } };
    request.mockResolvedValueOnce({ data: [{ ...key, id: '1', name: 'Laptop', isPending: false }, { ...key, id: '2', name: 'Phone', isPending: true }] });
    const wrapper = mount(SecurityKeysView, { global: { mocks: { $t } } });
    await flushPromises();
    expect(wrapper.find('[data-testid="no-security-keys"]').exists()).toBe(false);
    expect(wrapper.get('[data-pending="false"]').text()).toContain('Laptop');
    expect(wrapper.get('[data-pending="true"]').text()).toContain('Phone');
    expect(wrapper.text()).toContain('Test Admin');
});
