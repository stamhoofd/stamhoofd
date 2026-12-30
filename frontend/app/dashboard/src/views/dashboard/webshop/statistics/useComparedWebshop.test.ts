import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Organization, Platform, PrivateWebshop, WebshopPreview } from '@stamhoofd/structures';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { nextTick, ref, shallowRef } from 'vue';
import { WebshopManager } from '../WebshopManager';
import { loadStatisticsOrders } from './loadStatisticsOrders';
import { useComparedWebshop } from './useComparedWebshop';

vi.mock('./loadStatisticsOrders', async importOriginal => ({ ...await importOriginal<object>(), loadStatisticsOrders: vi.fn() }));

afterEach(() => {
    vi.restoreAllMocks();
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
