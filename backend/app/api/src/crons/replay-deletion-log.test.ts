import {
    BalanceItem,
    BalanceItemFactory,
    BalanceItemPayment,
    GroupFactory,
    MemberFactory,
    OrganizationFactory,
    Payment,
    Registration,
    RegistrationFactory,
    RegistrationInvitation,
    RegistrationInvitationFactory,
} from '@stamhoofd/models';
import { PaymentMethod, PaymentStatus } from '@stamhoofd/structures';
import { vi } from 'vitest';

import { FileStorageMocker } from '../../tests/helpers/FileStorageMocker.js';
import { DataRetentionInvitationPlanner } from '../services/data-retention/DataRetentionInvitationPlanner.js';
import { DataRetentionPaymentDeleter } from '../services/data-retention/DataRetentionPaymentDeleter.js';
import { DataRetentionRegistrationDeleter } from '../services/data-retention/DataRetentionRegistrationDeleter.js';
import { DeletionLogService } from '../services/DeletionLogService.js';
import { replayDeletionLog } from './replay-deletion-log.js';

const storage = new FileStorageMocker();

/**
 * The next call of the cron: entries of this night are only replayed then.
 */
function nextNight() {
    return new Date(Date.now() + 24 * 60 * 60 * 1000);
}

/**
 * A balance item with its payment, that data retention deleted and a restored backup brought back.
 */
