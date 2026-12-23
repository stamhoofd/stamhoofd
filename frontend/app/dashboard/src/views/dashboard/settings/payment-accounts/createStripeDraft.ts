import type { Company, Organization, UserWithMembers } from '@stamhoofd/structures';
import { CompanyLegalFormHelper } from '@stamhoofd/structures/CompanyLegalForm.js';
import { ConnectStripeBody, StripePerson } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import { Formatter } from '@stamhoofd/utility';
import { createStripePerson } from './getStripePersonSuggestions';
import { guessMerchantCategory } from './guessMerchantCategory';

/** Longer lists don't tell Stripe more. */
const maximumWebshopNames = 3;

/**
 * The data for a new Stripe account, filled in with what we already know. The administrator checks it in the next steps.
 */
export function createStripeDraft({ organization, company, user, website, includePersons }: { organization: Organization; company: Company; user: UserWithMembers | null; website: string; includePersons: boolean }): ConnectStripeBody {
    return ConnectStripeBody.create({
        companyId: company.id,
        website,
        category: guessMerchantCategory(organization, company),
        productDescription: getProductDescription(organization),
        persons: includePersons ? getPersons(company, user) : [],
    });
}

function getProductDescription(organization: Organization): string {
    const { name, meta, webshops } = organization;
    const sentences: string[] = [];

    if (meta.packages.useMembers) {
        sentences.push($t('Leden van {name} schrijven zich online in en betalen zo hun lidgeld of deelname aan activiteiten.', { name }));
    }

    const names = webshops.filter(w => !w.isClosed()).slice(0, maximumWebshopNames).map(w => w.meta.name);
    if (names.length) {
        sentences.push($t('{name} verkoopt tickets en producten via webshops, zoals {webshops}.', { name, webshops: Formatter.joinLast(names, ', ', ' ' + $t('%M1') + ' ') }));
    }

    return sentences.join(' ') || $t('{name} ontvangt online betalingen van leden, deelnemers en klanten.', { name });
}

/** For an association or a company, the administrator adds the persons from our suggestions. */
function getPersons(company: Company, user: UserWithMembers | null): StripePerson[] {
    if (!company.resolvedLegalForm || CompanyLegalFormHelper.getStakeholders(company.resolvedLegalForm) !== 'one-person') {
        return [];
    }
    const person = user ? createStripePerson(user) : StripePerson.create({});
    person.isRepresentative = true;
    return [person];
}
