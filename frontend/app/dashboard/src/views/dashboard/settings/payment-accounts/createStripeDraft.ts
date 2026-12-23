import type { Company, Organization, UserWithMembers } from '@stamhoofd/structures';
import { CompanyLegalFormHelper } from '@stamhoofd/structures/CompanyLegalForm.js';
import { ConnectStripeBody, StripePerson } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import { Formatter } from '@stamhoofd/utility';
import { getDefaultStripeRole } from './getStripePersonRequirements';
import { createCurrentStripePerson } from './getStripePersonSuggestions';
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
        persons: includePersons ? getPersons(organization, company, user) : [],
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

/** The current user is the representative by default: this person most often also completes the registration at Stripe. */
function getPersons(organization: Organization, company: Company, user: UserWithMembers | null): StripePerson[] {
    const stakeholders = company.resolvedLegalForm && CompanyLegalFormHelper.getStakeholders(company.resolvedLegalForm);
    if (!stakeholders) {
        return [];
    }
    const person = createCurrentStripePerson(user, organization) ?? (stakeholders === 'one-person' ? StripePerson.create({}) : null);
    return person ? [person.patch({ ...getDefaultStripeRole(stakeholders), isRepresentative: true })] : [];
}
