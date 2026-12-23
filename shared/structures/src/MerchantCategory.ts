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
                return $t('Jeugdbeweging, buurt- of andere vereniging');
            case MerchantCategory.SportsClub:
                return $t('Sportclub');
            case MerchantCategory.Charity:
                return $t('Goed doel');
            case MerchantCategory.School:
                return $t('School');
            case MerchantCategory.Courses:
                return $t('Cursussen en opleidingen');
            case MerchantCategory.ChildCare:
                return $t('Kinderopvang');
            case MerchantCategory.Camps:
                return $t('Kampen');
            case MerchantCategory.Dance:
                return $t('Dansschool');
            case MerchantCategory.Events:
                return $t('Theater, evenementen en ticketverkoop');
            case MerchantCategory.Music:
                return $t('Muziekvereniging of orkest');
            case MerchantCategory.Recreation:
                return $t('Vrije tijd en recreatie');
            case MerchantCategory.Religion:
                return $t('Religieuze organisatie');
            case MerchantCategory.Politics:
                return $t('Politieke organisatie');
            case MerchantCategory.Government:
                return $t('Gemeente of andere overheid');
            case MerchantCategory.MembershipOrganization:
                return $t('Andere organisatie met leden');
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
