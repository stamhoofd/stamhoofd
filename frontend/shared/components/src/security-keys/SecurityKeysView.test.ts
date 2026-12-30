import { SimpleError } from '@stamhoofd/common-errors';
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, expect, test, vi } from 'vitest';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import SecurityKeysView from './SecurityKeysView.vue';

enableAutoUnmount(afterEach);
const request = vi.hoisted(() => vi.fn());
const approve = vi.hoisted(() => vi.fn());
vi.mock('@stamhoofd/frontend-security-keys/useApproveSecurityKey.ts', () => ({ useApproveSecurityKey: () => approve }));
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

const user = { name: 'Test Admin' };
const activeKey = { id: '1', name: 'Laptop', createdAt: new Date(), createdBy: user, isPending: false };
const pendingKey = { id: '2', name: 'Phone', createdAt: new Date(), createdBy: user, isPending: true };

async function mountWithKeys(keys: unknown[]) {
    request.mockResolvedValueOnce({ data: keys });
    const wrapper = mount(SecurityKeysView, { global: { mocks: { $t } } });
    await flushPromises();
    return wrapper;
}

test('advises a second key while there is only one', async () => {
    expect((await mountWithKeys([activeKey])).find('[data-testid="single-security-key"]').exists()).toBe(true);
    expect((await mountWithKeys([activeKey, { ...activeKey, id: '3' }])).find('[data-testid="single-security-key"]').exists()).toBe(false);
});

test('approves a pending key after a confirmation that names who added it', async () => {
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
    approve.mockResolvedValueOnce({ ...pendingKey, isPending: false });
    const wrapper = await mountWithKeys([activeKey, pendingKey]);
    expect(wrapper.find('[data-testid="pending-security-keys"]').exists()).toBe(true);
    expect(wrapper.findAll('[data-testid="approve-security-key"]')).toHaveLength(1);

    await wrapper.get('[data-testid="approve-security-key"]').trigger('click');
    await flushPromises();
    expect(confirm.mock.calls[0][0].title).toContain('Phone');
    expect(confirm.mock.calls[0][0].description).toContain('Test Admin');
    expect(approve).toHaveBeenCalledWith(expect.objectContaining({ id: '2' }));
    expect(wrapper.find('[data-pending="true"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="pending-security-keys"]').exists()).toBe(false);
});

test('keeps the key pending when the confirmation or the touch is cancelled', async () => {
    approve.mockReset().mockResolvedValue(null);
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(false);
    const wrapper = await mountWithKeys([activeKey, pendingKey]);
    await wrapper.get('[data-testid="approve-security-key"]').trigger('click');
    await flushPromises();
    expect(approve).not.toHaveBeenCalled();

    confirm.mockResolvedValue(true);
    await wrapper.get('[data-testid="approve-security-key"]').trigger('click');
    await flushPromises();
    expect(approve).toHaveBeenCalledTimes(1);
    expect(wrapper.find('[data-pending="true"]').exists()).toBe(true);
});

test('shows why a key could not be approved, without hiding the keys', async () => {
    vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
    approve.mockReset().mockRejectedValue(new SimpleError({ code: 'encryption_key_cannot_approve', message: 'Refused', human: 'Gebruik een andere sleutel' }));
    const wrapper = await mountWithKeys([activeKey, pendingKey]);
    await wrapper.get('[data-testid="approve-security-key"]').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('Gebruik een andere sleutel');
    expect(wrapper.findAll('[data-testid="security-key-item"]')).toHaveLength(2);
});
