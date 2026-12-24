import type { Organization } from '@stamhoofd/models';
import {
    BalanceItem,
    BalanceItemFactory,
    BalanceItemPayment,
    GroupFactory,
    MemberFactory,
    OrderFactory,
    OrganizationFactory,
    Payment,
    RegistrationFactory,
    Webshop,
    WebshopFactory,
} from '@stamhoofd/models';
import { BalanceItemType, PaymentMethod, PaymentStatus } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { sleep } from '@stamhoofd/utility';

import { BalanceItemService } from './BalanceItemService.js';
import { PaymentService } from './PaymentService.js';
import { RegistrationService } from './RegistrationService.js';

describe('PaymentService.isManualExpired', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    test.each([
        { method: PaymentMethod.Bancontact, hours: 24 },
        { method: PaymentMethod.DirectDebit, hours: 21 * 24 },
    ])('expires $method only after the cutoff while awaiting payment', ({ method, hours }) => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const payment = new Payment();
        payment.method = method;
        payment.createdAt = new Date(Date.now() - hours * 3_600_000);
        expect(PaymentService.isManualExpired(PaymentStatus.Pending, payment)).toBe(false);
        vi.setSystemTime(Date.now() + 1);
        expect(PaymentService.isManualExpired(PaymentStatus.Pending, payment)).toBe(true);
        expect(PaymentService.isManualExpired(PaymentStatus.Created, payment)).toBe(true);
        expect(PaymentService.isManualExpired(PaymentStatus.Succeeded, payment)).toBe(false);

        TestUtils.setEnvironment('environment', 'development');
        payment.createdAt = new Date(Date.now() - 3_600_000);
        expect(PaymentService.isManualExpired(PaymentStatus.Pending, payment)).toBe(false);
        vi.setSystemTime(Date.now() + 1);
        expect(PaymentService.isManualExpired(PaymentStatus.Pending, payment)).toBe(true);
    });
});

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
        return PaymentService.handlePaymentStatusUpdate({
            payment,
            organization,
            status: PaymentStatus.Succeeded,
        });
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

    test('A payment for an order and a registration does not wait forever on payments for each of them', async () => {
        const orderItem = await createBalanceItem((await createOrder()).id);
        const registrationItem = await createBalanceItem();
        const effects = holdEffects([]);

        const payments = [
            await createPayment([orderItem, registrationItem]),
            await createPayment([orderItem]),
            await createPayment([registrationItem]),
        ];
        const finished = await Promise.race([
            Promise.all(payments.map((p) => markPaid(p))).then(() => true),
            sleep(2000).then(() => false),
        ]);

        expect(finished).toBe(true);
        expect(effects.started).toHaveLength(4);
    });

    describe('Finishes when the balance updates afterwards reallocate its balance items', () => {
        async function createMemberPayment() {
            const member = await new MemberFactory({ organization }).create();
            const balanceItem = await new BalanceItemFactory({
                organizationId: organization.id,
                memberId: member.id,
                amount: 1,
                // Still partly open after the payment, so the reallocation of the member includes it
                unitPrice: 20_00,
            }).create();
            return await createPayment([balanceItem]);
        }

        async function finishes(change: Promise<void>) {
            return await Promise.race([change.then(() => true), sleep(2000).then(() => false)]);
        }

        test.each([
            [[PaymentStatus.Succeeded]],
            [[PaymentStatus.Succeeded, PaymentStatus.Pending]],
            [[PaymentStatus.Failed]],
            [[PaymentStatus.Failed, PaymentStatus.Pending]],
        ])('Status changes %j', async (statuses) => {
            const payment = await createMemberPayment();

            for (const status of statuses) {
                expect(
                    await finishes(
                        PaymentService.handlePaymentStatusUpdate({ payment, organization, status }),
                    ),
                ).toBe(true);
            }
        });

        test('Created', async () => {
            const payment = await createMemberPayment();

            expect(await finishes(PaymentService.handlePaymentCreated(payment, organization))).toBe(
                true,
            );
        });
    });

    test('Puts the order number in the name of a balance item that was already paid', async () => {
        const order = await createOrder();
        const balanceItem = await createBalanceItem(order.id);
        balanceItem.name = 'Bestelling';
        balanceItem.paidAt = new Date();
        await balanceItem.save();

        await markPaid(await createPayment([balanceItem]));

        const webshop = (await Webshop.getByID(order.webshopId))!;
        expect((await BalanceItem.getByID(balanceItem.id))?.name).toBe(
            order.generateBalanceDescription(webshop),
        );
    });

    test('Uses the balance items of the payment at the time it gets the lock', async () => {
        const first = await createBalanceItem();
        const second = await createBalanceItem();
        const payment = await createPayment([first]);
        const effects = holdEffects([]);

        let release!: () => void;
        const released = new Promise<void>((resolve) => (release = resolve));
        const holding = BalanceItemService.runLocked([first.id], () => released);

        const runLocked = vi.spyOn(BalanceItemService, 'runLocked');
        const paid = markPaid(payment);
        try {
            await vi.waitFor(() =>
                expect(runLocked).toHaveBeenCalledWith([first.id], expect.anything()),
            );

            // E.g. a reallocation moves the payment to another balance item
            await BalanceItemPayment.update()
                .set('balanceItemId', second.id)
                .where('paymentId', payment.id)
                .update();
        } finally {
            release();
        }
        await Promise.all([holding, paid]);

        expect(runLocked).toHaveBeenLastCalledWith([first.id, second.id], expect.anything());
        expect(effects.started).toEqual([second.id]);
    });

    test('Does not lock again when the balance item payments moved to a balance item that is locked', async () => {
        const first = await createBalanceItem();
        const second = await createBalanceItem();
        const payment = await createPayment([first, second]);
        const effects = holdEffects([]);

        let release!: () => void;
        const released = new Promise<void>((resolve) => (release = resolve));
        const holding = BalanceItemService.runLocked([second.id], () => released);

        const runLocked = vi.spyOn(BalanceItemService, 'runLocked');
        const paid = markPaid(payment);
        try {
            await vi.waitFor(() => expect(runLocked).toHaveBeenCalled());

            await BalanceItemPayment.update()
                .set('balanceItemId', first.id)
                .where('paymentId', payment.id)
                .update();
        } finally {
            release();
        }
        await Promise.all([holding, paid]);

        expect(runLocked).toHaveBeenCalledTimes(1);
        expect(effects.started).toEqual([first.id, first.id]);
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

    test('The side effects of an activated registration run without holding up other payments of the organization', async () => {
        const group = await new GroupFactory({ organization }).create();
        const member = await new MemberFactory({ organization }).create();
        const registration = await new RegistrationFactory({ member, group }).create();
        registration.registeredAt = null;
        await registration.save();

        const first = await createBalanceItem();
        first.type = BalanceItemType.Registration;
        first.registrationId = registration.id;
        await first.save();
        const second = await createBalanceItem();

        let release!: () => void;
        const released = new Promise<void>((resolve) => (release = resolve));
        const effects = vi
            .spyOn(RegistrationService, 'runActivationEffects')
            .mockImplementation(() => released);

        let firstFinished = false;
        const firstPayment = markPaid(await createPayment([first])).then(() => {
            firstFinished = true;
        });
        await vi.waitFor(() => expect(effects).toHaveBeenCalledTimes(1));

        const secondFinished = await Promise.race([
            markPaid(await createPayment([second])).then(() => true),
            sleep(2000).then(() => false),
        ]);
        expect(secondFinished).toBe(true);

        // Everything that needs the lock is saved, and the payment waits for the side effects
        await registration.refresh();
        await first.refresh();
        expect(registration.registeredAt).not.toBeNull();
        expect(first.paidAt).not.toBeNull();
        expect(firstFinished).toBe(false);

        release();
        await firstPayment;
    });
});
