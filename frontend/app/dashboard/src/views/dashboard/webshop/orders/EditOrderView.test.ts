import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { OrderData, Organization, Platform, PrivateOrder, PrivateWebshop, WebshopPreview } from '@stamhoofd/structures';
import { expect, onTestFinished, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { WebshopManager } from '../WebshopManager';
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
