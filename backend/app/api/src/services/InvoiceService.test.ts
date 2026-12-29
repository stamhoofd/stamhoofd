import { EmailMocker } from '@stamhoofd/email';
import type { Organization } from '@stamhoofd/models';
import { EmailTemplateFactory, Invoice, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { Company, EmailTemplateType, PaymentCustomer, Permissions } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { InvoiceService } from './InvoiceService.js';

describe('InvoiceService', () => {
    describe('sendCustomerEmail', () => {
        const sendInvoiceTo = async (
            customer: PaymentCustomer,
            payingOrganization?: Organization,
        ) => {
            const organization = await new OrganizationFactory({}).create();
            await new EmailTemplateFactory({
                organization,
                type: EmailTemplateType.InvoicePaid,
            }).create();

            const invoice = new Invoice();
            invoice.organizationId = organization.id;
            invoice.number = '1';
            invoice.customer = customer;
            invoice.payingOrganizationId = payingOrganization?.id ?? null;
            await invoice.save();

            const before = (await EmailMocker.transactional.getSucceededEmails()).length;
            await InvoiceService.sendCustomerEmail(invoice, organization);
            return (await EmailMocker.transactional.getSucceededEmails())
                .slice(before)
                .map((email) => email.to);
        };

        test('only emails the accounting address of the company when it has one', async () => {
            const recipients = await sendInvoiceTo(
                PaymentCustomer.create({
                    email: 'payer@example.com',
                    company: Company.create({
                        name: 'Paying club',
                        administrationEmail: 'accounting@example.com',
                    }),
                }),
            );

            expect(recipients).toEqual(['accounting@example.com']);
        });

        test('emails the payer when the company has no accounting address', async () => {
            const recipients = await sendInvoiceTo(
                PaymentCustomer.create({
                    email: 'payer@example.com',
                    company: Company.create({ name: 'Paying club' }),
                }),
            );

            expect(recipients).toEqual(['payer@example.com']);
        });

        test('emails an admin of the paying organization when the customer has no address', async () => {
            const payingOrganization = await new OrganizationFactory({}).create();
            const admin = await new UserFactory({
                organization: payingOrganization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const recipients = await sendInvoiceTo(
                PaymentCustomer.create({ company: Company.create({ name: 'Paying club' }) }),
                payingOrganization,
            );

            expect(recipients).toEqual([admin.email]);
        });
    });
});
