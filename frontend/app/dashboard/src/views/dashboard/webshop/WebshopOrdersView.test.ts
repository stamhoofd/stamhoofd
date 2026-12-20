import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { OrganizationManager } from '@stamhoofd/frontend-application/OrganizationManager';
import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Address, PaymentMethod, Platform, PrivateOrder, SortItemDirection, WebshopOnSiteMethod, WebshopPreview, WebshopTakeoutMethod, WebshopTimeSlot } from '@stamhoofd/structures';
import { expect, onTestFinished, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { reactive } from 'vue';
import { WebshopManager } from './WebshopManager';
import WebshopOrdersView from './orders/WebshopOrdersView.vue';
import { useOrdersObjectFetcher } from './orders/useOrdersObjectFetcher';
import { OrdersStore } from './repositories/WebshopOrdersRepo';

vi.mock('./orders/useOrdersObjectFetcher', { spy: true });

test('updates grouping for distinct time ranges, checkout types and payment methods as the webshop changes', async () => {
    const platform = Platform.create({});
    platform.config.featureFlags.push('table-list-view');
    const context = new SessionContext(null, platform);
    vi.spyOn(context.auth, 'canAccessWebshop').mockReturnValue(true);
    const preview = WebshopPreview.create({});
    const [first, second] = ['A', 'B'].map(name => WebshopTakeoutMethod.create({ name, address: Address.create({}) }));
    const slots = [1, 2, 2].map((day, i) => WebshopTimeSlot.create({
        date: new Date(2026, 11, day), startTime: i === 2 ? 600 : 480, endTime: i === 2 ? 660 : 540,
    }));
    first.timeSlots.timeSlots = slots.slice(0, 2);
    second.timeSlots.timeSlots = [slots[2]];
    preview.meta.checkoutMethods = [first, second];
    const manager = new WebshopManager(context, reactive(preview) as WebshopPreview);
    vi.spyOn(manager, 'syncAll').mockResolvedValue();
    onTestFinished(async () => {
        await manager.database.delete();
    });
    await new OrdersStore({ database: manager.database }).putAll(slots.map((slot, i) => {
        const order = PrivateOrder.create({ id: String(i), number: i + 1, webshopId: preview.id });
        order.data.checkoutMethod = i === 2 ? second : first;
        order.data.timeSlot = slot;
        return order;
    }));

    const props = { webshopManager: manager };
    render(WebshopOrdersView, {
        props,
        global: {
            provide: {
                $context: context,
                $organizationManager: new OrganizationManager(context),
                navigation_currentComponent: new ComponentWithProperties(WebshopOrdersView, props),
                reactive_navigation_present: vi.fn(),
            },
            config: { globalProperties: { $t: (globalThis as any).$t, $isIOS: false } as any },
            directives: { 'tooltip': {}, 'long-press': {} },
            stubs: { STNavigationBar: { template: '<nav><slot name="right" /></nav>' } },
        },
    });
    const fetcher: ReturnType<typeof useOrdersObjectFetcher> = vi.mocked(useOrdersObjectFetcher).mock.results[0].value;
    const fetch = vi.spyOn(fetcher, 'fetch');
    const display = page.getByRole('button', { name: 'Weergave' });
    const grouping = page.getByRole('combobox', { name: 'Groeperen op' });
    const options = () => [...(grouping.element() as HTMLSelectElement).options].map(option => option.value);
    await display.click();
    await expect.element(grouping).toBeVisible();
    expect(options()).not.toContain('checkoutMethod');
    await grouping.selectOptions('timeSlot');
    await page.getByRole('button', { name: 'Klaar' }).click();

    const contents = () => [...document.querySelectorAll('[data-testid=table-list] :is(h2 .label, [data-testid=table-row])')].map(item => item.textContent);
    const rows = slots.map(slot => expect.stringContaining(slot.toString()));
    await expect.poll(contents).toEqual([
        slots[0].timeRangeString(), rows[1], rows[0],
        slots[2].timeRangeString(), rows[2],
    ]);
    const rowSort = [{ key: 'number', order: SortItemDirection.DESC }, { key: 'id', order: SortItemDirection.DESC }];
    expect(fetch.mock.lastCall![0].sort).toEqual([{ key: 'timeSlotTime', order: SortItemDirection.ASC }, ...rowSort]);

    const refreshed = preview.clone();
    refreshed.meta.checkoutMethods[1].timeSlots.timeSlots = [];
    manager.preview.deepSet(refreshed.clone());
    await expect.poll(() => fetch.mock.lastCall?.[0].sort).toEqual(rowSort);
    await expect.poll(contents).toEqual([rows[2], rows[1], rows[0]]);
    await display.click();
    await expect.element(grouping).toHaveValue('');
    expect(options()).not.toContain('timeSlot');

    for (const field of ['checkoutMethod', 'paymentMethod']) {
        expect(options()).not.toContain(field);
        const expanded = refreshed.clone();
        if (field === 'checkoutMethod') {
            expanded.meta.checkoutMethods.push(WebshopOnSiteMethod.create({ address: Address.create({}) }));
        } else {
            expanded.meta.paymentConfiguration.paymentMethods = [PaymentMethod.Transfer, PaymentMethod.PointOfSale];
        }
        manager.preview.deepSet(expanded);
        await expect.poll(options).toContain(field);
        await grouping.selectOptions(field);
        await page.getByRole('button', { name: 'Klaar' }).click();
        await expect.poll(() => fetch.mock.lastCall?.[0].sort).toEqual([{ key: field, order: SortItemDirection.ASC }, ...rowSort]);

        manager.preview.deepSet(refreshed.clone());
        expect(manager.preview.meta.checkoutMethods).toHaveLength(2);
        expect(manager.preview.meta.paymentConfiguration.paymentMethods.length).toBeLessThan(2);
        await expect.poll(() => fetch.mock.lastCall?.[0].sort).toEqual(rowSort);
        await expect.poll(contents).toEqual([rows[2], rows[1], rows[0]]);
        await display.click();
        await expect.element(grouping).toHaveValue('');
        expect(options()).not.toContain(field);
    }
});
