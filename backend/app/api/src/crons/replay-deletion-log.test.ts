import { BalanceItem, BalanceItemFactory, BalanceItemPayment, OrganizationFactory, Payment } from '@stamhoofd/models';
import { PaymentMethod, PaymentStatus } from '@stamhoofd/structures';
import { vi } from 'vitest';

import { FileStorageMocker } from '../../tests/helpers/FileStorageMocker.js';
import { DataRetentionPaymentDeleter } from '../services/data-retention/DataRetentionPaymentDeleter.js';
import { DeletionLogService } from '../services/DeletionLogService.js';
import { replayDeletionLog } from './replay-deletion-log.js';

const storage = new FileStorageMocker();

/**
 * A balance item with its payment, that data retention deleted and a restored backup brought back.
 */
async function createRestoredGroup(organizationId: string) {
    const balanceItem = await new BalanceItemFactory({ organizationId, amount: 1, unitPrice: 10_00 }).create();
    const payment = new Payment();
    payment.organizationId = organizationId;
    payment.method = PaymentMethod.Transfer;
    payment.status = PaymentStatus.Succeeded;
    payment.price = 10_00;
    await payment.save();
    const link = new BalanceItemPayment();
    link.organizationId = organizationId;
    link.balanceItemId = balanceItem.id;
    link.paymentId = payment.id;
    link.price = 10_00;
    await link.save();

    await DeletionLogService.add('retention-deleted-balance-item', balanceItem.id);
    await DeletionLogService.add('retention-deleted-payment', payment.id);
    return { balanceItem, payment };
}

describe('replayDeletionLog', () => {
    beforeEach(() => {
        storage.start();
    });

    afterEach(() => {
        storage.stop();
    });

    test('Each restored payment group is deleted again by itself, so one that fails does not keep the others', async () => {
        const organization = await new OrganizationFactory({}).create();
        const failing = await createRestoredGroup(organization.id);
        const other = await createRestoredGroup(organization.id);

        const deleteGroup = DataRetentionPaymentDeleter.delete.bind(DataRetentionPaymentDeleter);
        const spy = vi.spyOn(DataRetentionPaymentDeleter, 'delete').mockImplementation(async (ids) => {
            if (ids.balanceItemIds.includes(failing.balanceItem.id)) {
                throw new Error('Failed');
            }
            return await deleteGroup(ids);
        });
        await replayDeletionLog(new Date());
        spy.mockRestore();

        expect(await BalanceItem.getByID(failing.balanceItem.id)).toBeDefined();
        expect(await Payment.getByID(failing.payment.id)).toBeDefined();
        expect(await BalanceItem.getByID(other.balanceItem.id)).toBeUndefined();
        expect(await Payment.getByID(other.payment.id)).toBeUndefined();
    });
});
