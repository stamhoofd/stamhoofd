import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Organization, Platform, PrivateWebshop, UserWithMembers, WebshopPreview } from '@stamhoofd/structures';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { nextTick, ref, shallowRef } from 'vue';
import { WebshopSettingsKeys } from '../repositories/WebshopSettingsStore';
import { WebshopManager } from '../WebshopManager';
import { loadStatisticsOrders } from './loadStatisticsOrders';
import { useComparedWebshop } from './useComparedWebshop';

vi.mock('./loadStatisticsOrders', async importOriginal => ({ ...await importOriginal<object>(), loadStatisticsOrders: vi.fn() }));

afterEach(() => {
    vi.restoreAllMocks();
});

test('[Regression] closes the database of a webshop whose access is gone', async () => {
    vi.spyOn(WebshopManager.prototype, 'loadWebshop').mockResolvedValue(PrivateWebshop.create({}));
    vi.mocked(loadStatisticsOrders).mockImplementation(async (manager) => {
        // Such as when the server refuses the download
        const error = manager.orderAccessError();
        await manager.settings.get(WebshopSettingsKeys.TicketsChangeToken);
        await manager.rememberOrderDenial(manager.syncSignal, error);
        throw error;
    });
    const context = new SessionContext(Organization.create({}), Platform.create({}));
    context.user = UserWithMembers.create({ email: 'manager@example.com' });
    const preview = WebshopPreview.create({ id: crypto.randomUUID() });
    const comparedId = ref<string | null>(null);
    const onFailed = vi.fn();
    render({
        setup() {
            useComparedWebshop(shallowRef([preview]), comparedId, onFailed);
            return () => null;
        },
    }, { global: { provide: { $context: context } } });
    comparedId.value = preview.id;
    await expect.poll(() => onFailed.mock.calls.length).toBe(1);
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(onFailed).toHaveBeenCalledOnce();
    // Waits for connections that are still open
    const blocked = await new Promise<boolean>((resolve) => {
        const request = window.indexedDB.deleteDatabase('webshop-' + preview.id);
        request.onsuccess = () => resolve(false);
        request.onblocked = () => resolve(true);
    });
    expect(blocked).toBe(false);
});

test('[Regression] a webshop that is not compared with anymore does not come back when it is loaded', async () => {
    vi.spyOn(WebshopManager.prototype, 'loadWebshop').mockResolvedValue(PrivateWebshop.create({}));
    let finish!: () => void;
    const load = vi.mocked(loadStatisticsOrders).mockReturnValue(new Promise(resolve => finish = () => resolve({ syncError: null, version: '' })));
    const preview = WebshopPreview.create({ id: crypto.randomUUID() });
    const comparedId = ref<string | null>(null);
    let compared!: ReturnType<typeof useComparedWebshop>['compared'];
    render({
        setup() {
            compared = useComparedWebshop(shallowRef([preview]), comparedId, () => {}).compared;
            return () => null;
        },
    }, { global: { provide: { $context: new SessionContext(Organization.create({}), Platform.create({})) } } });
    comparedId.value = preview.id;
    await expect.poll(() => load.mock.calls.length).toBe(1);
    comparedId.value = null;
    await nextTick();
    finish();
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(compared.value).toBeNull();
});
