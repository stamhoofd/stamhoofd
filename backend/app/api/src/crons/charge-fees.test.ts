import {
    BalanceItem,
    Organization,
    OrganizationFactory,
    Payment,
    Platform,
} from '@stamhoofd/models';
import { BalanceItemType, PaymentMethod, PaymentStatus } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { Formatter } from '@stamhoofd/utility';
import { vi } from 'vitest';
import { chargeServiceFees } from './service-fees.js';
import { chargeTransferFees } from './transfer-fees.js';

const crons = [
    { type: BalanceItemType.ServiceFee, charge: chargeServiceFees },
    { type: BalanceItemType.TransferFee, charge: chargeTransferFees },
];

describe('Cron.charge-fees', () => {
    const createdAt = Formatter.luxon(new Date()).minus({ days: 1 }).set({ hour: 12 }).toJSDate();

    beforeEach(async () => {
        // Outside development, the crons only run at night
        TestUtils.setEnvironment('environment', 'development');

        const platform = await Platform.getForEditing();
        platform.membershipOrganizationId = (await new OrganizationFactory({}).create()).id;
        await platform.save();
    });

    const createPayment = async (organization: Organization, type: BalanceItemType) => {
        const payment = new Payment();
        payment.organizationId = organization.id;
        payment.method = PaymentMethod.Bancontact;
        payment.status = PaymentStatus.Succeeded;
        payment.price = 50_0000;
        if (type === BalanceItemType.ServiceFee) {
            payment.serviceFeeManual = 30_00;
        } else {
            payment.transferFeeManual = 30_00;
        }
        payment.createdAt = createdAt;
        await payment.save();
    };

    const getPrices = async (organization: Organization, type: BalanceItemType) =>
        (
            await BalanceItem.select()
                .where('type', type)
                .where('payingOrganizationId', organization.id)
                .fetch()
        ).map((item) => item.unitPrice);

    test.each(crons)(
        'An interrupted run never charges fees twice ($type)',
        async ({ type, charge }) => {
            const organization = await new OrganizationFactory({}).create();
            const interrupt = async () => {
                const spy = vi.spyOn(Payment, 'update').mockImplementationOnce(() => {
                    throw new Error('Interrupted');
                });
                try {
                    await expect(charge()).rejects.toThrow('Interrupted');
                } finally {
                    spy.mockRestore();
                }
            };

            // Creates a new balance item
            await createPayment(organization, type);
            await interrupt();
            expect(await getPrices(organization, type)).toEqual([]);
            await charge();
            expect(await getPrices(organization, type)).toEqual([30_00]);

            // Adds to the balance item of the same day
            await createPayment(organization, type);
            await interrupt();
            expect(await getPrices(organization, type)).toEqual([30_00]);
            await charge();
            await charge();
            expect(await getPrices(organization, type)).toEqual([60_00]);
        },
    );

    test.each(crons)(
        'Two runs at the same time never charge fees twice ($type)',
        async ({ type, charge }) => {
            const organization = await new OrganizationFactory({}).create();
            await createPayment(organization, type);

            // The other run finishes after this one loaded the payments
            const getByID = Organization.getByID.bind(Organization);
            let isStarted = false;
            const spy = vi.spyOn(Organization, 'getByID').mockImplementation(async (id: string) => {
                if (id === organization.id && !isStarted) {
                    isStarted = true;
                    await charge();
                }
                return await getByID(id, true);
            });
            try {
                await expect(charge()).rejects.toThrow('already charged');
            } finally {
                spy.mockRestore();
            }
            expect(await getPrices(organization, type)).toEqual([30_00]);
        },
    );
});
