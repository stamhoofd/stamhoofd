import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { SortList, StamhoofdFilter } from '@stamhoofd/structures';
import { Address, LimitedFilteredRequest, OrderStatus, PaymentMethod, PrivateOrder, SortItemDirection, WebshopOnSiteMethod, WebshopPreview, WebshopTakeoutMethod, WebshopTimeSlot } from '@stamhoofd/structures';
import { vi } from 'vitest';
import { WebshopManager } from '../../../../app/dashboard/src/views/dashboard/webshop/WebshopManager';
import { splitIndexFilter } from '../../../../app/dashboard/src/views/dashboard/webshop/ordersIndexedDBSorters';
import { useOrdersObjectFetcher } from '../../../../app/dashboard/src/views/dashboard/webshop/orders/useOrdersObjectFetcher';
import { OrdersStore } from '../../../../app/dashboard/src/views/dashboard/webshop/repositories/WebshopOrdersRepo';

const { ASC, DESC } = SortItemDirection;

describe('Local webshop order sorting', () => {
    const excluded = { $not: { status: OrderStatus.Completed } };

    it('can evaluate a negated status on the stored index values', () => {
        expect(splitIndexFilter(excluded, null)).toEqual({ indexFilter: excluded, coversFilter: true });
    });

    it.each(['checkoutMethod', 'paymentMethod', 'timeSlotTime'])('groups by %s with missing row values across pages', async (key) => {
        const preview = WebshopPreview.create({ id: crypto.randomUUID() });
        const manager = new WebshopManager({} as SessionContext, preview);
        vi.spyOn(manager, 'syncAll').mockResolvedValue();
        const store = new OrdersStore({ database: manager.database });
        try {
            const first = PrivateOrder.create({ id: 'b', number: 2, webshopId: preview.id });
            const last = PrivateOrder.create({ id: 'a', number: 1, webshopId: preview.id });
            first.data.checkoutMethod = WebshopOnSiteMethod.create({ address: Address.create({}) });
            last.data.checkoutMethod = WebshopTakeoutMethod.create({ address: Address.create({}) });
            first.data.paymentMethod = PaymentMethod.Bancontact;
            last.data.paymentMethod = PaymentMethod.Transfer;
            first.data.timeSlot = WebshopTimeSlot.create({ date: new Date(), startTime: 480 });
            last.data.timeSlot = WebshopTimeSlot.create({ date: new Date(), startTime: 540 });
            await store.putAll([last, first]);

            const fetcher = useOrdersObjectFetcher(manager, {}, flag => flag === 'table-list-view');
            const sort = fetcher.extendSort!([{ key, order: ASC }, { key: 'validAt', order: ASC }]);
            const page = await fetcher.fetch(new LimitedFilteredRequest({ limit: 1, sort }));
            expect(page.results.map(order => order.id)).toEqual(['b']);
            const next = await fetcher.fetch(page.next!);
            expect(next.results.map(order => order.id)).toEqual(['a']);
        } finally {
            await manager.database.delete();
        }
    });

    it('pages by group, row and id only while table-list-view is enabled', async () => {
        const preview = WebshopPreview.create({ id: crypto.randomUUID() });
        const manager = new WebshopManager({} as SessionContext, preview);
        vi.spyOn(manager, 'syncAll').mockResolvedValue();
        const store = new OrdersStore({ database: manager.database });
        const { Created, Prepared, Collect, Completed, Canceled } = OrderStatus;
        try {
            await store.putAll([Canceled, Created, Collect, Prepared, Completed, Created, Created].map((status, i) => PrivateOrder.create({
                id: String(i),
                webshopId: preview.id,
                status,
                number: i === 6 ? 2 : 1,
            })));

            const flags = new Set<string>();
            const fetcher = useOrdersObjectFetcher(manager, {}, flag => flags.has(flag));
            async function read(sort: SortList, filter: StamhoofdFilter | null = null) {
                let request: LimitedFilteredRequest | undefined = new LimitedFilteredRequest({ limit: 2, sort: fetcher.extendSort!(sort), filter });
                const ids: string[] = [];
                while (request) {
                    const page = await fetcher.fetch(request);
                    ids.push(...page.results.map(order => order.id));
                    expect(ids.length).toBeLessThanOrEqual(7);
                    request = page.next;
                }
                return ids;
            }

            const ascending = [{ key: 'status', order: ASC }, { key: 'number', order: DESC }];
            const legacy = [{ key: 'status', order: ASC }];
            const alphabetical = ['0', '2', '4', '1', '5', '6', '3'];
            expect(await read(legacy)).toEqual(alphabetical);
            await expect(read(ascending)).rejects.toThrow('Too many sort items');
            flags.add('table-list-view');
            expect(await read(ascending)).toEqual(['6', '5', '1', '3', '2', '4', '0']);
            expect(await read([{ key: 'status', order: DESC }, { key: 'number', order: ASC }], excluded)).toEqual(['0', '2', '3', '1', '5', '6']);
            expect(await read([...legacy, { key: 'status', order: DESC }])).toEqual(['1', '5', '6', '3', '2', '4', '0']);
            expect(await read(legacy)).toEqual(alphabetical);
            flags.clear();
            expect(await read(legacy)).toEqual(alphabetical);
            await expect(read(ascending)).rejects.toThrow('Too many sort items');
        } finally {
            await manager.database.delete();
        }
    });
});
