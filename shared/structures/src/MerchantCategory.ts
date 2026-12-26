import { OrganizationType } from './OrganizationType.js';

/**
 * What an organization does, for its bank and payment provider. The values are the merchant category codes (MCC) of the
 * card networks (ISO 18245), limited to what is common in Stamhoofd.
 */
export enum MerchantCategory {
    Association = '8641',
    SportsClub = '7997',
    Charity = '8398',
    School = '8211',
    Courses = '8299',
    ChildCare = '8351',
    Camps = '7032',
    Dance = '7911',
    Events = '7922',
    Music = '7929',
    Recreation = '7999',
    Religion = '8661',
    Politics = '8651',
    Government = '9399',
    MembershipOrganization = '8699',
}

export class MerchantCategoryHelper {
    static getName(category: MerchantCategory): string {
        switch (category) {
            case MerchantCategory.Association:
                return $t('%aS1');
            case MerchantCategory.SportsClub:
                return $t('%aPw');
            case MerchantCategory.Charity:
                return $t('%1OY');
            case MerchantCategory.School:
                return $t('%aKn');
            case MerchantCategory.Courses:
                return $t('%aLh');
            case MerchantCategory.ChildCare:
                return $t('%aR8');
            case MerchantCategory.Camps:
                return $t('%mZ');
            case MerchantCategory.Dance:
                return $t('%aOI');
            case MerchantCategory.Events:
                return $t('%aO4');
            case MerchantCategory.Music:
                return $t('%aOz');
            case MerchantCategory.Recreation:
                return $t('%aOr');
            case MerchantCategory.Religion:
                return $t('%aO1');
            case MerchantCategory.Politics:
                return $t('%aID');
            case MerchantCategory.Government:
                return $t('%aKu');
            case MerchantCategory.MembershipOrganization:
                return $t('%aSA');
        }
    }

    /**
     * Null when the type doesn't tell what the organization does, such as a company.
     */
    static getDefault(type: OrganizationType): MerchantCategory | null {
        switch (type) {
            case OrganizationType.Football:
            case OrganizationType.Tennis:
            case OrganizationType.Golf:
            case OrganizationType.Athletics:
            case OrganizationType.Badminton:
            case OrganizationType.Hockey:
            case OrganizationType.Cycling:
            case OrganizationType.Swimming:
            case OrganizationType.Volleyball:
            case OrganizationType.Basketball:
            case OrganizationType.Judo:
            case OrganizationType.Sport:
            case OrganizationType.HorseRiding:
            case OrganizationType.Gymnastics:
                return MerchantCategory.SportsClub;
            case OrganizationType.Youth:
            case OrganizationType.Student:
            case OrganizationType.Neighborhood:
            case OrganizationType.Nature:
            case OrganizationType.LGBTQ:
            case OrganizationType.Kids:
            case OrganizationType.ParentsCommittee:
            case OrganizationType.Culture:
            case OrganizationType.Art:
                return MerchantCategory.Association;
            case OrganizationType.Dance:
                return MerchantCategory.Dance;
            case OrganizationType.School:
                return MerchantCategory.School;
            case OrganizationType.Music:
                return MerchantCategory.Music;
            case OrganizationType.Stage:
            case OrganizationType.Events:
                return MerchantCategory.Events;
            case OrganizationType.Politics:
                return MerchantCategory.Politics;
            case OrganizationType.GoodCause:
                return MerchantCategory.Charity;
            case OrganizationType.City:
                return MerchantCategory.Government;
            case OrganizationType.Union:
            case OrganizationType.Professional:
                return MerchantCategory.MembershipOrganization;
            case OrganizationType.Business:
            case OrganizationType.Other:
                return null;
        }
    }
}
