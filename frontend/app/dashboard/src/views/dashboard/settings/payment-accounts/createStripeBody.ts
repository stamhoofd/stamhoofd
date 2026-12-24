import type { Company, Organization, UserWithMembers } from '@stamhoofd/structures';
import type { CompanyLegalForm } from '@stamhoofd/structures/CompanyLegalForm.js';
import { CompanyLegalFormHelper } from '@stamhoofd/structures/CompanyLegalForm.js';
import { ConnectStripeBody, StripePerson } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import { Formatter } from '@stamhoofd/utility';
import { createCurrentStripePerson } from './getStripePersonSuggestions';
import { guessMerchantCategory } from './guessMerchantCategory';

/** Longer lists don't tell Stripe more. */
const maximumWebshopNames = 3;

/**
 * The data for a new Stripe account, filled in with what we already know. The administrator checks it in the next steps.
 */
export function createStripeBody({ organization, company, user, website, includePersons }: { organization: Organization; company: Company; user: UserWithMembers | null; website: string; includePersons: boolean }): ConnectStripeBody {
    return ConnectStripeBody.create({
        companyId: company.id,
        website,
        category: guessMerchantCategory(organization, company),
        productDescription: getProductDescription(organization),
        persons: includePersons ? getInitialPersons(organization, company, user) : [],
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

/** We only know the person of a one-person business. The administrator adds the directors and owners. */
export function getInitialPersons(organization: Organization, company: Company, user: UserWithMembers | null): StripePerson[] {
    const stakeholders = company.resolvedLegalForm && CompanyLegalFormHelper.getStakeholders(company.resolvedLegalForm);
    if (!stakeholders) {
        return [];
    }
    if (stakeholders !== 'one-person') {
        return [];
    }
    const person = createCurrentStripePerson(user, organization) ?? StripePerson.create({});
    return [person.patch({ isRepresentative: true })];
}

/** The persons who are still right after the legal form of the company changed. */
export function getPersonsForLegalForm({ persons, previousLegalForm, organization, company, user }: { persons: StripePerson[]; previousLegalForm: CompanyLegalForm | null; organization: Organization; company: Company; user: UserWithMembers | null }): StripePerson[] {
    const legalForm = company.resolvedLegalForm;
    const previous = previousLegalForm && CompanyLegalFormHelper.getStakeholders(previousLegalForm);
    const stakeholders = legalForm && CompanyLegalFormHelper.getStakeholders(legalForm);
    if (previous === stakeholders) {
        return persons;
    }
    if (previous === 'directors' && stakeholders === 'directors-and-owners') {
        return persons;
    }
    if (previous === 'directors-and-owners' && stakeholders === 'directors') {
        return persons.filter(p => p.title !== null || p.isRepresentative).map(p => p.patch({ isOwner: false }));
    }
    return getInitialPersons(organization, company, user);
}
