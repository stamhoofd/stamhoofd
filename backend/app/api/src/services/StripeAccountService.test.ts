import { OrganizationFactory, StripeAccount } from '@stamhoofd/models';

import { StripeMocker } from '../../tests/helpers/StripeMocker.js';
import { StripeAccountService } from './StripeAccountService.js';

describe('StripeAccountService', () => {
    test('changes at the same moment are all kept', async () => {
        const organization = await new OrganizationFactory({}).create();
        const { id } = await new StripeMocker().createStripeAccount(organization.id);

        await Promise.all([
            StripeAccountService.change(id, ({ meta }) => {
                meta.pendingDisplayName = 'Kampwinkel';
            }),
            StripeAccountService.change(id, (account) => {
                account.setMetaFromStripeAccount({
                    details_submitted: true,
                    charges_enabled: true,
                    // A problem is removed when the status of its capability changed
                    capabilities: Object.fromEntries(account.meta.capabilities),
                });
            }),
            StripeAccountService.change(id, (account) => {
                account.setCapabilityProblems([{ id: 'ideal_payments', status: 'inactive' }]);
            }),
        ]);

        const { meta } = (await StripeAccount.getByID(id))!;
        expect(meta.pendingDisplayName).toBe('Kampwinkel');
        expect(meta.details_submitted).toBe(true);
        expect([...meta.capability_problems.keys()]).toEqual(['ideal_payments']);
    });
});
