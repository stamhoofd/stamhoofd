import type { Organization } from '@stamhoofd/models';
import {
    AuditLog,
    BalanceItem,
    BalanceItemFactory,
    Email,
    EmailRecipient,
    EncryptedData,
    EncryptedDataKey,
    EncryptionKey,
    Invoice,
    Member,
    MemberFactory,
    Order,
    OrderFactory,
    Organization as OrganizationModel,
    OrganizationFactory,
    Payment,
    Platform,
    Registration,
    RegistrationFactory,
    STInvoice,
    User,
    UserFactory,
    Webshop,
    WebshopFactory,
} from '@stamhoofd/models';
import {
    BalanceItemRelation,
    BalanceItemRelationType,
    BalanceItemType,
    Cart,
    CartItem,
    Company,
    Customer,
    EmailStatus,
    OrderData,
    OrganizationEmail,
    PaymentCustomer,
    PaymentMethod,
    PaymentStatus,
    Permissions,
    Product,
    ProductPrice,
    RecordSettings,
    RecordTextAnswer,
    STInvoiceMeta,
    TranslatedString,
    UitpasNumberAndPrice,
} from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { EncryptionKeyTestHelper } from '../../tests/helpers/EncryptionKeyTestHelper.js';
import { replayDeletionLog } from '../crons/replay-deletion-log.js';
import { OrganizationAnonymizationService } from './OrganizationAnonymizationService.js';

