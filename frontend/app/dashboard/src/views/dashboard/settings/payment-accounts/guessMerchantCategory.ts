import type { Company, Organization } from '@stamhoofd/structures';
import { CompanyLegalForm } from '@stamhoofd/structures/CompanyLegalForm.js';
import { MerchantCategory, MerchantCategoryHelper } from '@stamhoofd/structures/MerchantCategory.js';

/** Parts of a name, in the order in which we check them: a 'dansschool' is not a school. */
const nameParts: [MerchantCategory, RegExp][] = [
    [MerchantCategory.Dance, /dans|dance|ballet/],
    [MerchantCategory.Association, /scout|chiro|gidsen|\bksa\b|\bklj\b|jeugdhuis|jeugdbeweging|oudercomit|ouderraad|ouderver|studenten|buurt|wijkcomit/],
    [MerchantCategory.Music, /harmonie|fanfare|orkest|\bkoor\b|muziek|brassband/],
    [MerchantCategory.ChildCare, /kinderopvang|crèche|kinderdagverblijf|buitenschoolse/],
    [MerchantCategory.Camps, /kampen|zomerkamp|speelplein/],
    [MerchantCategory.SportsClub, /sport|voetbal|tennis|padel|volley|basket|korfbal|hockey|judo|karate|gymnas|turn(club|kring|ver)|atletiek|zwem|wieler|\bfc\b|\bkfc\b|\bvc\b|\bbbc\b/],
    [MerchantCategory.School, /school|atheneum|college|lyceum|instituut|universiteit/],
    [MerchantCategory.Courses, /academie|academy|opleiding|cursus|vorming/],
    [MerchantCategory.Events, /festival|theater|toneel|event|concert|cultuurcentrum/],
    [MerchantCategory.Religion, /parochie|\bkerk|moskee|synagoge/],
    [MerchantCategory.Government, /^(gemeente|stad|provincie|ocmw)\b/],
];

/**
 * Null when nothing tells us what the organization does.
 */
export function guessMerchantCategory(organization: Organization, company: Company): MerchantCategory | null {
    const fromType = MerchantCategoryHelper.getDefault(organization.meta.type);
    if (fromType) {
        return fromType;
    }

    const legalForm = company.resolvedLegalForm;
    if (legalForm === CompanyLegalForm.ReligiousOrganization) {
        return MerchantCategory.Religion;
    }

    const names = [organization.name, company.name].map(n => n.toLowerCase());
    const fromName = nameParts.find(([, part]) => names.some(n => part.test(n)));
    if (fromName) {
        return fromName[0];
    }

    if (legalForm === CompanyLegalForm.PublicBody) {
        return MerchantCategory.Government;
    }
    if (organization.webshops.some(w => w.meta.hasTickets || w.meta.isTicketBased)) {
        return MerchantCategory.Events;
    }
    if (organization.meta.packages.useMembers) {
        return MerchantCategory.MembershipOrganization;
    }
    if (legalForm === CompanyLegalForm.Association || legalForm === CompanyLegalForm.UnincorporatedAssociation) {
        return MerchantCategory.Association;
    }
    return null;
}
