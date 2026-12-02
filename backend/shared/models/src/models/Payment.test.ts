import { Database, DatabaseInstance } from '@stamhoofd/node-database';
import { PaymentMethod, PaymentStatus } from '@stamhoofd/structures';

import { OrganizationFactory } from '../factories/OrganizationFactory.js';
import type { Organization } from './Organization.js';
import { Payment } from './Payment.js';

describe('Model.Payment.updateRefundedAmount', () => {
    let organization: Organization;

    beforeAll(async () => {
        organization = await new OrganizationFactory({}).create();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    async function createPayment(options: {
        status: PaymentStatus;
        price: number;
        reversingPaymentId?: string;
    }) {
        const payment = new Payment();
        payment.method = PaymentMethod.Transfer;
        payment.organizationId = organization.id;
        payment.status = options.status;
        payment.price = options.price;
        payment.reversingPaymentId = options.reversingPaymentId ?? null;
        await payment.save();
        return payment;
    }

    async function createRefund(status: PaymentStatus) {
        const original = await createPayment({ status: PaymentStatus.Succeeded, price: 10_00 });
        const refund = await createPayment({
            status,
            price: -5_00,
            reversingPaymentId: original.id,
        });
        return { original, refund };
    }

    test('Counts the refunds saved before it took the lock', async () => {
        const { original, refund } = await createRefund(PaymentStatus.Pending);

        // Pauses the first count right before it locks the payment
        let release!: () => void;
        const released = new Promise<void>((resolve) => (release = resolve));
        let paused = false;
        const select = DatabaseInstance.prototype.select;
        vi.spyOn(DatabaseInstance.prototype, 'select').mockImplementation(async function (
            this: DatabaseInstance,
            ...args: Parameters<typeof select>
        ) {
            if (!paused && String(args[0]).includes('FOR UPDATE')) {
                paused = true;
                await released;
            }
            return await select.apply(this, args);
        } as never);

        const first = Payment.updateRefundedAmount(original.id);
        try {
            await vi.waitFor(() => expect(paused).toBe(true));
            refund.status = PaymentStatus.Succeeded;
            await refund.save();
            await Payment.updateRefundedAmount(original.id);
        } finally {
            release();
        }
        await first;

        const updated = await Payment.getByID(original.id);
        expect(updated?.refundedAmount).toBe(-5_00);
        expect(updated?.pendingRefundAmount).toBe(0);
    });

    test('Refuses to run inside another transaction', async () => {
        // That transaction could hold the locks in the opposite order
        const { original } = await createRefund(PaymentStatus.Succeeded);

        await expect(
            Database.instance.beginTransaction(() => Payment.updateRefundedAmount(original.id)),
        ).rejects.toThrow('can not run inside another transaction');
    });

    test('Runs again after a deadlock inside the transaction', async () => {
        const { original } = await createRefund(PaymentStatus.Succeeded);
        const deadlock = Object.assign(new Error('Deadlock'), { code: 'ER_LOCK_DEADLOCK' });

        let failed = false;
        const select = DatabaseInstance.prototype.select;
        vi.spyOn(DatabaseInstance.prototype, 'select').mockImplementation(async function (
            this: DatabaseInstance,
            ...args: Parameters<typeof select>
        ) {
            if (!failed && String(args[0]).includes('FOR UPDATE')) {
                failed = true;
                throw deadlock;
            }
            return await select.apply(this, args);
        } as never);

        await Payment.updateRefundedAmount(original.id);
        expect(failed).toBe(true);
        expect((await Payment.getByID(original.id))?.refundedAmount).toBe(-5_00);
    });

    test('Throws the deadlock after three attempts', async () => {
        const { original } = await createRefund(PaymentStatus.Succeeded);
        const deadlock = Object.assign(new Error('Deadlock'), { code: 'ER_LOCK_DEADLOCK' });
        const beginTransaction = vi
            .spyOn(DatabaseInstance.prototype, 'beginTransaction')
            .mockRejectedValue(deadlock);

        await expect(Payment.updateRefundedAmount(original.id)).rejects.toBe(deadlock);
        expect(beginTransaction).toHaveBeenCalledTimes(3);
    });

    test('Does not run again after a lock wait timeout', async () => {
        // It already waited a long time for the lock
        const { original } = await createRefund(PaymentStatus.Succeeded);
        const timeout = Object.assign(new Error('Timeout'), { code: 'ER_LOCK_WAIT_TIMEOUT' });
        const beginTransaction = vi
            .spyOn(DatabaseInstance.prototype, 'beginTransaction')
            .mockRejectedValue(timeout);

        await expect(Payment.updateRefundedAmount(original.id)).rejects.toBe(timeout);
        expect(beginTransaction).toHaveBeenCalledTimes(1);
    });
});
