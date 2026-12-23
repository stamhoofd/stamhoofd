import type { StripePerson } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';

/**
 * What Stripe requires in Belgium and the Netherlands, besides the name, birthday, email address and home address that
 * it requires of everybody.
 */
export function getStripePersonRequirements(person: StripePerson, stakeholders: 'one-person' | 'directors' | 'directors-and-owners') {
    return {
        needsPhone: person.isRepresentative,
        needsTitle: stakeholders !== 'one-person' && (person.isRepresentative || person.isDirector),
    };
}
