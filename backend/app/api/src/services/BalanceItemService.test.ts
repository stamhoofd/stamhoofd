import { logs, SeverityNumber } from '@opentelemetry/api';
import type { LogRecord } from '@opentelemetry/api';
import {
    BalanceItem,
    BalanceItemFactory,
    MemberFactory,
    OrganizationFactory,
} from '@stamhoofd/models';
import { Database } from '@stamhoofd/node-database';
import { BalanceItemStatus } from '@stamhoofd/structures';
import { sleep } from '@stamhoofd/utility';

import { runAfterUnlock } from '../helpers/AfterUnlock.js';
import { BalanceItemService } from './BalanceItemService.js';

const emit = vi.fn<(record: LogRecord) => void>();

beforeAll(() => {
    logs.setGlobalLoggerProvider({ getLogger: () => ({ emit, enabled: () => true }) });
});

beforeEach(() => {
    emit.mockClear();
});

afterAll(() => {
    logs.disable();
});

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

    describe('runAfterUnlock', () => {
        test('Runs after the locks are released, and the call waits for it', async () => {
            const balanceItem = await createBalanceItem();
            const events: string[] = [];
            let release!: () => void;
            const released = new Promise<void>((resolve) => (release = resolve));

            const first = BalanceItemService.runLocked([balanceItem.id], async () => {
                await runAfterUnlock(async () => {
                    events.push('effect started');
                    await released;
                    events.push('effect finished');
                });
                events.push('handler finished');
            }).then(() => events.push('call finished'));

            await vi.waitFor(() => expect(events).toEqual(['handler finished', 'effect started']));

            // Would wait forever if the effect still held the locks
            await BalanceItemService.runLocked([balanceItem.id], async () => {
                events.push('next call');
            });
            release();
            await first;

            expect(events).toEqual([
                'handler finished',
                'effect started',
                'next call',
                'effect finished',
                'call finished',
            ]);
        });

        test('Waits until the outermost locks are released', async () => {
            const first = await createBalanceItem();
            const second = await createBalanceItem();
            const events: string[] = [];

            await BalanceItemService.runLocked([first.id], async () => {
                await BalanceItemService.runLocked([second.id], async () => {
                    await runAfterUnlock(async () => {
                        events.push('effect');
                    });
                });
                events.push('outer handler');
            });

            expect(events).toEqual(['outer handler', 'effect']);
        });

        test('Runs right away without locks', async () => {
            const effect = vi.fn(async () => {});
            await runAfterUnlock(effect);
            expect(effect).toHaveBeenCalledTimes(1);
        });

        test('Runs right away in work that outlives the locks it was started in', async () => {
            const balanceItem = await createBalanceItem();
            const effect = vi.fn(async () => {});
            let release!: () => void;
            const released = new Promise<void>((resolve) => (release = resolve));
            let background!: Promise<void>;

            await BalanceItemService.runLocked([balanceItem.id], async () => {
                background = released.then(() => runAfterUnlock(effect));
            });
            release();
            await background;

            expect(effect).toHaveBeenCalledTimes(1);
        });

        test('An effect that fails does not fail the call or stop the next effects', async () => {
            const balanceItem = await createBalanceItem();
            const effect = vi.fn(async () => {});

            const result = await BalanceItemService.runLocked([balanceItem.id], async () => {
                await runAfterUnlock(() => Promise.reject(new Error('Effect failed')));
                await runAfterUnlock(effect);
                return 'done';
            });

            expect(result).toBe('done');
            expect(effect).toHaveBeenCalledTimes(1);
        });

        test('Still runs when the handler fails afterwards', async () => {
            const balanceItem = await createBalanceItem();
            const effect = vi.fn(async () => {});
            const error = new Error('Handler failed');

            await expect(
                BalanceItemService.runLocked([balanceItem.id], async () => {
                    await runAfterUnlock(effect);
                    throw error;
                }),
            ).rejects.toBe(error);
            expect(effect).toHaveBeenCalledTimes(1);
        });
    });
});

describe('BalanceItemService.listen', () => {
    beforeAll(() => {
        BalanceItemService.listen();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    test('The balance update of a balance item saved in a transaction is only scheduled after the commit, outside it', async () => {
        // A timer the update queue starts would otherwise keep the transaction connection, which
        // is back in the pool when it fires
        const organization = await new OrganizationFactory({}).create();
        const member = await new MemberFactory({ organization }).create();
        const scheduled: unknown[] = [];
        vi.spyOn(BalanceItemService, 'scheduleUpdate').mockImplementation(() => {
            scheduled.push(Database.instance.getTransactionConnection());
        });

        let scheduledInTransaction: unknown[] = [];
        await Database.instance.beginTransaction(async () => {
            await new BalanceItemFactory({
                organizationId: organization.id,
                memberId: member.id,
                amount: 1,
                unitPrice: 10_00,
            }).create();
            scheduledInTransaction = [...scheduled];
        });

        expect(scheduledInTransaction).toEqual([]);
        expect(scheduled).toEqual([undefined]);
        expect(
            emit.mock.calls.filter(([record]) => record.severityNumber === SeverityNumber.WARN),
        ).toHaveLength(0);
    });

    test('Waiting for the balance updates inside a transaction throws', async () => {
        // They only process changes after the commit, and could wait for locks of the transaction
        const organization = await new OrganizationFactory({}).create();

        await expect(
            Database.instance.beginTransaction(async () => {
                await BalanceItemService.flushCaches(organization.id);
            }),
        ).rejects.toThrow('Waiting for a queue inside a transaction');
    });
});
