import type { BalanceItem, Organization } from '@stamhoofd/models';
import {
    BalanceItemFactory,
    BalanceItemPayment,
    OrderFactory,
    OrganizationFactory,
    Payment,
    WebshopFactory,
} from '@stamhoofd/models';
import { PaymentMethod, PaymentStatus } from '@stamhoofd/structures';
import { sleep } from '@stamhoofd/utility';

import { BalanceItemService } from './BalanceItemService.js';
import { PaymentService } from './PaymentService.js';

describe('PaymentService.handlePaymentStatusUpdate', () => {
    let organization: Organization;

    beforeAll(async () => {
        organization = await new OrganizationFactory({}).create();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    async function createBalanceItem(orderId: string | null = null) {
        return await new BalanceItemFactory({
            organizationId: organization.id,
            orderId,
            amount: 1,
            unitPrice: 10_00,
        }).create();
    }

    async function createPayment(balanceItems: BalanceItem[]) {
        const payment = new Payment();
        payment.method = PaymentMethod.Transfer;
        payment.status = PaymentStatus.Pending;
        payment.organizationId = organization.id;
        payment.price = balanceItems.length * 10_00;
        await payment.save();

        for (const balanceItem of balanceItems) {
            const balanceItemPayment = new BalanceItemPayment();
            balanceItemPayment.balanceItemId = balanceItem.id;
            balanceItemPayment.paymentId = payment.id;
            balanceItemPayment.organizationId = organization.id;
            balanceItemPayment.price = 10_00;
            await balanceItemPayment.save();
        }
        return payment;
    }

    function markPaid(payment: Payment) {
        return PaymentService.handlePaymentStatusUpdate(
            payment,
            organization,
            PaymentStatus.Succeeded,
        );
    }

    /**
     * Replaces the effects of a paid balance item. The effects of the held balance items only
     * finish after release().
     */
    function holdEffects(held: BalanceItem[]) {
        const started: string[] = [];
        let release!: () => void;
        const released = new Promise<void>((resolve) => (release = resolve));

        vi.spyOn(BalanceItemService, 'markPaid').mockImplementation(async (balanceItem) => {
            started.push(balanceItem.id);
            if (held.some((h) => h.id === balanceItem.id)) {
                await released;
            }
        });
        return { started, release };
    }

    async function createOrder() {
        const webshop = await new WebshopFactory({ organizationId: organization.id }).create();
        return await new OrderFactory({ webshop }).create();
    }

    test('A payment for a balance item of another order does not wait', async () => {
        const first = await createBalanceItem((await createOrder()).id);
        const second = await createBalanceItem((await createOrder()).id);
        const effects = holdEffects([first]);

        const firstPayment = markPaid(await createPayment([first]));
        await vi.waitFor(() => expect(effects.started).toEqual([first.id]));
        const secondPayment = markPaid(await createPayment([second]));

        const secondFinished = await Promise.race([
            secondPayment.then(() => true),
            sleep(2000).then(() => false),
        ]);

        effects.release();
        await Promise.all([firstPayment, secondPayment]);
        expect(secondFinished).toBe(true);
    });

    test('Payments for the same balance item run one after another', async () => {
        const balanceItem = await createBalanceItem();
        const effects = holdEffects([balanceItem]);

        const firstPayment = markPaid(await createPayment([balanceItem]));
        await vi.waitFor(() => expect(effects.started).toEqual([balanceItem.id]));
        const secondPayment = markPaid(await createPayment([balanceItem]));

        await sleep(200);
        expect(effects.started).toEqual([balanceItem.id]);

        effects.release();
        await Promise.all([firstPayment, secondPayment]);
        expect(effects.started).toEqual([balanceItem.id, balanceItem.id]);
    });

    test('Payments for different balance items of the same order run one after another', async () => {
        const order = await createOrder();
        const first = await createBalanceItem(order.id);
        const second = await createBalanceItem(order.id);
        const effects = holdEffects([first]);

        const firstPayment = markPaid(await createPayment([first]));
        await vi.waitFor(() => expect(effects.started).toEqual([first.id]));
        const secondPayment = markPaid(await createPayment([second]));

        await sleep(200);
        expect(effects.started).toEqual([first.id]);

        effects.release();
        await Promise.all([firstPayment, secondPayment]);
        expect(effects.started).toEqual([first.id, second.id]);
    });

    test('The refunded amount includes every refund when refunds are handled at the same time', async () => {
        const original = await createPayment([]);
        original.status = PaymentStatus.Succeeded;
        await original.save();

        async function createRefund(status: PaymentStatus) {
            const refund = await createPayment([]);
            refund.reversingPaymentId = original.id;
            refund.price = -5_00;
            refund.status = status;
            await refund.save();
            return refund;
        }
        const firstRefund = await createRefund(PaymentStatus.Succeeded);
        const secondRefund = await createRefund(PaymentStatus.Pending);

        // The first update saves late, after it counted the refunds
        const save = Payment.prototype.save;
        let delayed = false;
        vi.spyOn(Payment.prototype, 'save').mockImplementation(async function (this: Payment) {
            if (this.id === original.id && !delayed) {
                delayed = true;
                await sleep(200);
            }
            return await save.call(this);
        });

        const first = PaymentService.updateReversedPaymentsFor(firstRefund);
        await vi.waitFor(() => expect(delayed).toBe(true));
        secondRefund.status = PaymentStatus.Succeeded;
        await secondRefund.save();
        await Promise.all([first, PaymentService.updateReversedPaymentsFor(secondRefund)]);

        expect((await Payment.getByID(original.id))?.refundedAmount).toBe(-10_00);
    });

    test('Payments for balance items without an order, like registrations, run one after another within the organization', async () => {
        const first = await createBalanceItem();
        const second = await createBalanceItem();
        const effects = holdEffects([first]);

        const firstPayment = markPaid(await createPayment([first]));
        await vi.waitFor(() => expect(effects.started).toEqual([first.id]));
        const secondPayment = markPaid(await createPayment([second]));

        await sleep(200);
        expect(effects.started).toEqual([first.id]);

        effects.release();
        await Promise.all([firstPayment, secondPayment]);
        expect(effects.started).toEqual([first.id, second.id]);
    });
});