async function createRestoredGroup(organizationId: string) {
    const balanceItem = await new BalanceItemFactory({
        organizationId,
        amount: 1,
        unitPrice: 10_00,
    }).create();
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
        const spy = vi
            .spyOn(DataRetentionPaymentDeleter, 'delete')
            .mockImplementation(async (ids) => {
                if (ids.balanceItemIds.includes(failing.balanceItem.id)) {
                    throw new Error('Failed');
                }
                return await deleteGroup(ids);
            });
        await replayDeletionLog(nextNight());
        spy.mockRestore();

        expect(await BalanceItem.getByID(failing.balanceItem.id)).toBeDefined();
        expect(await Payment.getByID(failing.payment.id)).toBeDefined();
        expect(await BalanceItem.getByID(other.balanceItem.id)).toBeUndefined();
        expect(await Payment.getByID(other.payment.id)).toBeUndefined();
    });

    test('Entries of the last 12 hours are not replayed yet: data retention can still be busy with them', async () => {
        const organization = await new OrganizationFactory({}).create();
        const group = await createRestoredGroup(organization.id);

        await replayDeletionLog(new Date());
        expect(await BalanceItem.getByID(group.balanceItem.id)).toBeDefined();
        expect(await Payment.getByID(group.payment.id)).toBeDefined();

        await replayDeletionLog(nextNight());
        expect(await BalanceItem.getByID(group.balanceItem.id)).toBeUndefined();
        expect(await Payment.getByID(group.payment.id)).toBeUndefined();
    });

    test('A payment group that is not deleted because a payment was linked meanwhile is not deleted by the next replay', async () => {
        const organization = await new OrganizationFactory({}).create();
        const balanceItem = await new BalanceItemFactory({
            organizationId: organization.id,
            amount: 1,
            unitPrice: 10_00,
        }).create();
        let laterPayment: Payment | null = null;

        // The payment arrives after the first check, while the parts are written to the deletion log
        const addBatch = DeletionLogService.addBatch.bind(DeletionLogService);
        const spy = vi.spyOn(DeletionLogService, 'addBatch').mockImplementation(async (refs) => {
            if (!laterPayment) {
                laterPayment = new Payment();
                laterPayment.organizationId = organization.id;
                laterPayment.method = PaymentMethod.Transfer;
                laterPayment.status = PaymentStatus.Succeeded;
                laterPayment.price = 10_00;
                await laterPayment.save();
                const link = new BalanceItemPayment();
                link.organizationId = organization.id;
                link.balanceItemId = balanceItem.id;
                link.paymentId = laterPayment.id;
                link.price = 10_00;
                await link.save();
            }
            return await addBatch(refs);
        });
        const deleted = await DataRetentionPaymentDeleter.delete(
            { balanceItemIds: [balanceItem.id], paymentIds: [], invoiceIds: [] },
            { onlyIfUnchanged: true },
        );
        spy.mockRestore();
        expect(deleted).toBe(false);

        await replayDeletionLog(nextNight());
        expect(await BalanceItem.getByID(balanceItem.id)).toBeDefined();
        expect(await Payment.getByID(laterPayment!.id)).toBeDefined();
    });

    test('A restored payment group is not deleted again when a payment was linked to it since the restore', async () => {
        const organization = await new OrganizationFactory({}).create();
        const group = await createRestoredGroup(organization.id);

        const laterPayment = new Payment();
        laterPayment.organizationId = organization.id;
        laterPayment.method = PaymentMethod.Transfer;
        laterPayment.status = PaymentStatus.Succeeded;
        laterPayment.price = 10_00;
        await laterPayment.save();
        const link = new BalanceItemPayment();
        link.organizationId = organization.id;
        link.balanceItemId = group.balanceItem.id;
        link.paymentId = laterPayment.id;
        link.price = 10_00;
        await link.save();

        await replayDeletionLog(nextNight());
        expect(await BalanceItem.getByID(group.balanceItem.id)).toBeDefined();
        expect(await Payment.getByID(group.payment.id)).toBeDefined();
        expect(await Payment.getByID(laterPayment.id)).toBeDefined();
    });

    test('An object that is not deleted after all is removed from its batch, and the other entries stay', async () => {
        const organization = await new OrganizationFactory({}).create();
        const group = await new GroupFactory({ organization }).create();
        const member = await new MemberFactory({ organization }).create();
        // Completed after it was planned
        const registration = await new RegistrationFactory({ member, group }).create();
        const invitation = await new RegistrationInvitationFactory({
            organization,
            group,
            member,
        }).create();

        const log = await DeletionLogService.addBatch([
            { type: 'retention-deleted-registration', id: registration.id },
            { type: 'retention-deleted-invitation', id: invitation.id },
        ]);
        await DataRetentionRegistrationDeleter.delete(registration.id, { log });
        await DataRetentionInvitationPlanner.delete(invitation.id, { log });

        expect(await Registration.getByID(registration.id)).toBeDefined();
        expect((await DeletionLogService.getAll()).map((entry) => [entry.type, entry.id])).toEqual([
            ['retention-deleted-invitation', invitation.id],
        ]);

        await replayDeletionLog(nextNight());
        expect(await Registration.getByID(registration.id)).toBeDefined();
    });

    test('A batch of the deletion log is removed as a whole once it is older than the backups', async () => {
        const log = await DeletionLogService.addBatch([
            { type: 'retention-deleted-email', id: 'a' },
            { type: 'retention-deleted-email', id: 'b' },
        ]);
        expect(log.has({ type: 'retention-deleted-email', id: 'a' })).toBe(true);
        expect(await DeletionLogService.getAll()).toHaveLength(2);

        const deleteSpy = vi.spyOn(DeletionLogService, 'deleteObject');
        await replayDeletionLog(
            new Date(Date.now() + (DeletionLogService.keepDays + 1) * 24 * 60 * 60 * 1000),
        );
        expect(deleteSpy).toHaveBeenCalledTimes(1);
        deleteSpy.mockRestore();

        expect(await DeletionLogService.getAll()).toEqual([]);
    });

    test('Deleting a payment group logs each of its parts first', async () => {
        const organization = await new OrganizationFactory({}).create();
        const items = await Promise.all(
            Array.from({ length: 25 }, () =>
                new BalanceItemFactory({
                    organizationId: organization.id,
                    amount: 1,
                    unitPrice: 10_00,
                }).create(),
            ),
        );

        await DataRetentionPaymentDeleter.delete({
            balanceItemIds: items.map((item) => item.id),
            paymentIds: [],
            invoiceIds: [],
        });

        const logged = (await DeletionLogService.getAll())
            .filter((entry) => entry.type === 'retention-deleted-balance-item')
            .map((entry) => entry.id);
        expect(logged.sort()).toEqual(items.map((item) => item.id).sort());
    });

    test('An invitation deleted by data retention is deleted again when a backup brought it back', async () => {
        const organization = await new OrganizationFactory({}).create();
        const group = await new GroupFactory({ organization }).create();
        const member = await new MemberFactory({ organization }).create();
        const invitation = await new RegistrationInvitationFactory({
            organization,
            group,
            member,
        }).create();

        await DataRetentionInvitationPlanner.delete(invitation.id);
        expect(await RegistrationInvitation.getByID(invitation.id)).toBeUndefined();

        // Restore the backup
        const restored = new RegistrationInvitation();
        restored.id = invitation.id;
        restored.organizationId = organization.id;
        restored.groupId = group.id;
        restored.memberId = member.id;
        await restored.save();

        await replayDeletionLog(nextNight());
        expect(await RegistrationInvitation.getByID(invitation.id)).toBeUndefined();
    });
});
