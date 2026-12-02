import { BalanceItem, BalanceItemFactory, OrganizationFactory } from '@stamhoofd/models';
import { BalanceItemStatus } from '@stamhoofd/structures';
import { sleep } from '@stamhoofd/utility';

import { BalanceItemService } from './BalanceItemService.js';

describe('BalanceItemService.markDue', () => {
    test('A hidden depending balance item becomes due', async () => {
        const organization = await new OrganizationFactory({}).create();
        const depending = await new BalanceItemFactory({
            organizationId: organization.id,
            amount: 1,
            unitPrice: 10_00,
            status: BalanceItemStatus.Hidden,
        }).create();
        const balanceItem = await new BalanceItemFactory({
            organizationId: organization.id,
            dependingBalanceItemId: depending.id,
            amount: 1,
            unitPrice: 10_00,
            status: BalanceItemStatus.Hidden,
        }).create();

        await BalanceItemService.markDue(balanceItem);

        expect((await BalanceItem.getByID(balanceItem.id))?.status).toBe(BalanceItemStatus.Due);
        expect((await BalanceItem.getByID(depending.id))?.status).toBe(BalanceItemStatus.Due);
    });
});

describe('BalanceItemService.runLocked', () => {
    async function createBalanceItem() {
        const organization = await new OrganizationFactory({}).create();
        return await new BalanceItemFactory({
            organizationId: organization.id,
            amount: 1,
            unitPrice: 10_00,
        }).create();
    }

    test('Calls that lock the same balance items in a different order do not wait on each other forever', async () => {
        const first = await createBalanceItem();
        const second = await createBalanceItem();

        // While first is locked, the next calls stop halfway: after the locks they could take
        let release!: () => void;
        const released = new Promise<void>((resolve) => (release = resolve));
        const holding = BalanceItemService.runLocked([first.id], () => released);

        const both = Promise.all([
            BalanceItemService.runLocked([first.id, second.id], async () => {}),
            BalanceItemService.runLocked([second.id, first.id], async () => {}),
        ]);
        release();
        await holding;

        const finished = await Promise.race([both.then(() => true), sleep(2000).then(() => false)]);
        expect(finished).toBe(true);
    });

    test('Can lock a lot of balance items at once', async () => {
        // E.g. an organization that pays the memberships of all its members in one payment
        const ids = Array.from({ length: 2000 }, (_, i) => 'not-saved-' + i);

        expect(await BalanceItemService.runLocked(ids, async () => 'done')).toBe('done');
    });

    test('Refuses to wait for balance updates while holding a lock, instead of never finishing', async () => {
        const balanceItem = await createBalanceItem();

        await expect(
            BalanceItemService.runLocked([balanceItem.id], () =>
                BalanceItemService.flushCaches(balanceItem.organizationId),
            ),
        ).rejects.toThrow('while holding a balance item lock');
        await expect(
            BalanceItemService.runLocked([balanceItem.id], () => BalanceItemService.flushAll()),
        ).rejects.toThrow('while holding a balance item lock');
    });

    test('Rejects with the error of the handler, and releases the locks', async () => {
        const balanceItem = await createBalanceItem();
        const error = new Error('Handler failed');

        await expect(
            BalanceItemService.runLocked([balanceItem.id], () => Promise.reject(error)),
        ).rejects.toBe(error);
        expect(await BalanceItemService.runLocked([balanceItem.id], async () => 'next')).toBe(
            'next',
        );
    });

    test('The handler receives the balance items as saved by the call that held the lock before', async () => {
        const balanceItem = await createBalanceItem();

        const [, description] = await Promise.all([
            BalanceItemService.runLocked([balanceItem.id], async ([item]) => {
                await sleep(50);
                item.description = 'Changed';
                await item.save();
            }),
            BalanceItemService.runLocked([balanceItem.id], async ([item]) => item.description),
        ]);

        expect(description).toBe('Changed');
    });
});
