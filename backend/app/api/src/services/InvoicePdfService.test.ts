import { Invoice, OrganizationFactory } from '@stamhoofd/models';
import { Address, Company, PaymentCustomer } from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import { InvoicePdfService } from './InvoicePdfService.js';

describe('InvoicePdfService', () => {
    describe('customer numbers', () => {
        const render = async (
            country: Country,
            numbers: { VATNumber?: string; companyNumber?: string },
        ) => {
            const organization = await new OrganizationFactory({}).create();
            const invoice = new Invoice();
            invoice.organizationId = organization.id;
            invoice.customer = PaymentCustomer.create({
                company: Company.create({
                    name: 'Paying club',
                    address: Address.create({
                        street: 'Kerkstraat',
                        number: '1',
                        postalCode: country === Country.Belgium ? '9000' : '1011 AB',
                        city: country === Country.Belgium ? 'Gent' : 'Amsterdam',
                        country,
                    }),
                    ...numbers,
                }),
            });
            await invoice.save();
            return await InvoicePdfService.generateHtml(invoice);
        };

        test('a Belgian company with a VAT number only shows the VAT number', async () => {
            const html = await render(Country.Belgium, {
                VATNumber: 'BE0123456749',
                companyNumber: '0123456749',
            });
            expect(html).toContain('<p>BE0123456749</p>');
            expect(html).not.toContain('<p>0123456749</p>');
        });

        test('a Belgian company without a VAT number shows the company number', async () => {
            const html = await render(Country.Belgium, { companyNumber: '0123456749' });
            expect(html).toContain('<p>0123456749</p>');
        });

        test('a Dutch company shows both the KVK number and the VAT number', async () => {
            const html = await render(Country.Netherlands, {
                VATNumber: 'NL123456782B12',
                companyNumber: '12345678',
            });
            expect(html).toContain('<p>12345678</p>');
            expect(html).toContain('<p>BTW: NL123456782B12</p>');
        });
    });
});