describe('OrganizationAnonymizationService', () => {
    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'organization');
    });

    afterEach(async () => {
        const platform = await Platform.getForEditing();
        platform.membershipOrganizationId = null;
        await platform.save();
    });

    /**
     * Creates the personal data an organization typically has: an admin, a member with a registration,
     * an order, a payment, a balance item, an email and an audit log.
     */
    async function createData(organization: Organization) {
        const admin = await new UserFactory({
            organization,
            firstName: 'Ada',
            lastName: 'Admin',
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        const member = await new MemberFactory({ organization }).create();
        const registration = await new RegistrationFactory({ member, organization }).create();

        const webshop = await new WebshopFactory({ organizationId: organization.id }).create();
        webshop.privateMeta.notificationEmails = ['john.doe@example.com'];
        await webshop.save();
        const order = await new OrderFactory({
            webshop,
            data: OrderData.create({
                customer: Customer.create({
                    firstName: 'John',
                    lastName: 'Doe',
                    email: 'john.doe@example.com',
                }),
                cart: Cart.create({
                    items: [
                        CartItem.create({
                            product: Product.create({ name: 'Ticket' }),
                            productPrice: ProductPrice.create({}),
                            uitpasNumbers: [
                                UitpasNumberAndPrice.create({
                                    uitpasNumber: '0900000330317',
                                    price: 0,
                                }),
                            ],
                        }),
                    ],
                }),
                paymentMethod: PaymentMethod.Transfer,
            }),
        }).create();

        const payment = new Payment();
        payment.organizationId = organization.id;
        payment.method = PaymentMethod.Transfer;
        payment.status = PaymentStatus.Succeeded;
        payment.price = 10_0000;
        payment.customer = PaymentCustomer.create({ firstName: 'John', lastName: 'Doe' });
        payment.iban = 'BE68539007547034';
        payment.ibanName = 'John Doe';
        payment.transferDescription = 'John john.doe@example.com';
        payment.adminUserId = admin.id;
        await payment.save();

        const balanceItem = await new BalanceItemFactory({
            organizationId: organization.id,
            memberId: member.id,
            type: BalanceItemType.Registration,
            amount: 1,
            unitPrice: 10_0000,
            description: 'Free text about John',
            name: 'John Doe bij Group',
            relations: new Map([
                [
                    BalanceItemRelationType.Member,
                    BalanceItemRelation.create({
                        id: member.id,
                        name: new TranslatedString('John Doe'),
                    }),
                ],
                [
                    BalanceItemRelationType.Group,
                    BalanceItemRelation.create({
                        id: registration.groupId,
                        name: new TranslatedString('Group'),
                    }),
                ],
            ]),
        }).create();

        const email = new Email();
        email.subject = 'Subject';
        email.status = EmailStatus.Sent;
        email.text = 'Text';
        email.html = '<p>Text</p>';
        email.json = {};
        email.organizationId = organization.id;
        email.sentAt = new Date();
        await email.save();

        const recipient = new EmailRecipient();
        recipient.emailId = email.id;
        recipient.organizationId = organization.id;
        recipient.memberId = member.id;
        recipient.userId = admin.id;
        recipient.email = admin.email;
        await recipient.save();

        const duplicate = new EmailRecipient();
        duplicate.emailId = email.id;
        duplicate.organizationId = organization.id;
        duplicate.email = admin.email;
        duplicate.duplicateOfRecipientId = recipient.id;
        await duplicate.save();

        const auditLog = new AuditLog();
        auditLog.organizationId = organization.id;
        auditLog.userId = admin.id;
        auditLog.description = 'Changed John Doe';
        await auditLog.save();

        return {
            admin,
            member,
            webshop,
            registration,
            order,
            payment,
            balanceItem,
            email,
            auditLog,
        };
    }

    test('removes the personal data of the organization and keeps the organization itself', async () => {
        const organization = await new OrganizationFactory({ domain: 'example.org' }).create();
        organization.privateMeta.emails.push(
            OrganizationEmail.create({ name: 'Ada', email: 'ada@example.org' }),
        );
        // An answer to a questionnaire of the platform
        const answer = RecordTextAnswer.create({
            settings: RecordSettings.create({ name: TranslatedString.create('Contactpersoon') }),
            value: 'Ada Lovelace',
        });
        organization.privateMeta.recordAnswers.set(answer.settings.id, answer);
        await organization.save();

        const data = await createData(organization);

        await OrganizationAnonymizationService.anonymize(organization);

        // Deleted
        expect(await User.getByID(data.admin.id)).toBeUndefined();
        expect(await Member.getByID(data.member.id)).toBeUndefined();
        expect(await Registration.getByID(data.registration.id)).toBeUndefined();
        expect(await Email.getByID(data.email.id)).toBeUndefined();
        expect(await EmailRecipient.select().where('organizationId', organization.id).count()).toBe(
            0,
        );
        expect(await AuditLog.select().where('organizationId', organization.id).count()).toBe(0);

        // Anonymized
        const order = (await Order.getByID(data.order.id))!;
        expect(order.data.customer.firstName).toBe('');
        expect(order.data.customer.lastName).toBe('');
        expect(order.data.customer.email).toBe('');
        expect(order.data.cart.items[0].uitpasNumbers).toHaveLength(0);
        expect(order.number).toBe(data.order.number);
        expect(
            (await Webshop.getByID(data.webshop.id))!.privateMeta.notificationEmails,
        ).toHaveLength(0);

        const payment = (await Payment.getByID(data.payment.id))!;
        expect(payment.customer).toBeNull();
        expect(payment.iban).toBeNull();
        expect(payment.ibanName).toBeNull();
        expect(payment.transferDescription).toBeNull();
        expect(payment.adminUserId).toBeNull();
        expect(payment.price).toBe(10_0000);

        const balanceItem = (await BalanceItem.getByID(data.balanceItem.id))!;
        expect(balanceItem.memberId).toBeNull();
        expect(balanceItem.description).toBe('');
        expect(balanceItem.name).toBe('');
        expect(balanceItem.relations.has(BalanceItemRelationType.Member)).toBe(false);
        expect(balanceItem.relations.has(BalanceItemRelationType.Group)).toBe(true);
        expect(balanceItem.unitPrice).toBe(10_0000);

        // The organization is kept
        const saved = (await OrganizationModel.getByID(organization.id))!;
        expect(saved.name).toBe(organization.name);
        expect(saved.address.toString()).toBe(organization.address.toString());
        expect(saved.active).toBe(false);
        expect(saved.anonymizedAt).not.toBeNull();
        expect(saved.registerDomain).toBeNull();
        expect(saved.privateMeta.emails).toHaveLength(0);
        expect(saved.privateMeta.recordAnswers.size).toBe(0);
    });

    test('does not touch other organizations', async () => {
        const organization = await new OrganizationFactory({}).create();
        const other = await new OrganizationFactory({}).create();
        await createData(organization);
        const otherData = await createData(other);

        await OrganizationAnonymizationService.anonymize(organization);

        expect(await User.getByID(otherData.admin.id)).toBeDefined();
        expect(await Member.getByID(otherData.member.id)).toBeDefined();
        expect(await Registration.getByID(otherData.registration.id)).toBeDefined();
        expect(await Email.getByID(otherData.email.id)).toBeDefined();
        expect(await AuditLog.getByID(otherData.auditLog.id)).toBeDefined();

        const order = (await Order.getByID(otherData.order.id))!;
        expect(order.data.customer.firstName).toBe('John');

        const payment = (await Payment.getByID(otherData.payment.id))!;
        expect(payment.ibanName).toBe('John Doe');

        const balanceItem = (await BalanceItem.getByID(otherData.balanceItem.id))!;
        expect(balanceItem.relations.has(BalanceItemRelationType.Member)).toBe(true);
        expect((await OrganizationModel.getByID(other.id))!.active).toBe(true);
    });

    test('removes the security keys and encrypted data of the organization only', async () => {
        const platformKey = await EncryptionKeyTestHelper.createKey(null);

        async function createEncryptedData(organization: Organization | null) {
            const key = organization
                ? await EncryptionKeyTestHelper.createKey(organization)
                : platformKey;
            const data = new EncryptedData();
            data.organizationId = organization?.id ?? null;
            await data.save();

            // Data of an organization is also wrapped for the keys of the platform
            for (const keyId of new Set([key.id, platformKey.id])) {
                const wrap = new EncryptedDataKey();
                wrap.dataId = data.id;
                wrap.keyId = keyId;
                wrap.algorithm = 1;
                wrap.wrappedKey = 'wrapped';
                await wrap.save();
            }
            return { key, data };
        }

        async function countWraps(data: EncryptedData) {
            return await EncryptedDataKey.select().where('dataId', data.id).count();
        }

        const organization = await new OrganizationFactory({}).create();
        const other = await new OrganizationFactory({}).create();
        const own = await createEncryptedData(organization);
        const ofOther = await createEncryptedData(other);
        const ofPlatform = await createEncryptedData(null);

        await OrganizationAnonymizationService.anonymize(organization);

        expect(await EncryptionKey.getByID(own.key.id)).toBeUndefined();
        expect(await EncryptedData.getByID(own.data.id)).toBeUndefined();
        expect(await countWraps(own.data)).toBe(0);

        expect(await EncryptionKey.getByID(ofOther.key.id)).toBeDefined();
        expect(await EncryptedData.getByID(ofOther.data.id)).toBeDefined();
        expect(await countWraps(ofOther.data)).toBe(2);

        expect(await EncryptionKey.getByID(platformKey.id)).toBeDefined();
        expect(await EncryptedData.getByID(ofPlatform.data.id)).toBeDefined();
        expect(await countWraps(ofPlatform.data)).toBe(1);
    });

    test('keeps what the organization owes and paid to the selling organization', async () => {
        const seller = await new OrganizationFactory({}).create();
        const organization = await new OrganizationFactory({}).create();
        const data = await createData(organization);

        const balanceItem = await new BalanceItemFactory({
            organizationId: seller.id,
            payingOrganizationId: organization.id,
            userId: data.admin.id,
            type: BalanceItemType.STPackage,
            amount: 1,
            unitPrice: 59_0000,
            description: 'Package',
        }).create();

        const payment = new Payment();
        payment.organizationId = seller.id;
        payment.payingOrganizationId = organization.id;
        payment.payingUserId = data.admin.id;
        payment.method = PaymentMethod.Transfer;
        payment.status = PaymentStatus.Succeeded;
        payment.price = 59_0000;
        payment.customer = PaymentCustomer.create({
            firstName: 'Ada',
            lastName: 'Admin',
            email: data.admin.email,
            company: Company.create({ name: 'Company name' }),
        });
        await payment.save();

        await OrganizationAnonymizationService.anonymize(organization);

        const savedItem = (await BalanceItem.getByID(balanceItem.id))!;
        expect(savedItem.payingOrganizationId).toBe(organization.id);
        expect(savedItem.description).toBe('Package');
        expect(savedItem.userId).toBeNull();

        const savedPayment = (await Payment.getByID(payment.id))!;
        expect(savedPayment.payingOrganizationId).toBe(organization.id);
        expect(savedPayment.payingUserId).toBeNull();
        expect(savedPayment.price).toBe(59_0000);
        expect(savedPayment.customer?.company?.name).toBe('Company name');
        expect(savedPayment.customer?.firstName).toBeNull();
        expect(savedPayment.customer?.email).toBeNull();
    });

    test('deletes the invoices of the organization and keeps the invoices of the selling organization', async () => {
        const seller = await new OrganizationFactory({}).create();
        const organization = await new OrganizationFactory({}).create();

        const ownInvoice = new Invoice();
        ownInvoice.organizationId = organization.id;
        await ownInvoice.save();

        const sellerInvoice = new Invoice();
        sellerInvoice.organizationId = seller.id;
        sellerInvoice.payingOrganizationId = organization.id;
        sellerInvoice.ipAddress = '203.0.113.5';
        sellerInvoice.userAgent = 'Browser';
        await sellerInvoice.save();

        // The seller of a legacy invoice is not writable
        const legacyInvoice = Object.assign(new STInvoice(), { organizationId: seller.id });
        legacyInvoice.payingOrganizationId = organization.id;
        legacyInvoice.meta = STInvoiceMeta.create({
            companyName: 'Company name',
            companyContact: 'Ada Admin',
            companyAddress: organization.address,
            ipAddress: '203.0.113.5',
            userAgent: 'Browser',
        });
        await legacyInvoice.save();

        const otherInvoice = new Invoice();
        otherInvoice.organizationId = seller.id;
        otherInvoice.payingOrganizationId = (await new OrganizationFactory({}).create()).id;
        otherInvoice.ipAddress = '203.0.113.5';
        await otherInvoice.save();

        await OrganizationAnonymizationService.anonymize(organization);

        expect(await Invoice.getByID(ownInvoice.id)).toBeUndefined();

        const saved = (await Invoice.getByID(sellerInvoice.id))!;
        expect(saved.payingOrganizationId).toBe(organization.id);
        expect(saved.ipAddress).toBeNull();
        expect(saved.userAgent).toBeNull();
        expect((await Invoice.getByID(otherInvoice.id))!.ipAddress).toBe('203.0.113.5');

        const savedLegacy = (await STInvoice.getByID(legacyInvoice.id))!;
        expect(savedLegacy.meta.ipAddress).toBeNull();
        expect(savedLegacy.meta.userAgent).toBeNull();
        expect(savedLegacy.meta.companyName).toBe('Company name');
    });

    test('refuses to anonymize the organization that sells the packages', async () => {
        const seller = await new OrganizationFactory({}).create();
        const platform = await Platform.getForEditing();
        platform.membershipOrganizationId = seller.id;
        await platform.save();

        await expect(OrganizationAnonymizationService.anonymize(seller)).rejects.toThrow(
            'Cannot anonymize an organization that charges other organizations',
        );
        expect((await OrganizationModel.getByID(seller.id))!.anonymizedAt).toBeNull();
    });

    test('is not supported in platform mode', async () => {
        TestUtils.setEnvironment('userMode', 'platform');
        const organization = await new OrganizationFactory({}).create();

        await expect(OrganizationAnonymizationService.anonymize(organization)).rejects.toThrow(
            'Anonymizing an organization is not supported in platform mode',
        );
    });

    test('refuses to anonymize an organization that charges other organizations', async () => {
        const seller = await new OrganizationFactory({}).create();
        const organization = await new OrganizationFactory({}).create();
        const member = await new MemberFactory({ organization: seller }).create();

        await new BalanceItemFactory({
            organizationId: seller.id,
            payingOrganizationId: organization.id,
            amount: 1,
            unitPrice: 59_0000,
        }).create();

        await expect(OrganizationAnonymizationService.anonymize(seller)).rejects.toThrow(
            'Cannot anonymize an organization that charges other organizations',
        );
        expect(await Member.getByID(member.id)).toBeDefined();
    });

    test('an account that does not belong to the organization only loses its access', async () => {
        const organization = await new OrganizationFactory({}).create();
        const other = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            globalPermissions: Permissions.create({ level: PermissionLevel.Read }),
        }).create();
        user.permissions!.organizationPermissions.set(
            organization.id,
            Permissions.create({ level: PermissionLevel.Full }),
        );
        user.permissions!.organizationPermissions.set(
            other.id,
            Permissions.create({ level: PermissionLevel.Full }),
        );
        await user.save();

        await OrganizationAnonymizationService.anonymize(organization);

        const saved = (await User.getByID(user.id))!;
        expect(saved.permissions!.organizationPermissions.has(organization.id)).toBe(false);
        expect(saved.permissions!.organizationPermissions.has(other.id)).toBe(true);
    });

    test('anonymizes the organization again when a backup brought its data back', async () => {
        const organization = await new OrganizationFactory({}).create();
        await OrganizationAnonymizationService.anonymize(organization);

        // Restore the backup
        organization.anonymizedAt = null;
        await organization.save();
        const member = await new MemberFactory({ organization }).create();

        await replayDeletionLog(new Date());

        expect(await Member.getByID(member.id)).toBeUndefined();
        expect((await OrganizationModel.getByID(organization.id))!.anonymizedAt).not.toBeNull();
    });

    test('a dry run keeps an organization that a backup brought back', async () => {
        const organization = await new OrganizationFactory({}).create();
        await OrganizationAnonymizationService.anonymize(organization);

        // Restore the backup
        organization.anonymizedAt = null;
        await organization.save();
        const member = await new MemberFactory({ organization }).create();

        await replayDeletionLog(new Date(), { dryRun: true });

        expect(await Member.getByID(member.id)).toBeDefined();
        expect((await OrganizationModel.getByID(organization.id))!.anonymizedAt).toBeNull();
    });

    test('can run again for an organization that is already anonymized', async () => {
        const organization = await new OrganizationFactory({}).create();
        await createData(organization);

        await OrganizationAnonymizationService.anonymize(organization);
        await OrganizationAnonymizationService.anonymize(organization);

        expect((await OrganizationModel.getByID(organization.id))!.anonymizedAt).not.toBeNull();
    });
});
