import type { Organization } from '@stamhoofd/models';
import {
    BalanceItem,
    OrganizationFactory,
    Payment,
    Platform,
    StripeAccount,
} from '@stamhoofd/models';
import {
    Address,
    BalanceItemType,
    Company,
    PaymentMethod,
    PaymentProvider,
    PaymentStatus,
    VATExcemptReason,
} from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { Country } from '@stamhoofd/types/Country';
import { ServiceFeeHelper } from '../helpers/ServiceFeeHelper.js';
import { chargeTransferFees } from './transfer-fees.js';

describe('Cron.transfer-fees', () => {
    let membershipOrganization: Organization;

    const belgianAddress = Address.create({
        street: 'Demostraat',
        number: '12',
        postalCode: '9000',
        city: 'Gent',
        country: Country.Belgium,
    });
    const dutchAddress = Address.create({
        street: 'Demostraat',
        number: '12',
        postalCode: '1012 AB',
        city: 'Amsterdam',
        country: Country.Netherlands,
    });

    beforeAll(async () => {
        membershipOrganization = await createOrganization(
            Company.create({
                name: 'Seller',
                VATNumber: 'BE0403170701',
                address: belgianAddress,
            }),
        );
    });

    beforeEach(async () => {
        // Outside development, the cron only runs at night
        TestUtils.setEnvironment('environment', 'development');

        const platform = await Platform.getForEditing();
        platform.membershipOrganizationId = membershipOrganization.id;
        await platform.save();
    });

    const createOrganization = async (company: Company) => {
        const organization = await new OrganizationFactory({}).create();
        organization.meta.companies = [company];
        await organization.save();
        return organization;
    };

    const createBelgianOrganization = () =>
        createOrganization(Company.create({ name: 'Club', address: belgianAddress }));

    const createPayment = async (organization: Organization, price: number) => {
        const payment = new Payment();
        payment.organizationId = organization.id;
        payment.method = PaymentMethod.Bancontact;
        payment.provider = PaymentProvider.Buckaroo;
        payment.status = PaymentStatus.Succeeded;
        payment.price = price;
        await ServiceFeeHelper.setTransferFee({ payment, organization });
        await payment.save();
        return payment;
    };

    const getChargedItem = async (organization: Organization) => {
        const items = await BalanceItem.select()
            .where('type', BalanceItemType.TransferFee)
            .where('payingOrganizationId', organization.id)
            .fetch();
        expect(items).toHaveLength(1);
        return items[0];
    };

    test('VAT is only charged once on the transfer fee of a Buckaroo payment', async () => {
        const organization = await createBelgianOrganization();

        // € 0,24 + 0,2% of € 50 = € 0,34 excl. VAT
        const payment = await createPayment(organization, 50_0000);
        await chargeTransferFees();

        const item = await getChargedItem(organization);
        expect(item).toMatchObject({
            unitPrice: 34_00,
            VATPercentage: 21,
            VATIncluded: false,
            VATExcempt: null,
        });
        expect(item.priceWithVAT).toBe(41_14);

        // The fee on the payment itself is displayed including VAT, rounded to 1 cent
        expect(payment.transferFee).toBe(41_00);
        expect((await Payment.getByID(payment.id))!.transferFeeManualCharged).toBe(34_00);
    });

    test('Each fee is rounded to 1 cent before VAT is added to the total', async () => {
        const organization = await createBelgianOrganization();

        // € 0,24 + 0,2% of € 12,34 = € 0,264680 -> € 0,26 excl. VAT
        await createPayment(organization, 12_3400);
        // € 0,24 + 0,2% of € 13,34 = € 0,266680 -> € 0,27 excl. VAT
        await createPayment(organization, 13_3400);
        await chargeTransferFees();

        const item = await getChargedItem(organization);
        expect(item.unitPrice).toBe(53_00);
        expect(item.priceWithVAT).toBe(64_13);
    });

    test('The transfer fee of a Stripe payment includes VAT and is not charged separately', async () => {
        const organization = await createBelgianOrganization();

        const payment = new Payment();
        payment.method = PaymentMethod.iDEAL;
        payment.provider = PaymentProvider.Stripe;
        payment.price = 50_0000;
        await ServiceFeeHelper.setTransferFee({
            payment,
            organization,
            stripeAccount: new StripeAccount(),
        });

        // € 0,21 + 0,2% of € 50 = € 0,31 excl. VAT
        expect(payment.transferFee).toBe(38_00);
        expect(payment.transferFeeManual).toBe(0);
    });

    test('An organization that is exempt from VAT is charged the fee without VAT', async () => {
        const organization = await createOrganization(
            Company.create({
                name: 'Dutch club',
                VATNumber: 'NL004495445B01',
                address: dutchAddress,
            }),
        );

        const payment = await createPayment(organization, 50_0000);
        await chargeTransferFees();

        const item = await getChargedItem(organization);
        expect(item).toMatchObject({
            unitPrice: 34_00,
            VATExcempt: VATExcemptReason.IntraCommunityServices,
        });
        expect(item.priceWithVAT).toBe(34_00);
        expect(payment.transferFee).toBe(34_00);
    });
});
