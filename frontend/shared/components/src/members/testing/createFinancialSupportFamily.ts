import { BooleanStatus, MemberDetails, MemberWithRegistrationsBlob, OrganizationRecordsConfiguration, Platform, PlatformConfig, PlatformFamily, PlatformMember, PropertyFilter } from '@stamhoofd/structures';

export type FinancialSupportAnswer = { value: boolean; date: Date } | null;

/**
 * A family (userMode platform) with one member for each answer. The platform asks for financial support and the UiTPAS number.
 */
export function createFinancialSupportFamily(answers: FinancialSupportAnswer[]) {
    const platform = Platform.create({
        config: PlatformConfig.create({
            recordsConfiguration: OrganizationRecordsConfiguration.create({
                financialSupport: true,
                uitpasNumber: PropertyFilter.createDefault(),
            }),
        }),
    });
    const family = new PlatformFamily({ platform, contextOrganization: null });

    for (const answer of answers) {
        family.add(new PlatformMember({
            family,
            member: MemberWithRegistrationsBlob.create({
                details: MemberDetails.create({
                    firstName: 'Jan',
                    lastName: 'Peeters',
                    requiresFinancialSupport: answer ? BooleanStatus.create(answer) : null,
                }),
            }),
        }));
    }

    return { platform, members: family.members };
}
