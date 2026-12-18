import { Organization, OrganizationFactory } from '@stamhoofd/models';

import { SenderAddressService } from './SenderAddressService.js';

describe('SenderAddressService', () => {
    describe('getFrom', () => {
        it('Sends from an address with the code of the sender', async () => {
            const organization = await new OrganizationFactory({}).create();

            const from = await SenderAddressService.getFrom(organization, {
                sender: { email: 'sender@gmail.com', name: 'Sender' },
                type: 'broadcast',
            });

            expect(from).toEqual({
                email:
                    'noreply-' +
                    organization.uri +
                    '+' +
                    SenderAddressService.getSenderCode('sender@gmail.com') +
                    '@stamhoofd.email',
                name: 'Sender',
            });
        });

        it('Leaves out the code when the address would get too long', async () => {
            const organization = await new OrganizationFactory({
                uri: 'a-very-long-organization-uri-that-fills-the-local-part-' + Date.now(),
            }).create();

            const from = await SenderAddressService.getFrom(organization, {
                sender: { email: 'sender@gmail.com', name: null },
                type: 'broadcast',
            });

            expect(from).toEqual({
                email: 'noreply-' + organization.uri + '@stamhoofd.email',
                name: organization.name,
            });
        });
    });

    describe('Organization.getByEmail', () => {
        it('Finds the organization of an address with a sender code', async () => {
            const organization = await new OrganizationFactory({}).create();
            const from = await SenderAddressService.getFrom(organization, {
                sender: { email: 'sender@gmail.com' },
                type: 'broadcast',
            });

            const found = await Organization.getByEmail(from.email);
            expect(found?.id).toBe(organization.id);
        });
    });
});
