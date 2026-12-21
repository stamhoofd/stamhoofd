import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { OrderData, Organization, Platform, PrivateOrder, PrivateWebshop, WebshopPreview } from '@stamhoofd/structures';
import { expect, onTestFinished, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { WebshopManager } from '../WebshopManager';
import { OrdersStore } from '../repositories/WebshopOrdersRepo';
import EditOrderView from './EditOrderView.vue';

test('closes the editor after a stock refresh fails following a successful creation', async () => {
    const context = new SessionContext(Organization.create({}), Platform.create({}));
    const preview = WebshopPreview.create({ id: crypto.randomUUID() });
    const manager = new WebshopManager(context, preview);
    manager.webshop = PrivateWebshop.create({ id: preview.id });
    const validate = vi.spyOn(OrderData.prototype, 'validate').mockImplementation(() => {});
    onTestFinished(() => validate.mockRestore());
    const submit = vi.spyOn(manager.orders, 'putPatches').mockResolvedValue([PrivateOrder.create({ number: 17 })]);
    const refresh = vi.spyOn(manager, 'loadWebshop').mockRejectedValue(new Error('Stock unavailable'));
    const dismiss = vi.fn().mockResolvedValue(undefined);
    render(EditOrderView, {
        props: { webshopManager: manager, mode: 'comments' },
        global: {
            provide: { $context: context, reactive_navigation_dismiss: dismiss },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
            stubs: { SaveView: { template: '<div><slot /><button :disabled="$attrs.disabled" @click="$emit(\'save\')">Opslaan</button></div>' } },
        },
    });
    await page.getByRole('textbox').fill('Afhalen om 14 uur');
    await page.getByRole('button', { name: 'Opslaan' }).click();
    await expect.poll(() => refresh.mock.calls.length).toBe(1);
    await expect.poll(() => dismiss.mock.calls.length).toBe(1);
    expect(submit).toHaveBeenCalledOnce();
    expect(submit.mock.calls[0][0].getPuts()).toHaveLength(1);
});

test.each([true, false])('distinguishes a failed local refresh from a rejected order edit (saved: %s)', async (saved) => {
    const context = new SessionContext(Organization.create({}), Platform.create({}));
    const preview = WebshopPreview.create({ id: crypto.randomUUID() });
    const manager = new WebshopManager(context, preview);
    manager.webshop = PrivateWebshop.create({ id: preview.id });
    const initialOrder = PrivateOrder.create({ id: 'a', webshopId: preview.id, number: 17 });
    const store = new OrdersStore({ database: manager.database });
    await store.putAll([initialOrder]);
    const validate = vi.spyOn(OrderData.prototype, 'validate').mockImplementation(() => {});
    const submit = vi.spyOn(manager.orders.apiClient, 'putPatches');
    if (saved) {
        submit.mockResolvedValue([initialOrder.clone()]);
    } else {
        submit.mockRejectedValue(new Error('Rejected'));
    }
    vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValue(initialOrder.clone());
    vi.spyOn(manager, 'loadWebshop').mockResolvedValue(manager.webshop);
    vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
    const write = vi.spyOn(OrdersStore.prototype, 'putAll').mockRejectedValue(new DOMException('Full', 'QuotaExceededError'));
    const toasts: Toast[] = [];
    Toast.addListener(toasts, toast => toasts.push(toast));
    onTestFinished(async () => {
        Toast.removeListener(toasts);
        write.mockRestore();
        validate.mockRestore();
        const key = manager.database.databaseName + ':payment-refresh:a';
        await Storage.keyValue.removeItem(key);
        await Storage.keyValue.removeItem(key + ':recovered');
        await manager.database.delete();
    });
    const dismiss = vi.fn().mockResolvedValue(undefined);
    render(EditOrderView, {
        props: { webshopManager: manager, initialOrder, mode: 'comments' },
        global: {
            provide: { $context: context, reactive_navigation_dismiss: dismiss },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
            stubs: { SaveView: { template: '<div><slot /><button :disabled="$attrs.disabled" @click="$emit(\'save\')">Opslaan</button></div>' } },
        },
    });
    await page.getByRole('textbox').fill('Afhalen om 14 uur');
    const save = page.getByRole('button', { name: 'Opslaan' });
    await save.click();
    await expect.poll(() => submit.mock.calls.length).toBe(1);
    expect(submit.mock.calls[0][0].getPatches()).toHaveLength(1);
    if (saved) {
        await expect.poll(() => dismiss.mock.calls.length).toBe(1);
        expect(toasts.at(-1)?.icon).toBe('warning yellow');
        await expect(manager.orders.get(initialOrder.id)).rejects.toMatchObject({ code: 'loading_failed' });
    } else {
        await expect.element(save).toBeEnabled();
        expect(dismiss).not.toHaveBeenCalled();
        expect(write).not.toHaveBeenCalled();
    }
});
