import type { MemberDetails, Organization, User, UserWithMembers } from '@stamhoofd/structures';
import { StripePerson } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { Sorter } from '@stamhoofd/utility';

/** An organization can have a lot of administrators. */
const maximumSuggestions = 5;

/**
 * The administrators who are most likely behind the organization, starting with the current user. Every person has the
 * id of the user, so we can tell who is already added.
 */
export function getStripePersonSuggestions({ organization, user, admins, members }: { organization: Organization; user: UserWithMembers | null; admins: User[]; members: { id: string; details: MemberDetails }[] }): StripePerson[] {
    const currentPerson = createCurrentStripePerson(user, organization);
    const suggestions = currentPerson ? [currentPerson] : [];

    const others = admins
        .filter((admin) => {
            const permissions = getPermissions(admin, organization);
            return admin.id !== user?.id && !!admin.firstName && !!admin.lastName
                && (permissions?.level === PermissionLevel.Full || !!permissions?.responsibilities.length);
        })
        .sort((a, b) => Sorter.byStringValue(a.name ?? '', b.name ?? ''));
    for (const admin of others) {
        const person = createStripePerson(admin, members);
        // Some people have an account for each of their email addresses
        if (!suggestions.some(s => isSameName(s, person))) {
            suggestions.push(person);
        }
    }
    return suggestions.slice(0, maximumSuggestions);
}

/** Null for employees of the platform, who can also open these settings. */
export function createCurrentStripePerson(user: UserWithMembers | null, organization: Organization): StripePerson | null {
    return user && getPermissions(user, organization) ? createStripePerson(user, user.members.members) : null;
}

/** The current user most often also completes the registration at Stripe. */
export function guessStripeRepresentative(persons: StripePerson[], user: UserWithMembers | null): StripePerson | null {
    return persons.find(p => p.isRepresentative)
        ?? findStripePerson(persons, user)
        ?? persons[0]
        ?? null;
}

/** The name or email address can be typed by hand, so don't compare the id. */
function findStripePerson(persons: StripePerson[], user: UserWithMembers | null): StripePerson | null {
    const email = user?.email.toLowerCase();
    return persons.find(p => user && (isSameName(p, user) || p.email?.toLowerCase() === email)) ?? null;
}

/** Null when the current user is one of the directors, or an employee of the platform. */
export function getStripeRepresentativeWithoutTitle(persons: StripePerson[], user: UserWithMembers | null, organization: Organization): StripePerson | null {
    const known = findStripePerson(persons.filter(isStripeStakeholder), user);
    if (known) {
        return known.title === null ? known : null;
    }
    const chosen = persons.find(p => !isStripeStakeholder(p));
    if (chosen) {
        return chosen;
    }
    const person = createCurrentStripePerson(user, organization);
    // Another id, because the person with the id of the user can be changed to somebody else
    return person && StripePerson.create({ ...person, id: person.id + '-representative', title: null });
}

/** A director or an owner, and not somebody who only represents the organization. */
export function isStripeStakeholder(person: StripePerson) {
    return person.title !== null || person.isOwner;
}

/** Without the phone number, which Stripe only needs of the representative. */
export function hasStripePersonDetails(person: StripePerson) {
    return !!(person.firstName && person.lastName && person.birthDay && person.email && person.address);
}

/**
 * Also uses the address, phone number and birthday if the user is registered as a member or as a parent.
 */
function createStripePerson(user: User, members: { id: string; details: MemberDetails }[]): StripePerson {
    // Somebody else can have the same name
    const member = members.find(m => user.memberId ? m.id === user.memberId : isSameName(m.details, user))?.details;
    const parent = members.flatMap(m => m.details.parents).find(p => isSameName(p, user));

    return StripePerson.create({
        id: user.id,
        firstName: user.firstName ?? member?.firstName ?? '',
        lastName: user.lastName ?? member?.lastName ?? '',
        email: user.email,
        birthDay: member?.birthDay ?? null,
        phone: member?.phone ?? parent?.phone ?? null,
        address: member?.address ?? parent?.address ?? null,
        title: $t('Bestuurder'),
    });
}

function getPermissions(user: User, organization: Organization) {
    return user.permissions?.organizationPermissions.get(organization.id) ?? null;
}

function isSameName(a: { firstName: string | null; lastName: string | null }, b: { firstName: string | null; lastName: string | null }) {
    const normalize = (n: typeof a) => `${n.firstName ?? ''} ${n.lastName ?? ''}`.trim().toLowerCase();
    return !!normalize(a) && normalize(a) === normalize(b);
}
