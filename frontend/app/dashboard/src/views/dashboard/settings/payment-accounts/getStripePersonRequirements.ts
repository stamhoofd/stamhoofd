import type { CompanyStakeholders } from '@stamhoofd/structures/CompanyLegalForm.js';
import type { StripePerson } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';

/**
 * What Stripe requires in Belgium and the Netherlands, besides the name, birthday, email address and home address that
 * it requires of everybody.
 */
export function getStripePersonRequirements(person: StripePerson, stakeholders: CompanyStakeholders) {
    return {
        needsPhone: person.isRepresentative,
        needsTitle: stakeholders !== 'one-person' && (person.isRepresentative || person.isDirector),
    };
}

/** In a company, somebody can also only be an owner. */
export function getDefaultStripeRole(stakeholders: CompanyStakeholders) {
    const isDirector = stakeholders === 'directors' || stakeholders === 'only-directors';
    return { isDirector, title: isDirector ? $t('Bestuurder') : null };
}
