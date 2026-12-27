import type { Company, MemberDetails, Organization, User, UserWithMembers } from '@stamhoofd/structures';
import type { CompanyStakeholders } from '@stamhoofd/structures/CompanyLegalForm.js';
import { StripePerson } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import type { RegisteredDirector } from '@stamhoofd/structures/endpoints/RegisteredCompany.js';
import { RegisteredCompany } from '@stamhoofd/structures/endpoints/RegisteredCompany.js';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { Sorter } from '@stamhoofd/utility';

/** An organization can have a lot of administrators. */
const maximumSuggestions = 5;

type Administrators = { organization: Organization; user: UserWithMembers | null; admins: User[]; members: { id: string; details: MemberDetails }[] };

/**
 * The administrators who are most likely behind the organization, starting with the current user. Every person has the
 * id of the user, so we can tell who is already added.
 */
export function getStripePersonSuggestions({ organization, user, admins, members }: Administrators): StripePerson[] {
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

/**
 * The directors in the company register (KBO), which only knows their name. We know more about a director who is also an
 * administrator.
 */
export function createStripeDirectors({ directors, organization, user, admins, members }: Administrators & { directors: RegisteredDirector[] }): StripePerson[] {
    const currentPerson = createCurrentStripePerson(user, organization);
    return directors.map((director) => {
        const admin = admins.find(a => a.id !== user?.id && isSameName(a, director));
        const known = currentPerson && isSameName(currentPerson, director) ? currentPerson : admin && createStripePerson(admin, members);
        return (known ?? StripePerson.create({ firstName: director.firstName, lastName: director.lastName }))
            .patch({ title: director.isChairperson ? $t('%aQT') : $t('%aOh') });
    });
}

/** The number of a company can be changed after it was looked up, so the lookup can be about another company. */
export function getRegisteredDirectors(company: Company, lookups: (RegisteredCompany | null | undefined)[]): RegisteredDirector[] {
    const number = getRegisteredNumber(company);
    const registered = lookups.find(r => r?.companyNumber === number);
    return registered?.isActive ? registered.directors : [];
}

export function getRegisteredNumber(company: Company) {
    return RegisteredCompany.parseNumber(company.VATNumber ?? company.companyNumber ?? '');
}

/** Null for employees of the platform, who can also open these settings. */
export function createCurrentStripePerson(user: UserWithMembers | null, organization: Organization): StripePerson | null {
    return user && getPermissions(user, organization) ? createStripePerson(user, user.members.members) : null;
}

/**
 * The current user most often also completes the registration at Stripe. The name or email address can be typed by hand,
 * so don't compare the id.
 */
export function guessStripeRepresentative(persons: StripePerson[], user: UserWithMembers | null): StripePerson | null {
    const email = user?.email.toLowerCase();
    return persons.find(p => p.isRepresentative)
        ?? persons.find(p => user && (isSameName(p, user) || p.email?.toLowerCase() === email))
        ?? persons[0]
        ?? null;
}

/**
 * The current user, or who they changed it to, when that isn't one of the directors. Null when it is, or for an employee
 * of the platform.
 */
export function getStripeRepresentativeWithoutTitle({ persons, stakeholders, user, organization }: { persons: StripePerson[]; stakeholders: CompanyStakeholders; user: UserWithMembers | null; organization: Organization }): StripePerson | null {
    // Not the email address: a director can share the one of the organization with the user
    const isUser = (person: StripePerson) => !!user && isSameName(person, user);
    const chosen = persons.find(p => p.title === null && !p.isOwner) ?? null;

    const known = persons.find(p => isStripeStakeholder(p, stakeholders) && isUser(p));
    if (known?.title === null) {
        return known;
    }
    if (known) {
        return chosen && !isUser(chosen) ? chosen : null;
    }
    if (chosen) {
        return chosen;
    }
    // An owner of a company that became an association
    const hidden = persons.find(isUser);
    if (hidden) {
        return hidden;
    }
    const person = createCurrentStripePerson(user, organization)?.patch({ title: null }) ?? null;
    // The person with the id of the user can be changed to somebody else
    return person && persons.some(p => p.id === person.id) ? person.patch({ id: person.id + '-representative' }) : person;
}

/** A director or an owner of this kind of organization, and not somebody who only represents it. */
export function isStripeStakeholder(person: StripePerson, stakeholders: CompanyStakeholders) {
    return stakeholders === 'one-person' || person.title !== null || (stakeholders === 'directors-and-owners' && person.isOwner);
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
        title: $t('%aOh'),
    });
}

function getPermissions(user: User, organization: Organization) {
    return user.permissions?.organizationPermissions.get(organization.id) ?? null;
}

/** The register can write a name without accents. */
export function isSameName(a: { firstName: string | null; lastName: string | null }, b: { firstName: string | null; lastName: string | null }) {
    const normalize = (n: typeof a) => `${n.firstName ?? ''} ${n.lastName ?? ''}`.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
    return !!normalize(a) && normalize(a) === normalize(b);
}
