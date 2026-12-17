import { BalanceItem, MemberFactory, OrganizationFactory } from '@stamhoofd/models';
import { MemberWithRegistrationsBlob } from '@stamhoofd/structures';
import { MemberCharger } from './MemberCharger.js';

describe('MemberCharger', () => {
    test('An anonymized member is not charged', async () => {
        const organization = await new OrganizationFactory({}).create();
        const member = await new MemberFactory({}).create();
        const anonymizedMember = await new MemberFactory({}).create();

        await MemberCharger.chargeMany({
            chargingOrganizationId: organization.id,
            membersToCharge: [
                MemberWithRegistrationsBlob.create({ id: member.id }),
                MemberWithRegistrationsBlob.create({
                    id: anonymizedMember.id,
                    anonymizedAt: new Date(),
                }),
            ],
            price: 10_0000,
            name: 'Kamp',
            description: null,
            VATPercentage: null,
            VATIncluded: true,
            VATExcempt: null,
            dueAt: null,
            createdAt: null,
        });

        const balanceItems = await BalanceItem.select()
            .where('organizationId', organization.id)
            .fetch();
        expect(balanceItems.map((b) => b.memberId)).toEqual([member.id]);
    });
});
