import { Address, MemberDetails, Organization, Parent, Permissions, User, UserPermissions, UserWithMembers } from '@stamhoofd/structures';
import type { CompanyStakeholders } from '@stamhoofd/structures/CompanyLegalForm.js';
import { StripePerson } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import { Country } from '@stamhoofd/types/Country';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { describe, expect, test } from 'vitest';
import { getStripePersonSuggestions, getStripeRepresentativeWithoutTitle, guessStripeRepresentative } from './getStripePersonSuggestions';

const address = Address.create({ street: 'Demostraat', number: '12', postalCode: '9000', city: 'Gent', country: Country.Belgium });
const organization = Organization.create({ name: 'Ruimtereis', uri: 'ruimtereis', address });

function createAdmin(firstName: string, data: { memberId?: string; level?: PermissionLevel } = {}) {
    return User.create({
        id: firstName.toLowerCase(),
        firstName,
        lastName: 'Demo',
        email: firstName.toLowerCase() + '@example.com',
        memberId: data.memberId ?? null,
        permissions: UserPermissions.create({
            organizationPermissions: new Map([[organization.id, Permissions.create({ level: data.level ?? PermissionLevel.Full })]]),
        }),
    });
}

function createMember(id: string, firstName: string, details: Partial<MemberDetails> = {}) {
    return { id, details: MemberDetails.create({ firstName, lastName: 'Demo', ...details }) };
}

function suggest(admins: User[], members: ReturnType<typeof createMember>[] = []) {
    return getStripePersonSuggestions({ organization, user: null, admins, members });
}

test('only suggests administrators who are probably behind the organization', () => {
    const suggestions = suggest([createAdmin('Sam'), createAdmin('Kim', { level: PermissionLevel.Read }), createAdmin('Alex')]);
    expect(suggestions.map(s => s.firstName)).toEqual(['Alex', 'Sam']);
});

test('suggests somebody with two accounts once', () => {
    const second = createAdmin('Alex');
    second.id = 'other';
    expect(suggest([createAdmin('Alex'), second])).toHaveLength(1);
});

test('uses the data of the linked member, and not of somebody with the same name', () => {
    const namesake = createMember('namesake', 'Alex', { phone: '+32 470 00 00 00' });
    const linked = createMember('linked', 'Alexander', { phone: '+32 470 12 34 56', address });

    const [person] = suggest([createAdmin('Alex', { memberId: 'linked' })], [namesake, linked]);
    expect(person).toMatchObject({ firstName: 'Alex', phone: '+32 470 12 34 56', address: { street: 'Demostraat' } });

    expect(suggest([createAdmin('Alex')], [namesake])[0].phone).toBe('+32 470 00 00 00');
});

test('uses the data of a parent', () => {
    const child = createMember('child', 'Robin', {
        parents: [Parent.create({ firstName: 'Alex', lastName: 'Demo', phone: '+32 470 12 34 56', address })],
    });
    expect(suggest([createAdmin('Alex')], [child])[0]).toMatchObject({ phone: '+32 470 12 34 56', birthDay: null });
});

test('the current choice stays the representative', () => {
    const alex = StripePerson.create({ firstName: 'Alex', lastName: 'Demo' });
    const sam = StripePerson.create({ firstName: 'Sam', lastName: 'Demo', isRepresentative: true });
    expect(guessStripeRepresentative([alex, sam], null)).toBe(sam);
    expect(guessStripeRepresentative([alex], null)).toBe(alex);
    expect(guessStripeRepresentative([], null)).toBeNull();
});

describe('representing the organization without being a director', () => {
    const user = UserWithMembers.create({ ...createAdmin('Alex') });
    const sam = StripePerson.create({ firstName: 'Sam', lastName: 'Demo', title: 'Voorzitter' });
    const director = StripePerson.create({ firstName: 'alex', lastName: 'Demo', title: 'Bestuurder' });
    const owner = StripePerson.create({ firstName: 'Alex', lastName: 'Demo', isOwner: true });
    const chosen = StripePerson.create({ id: user.id, firstName: 'Alex', lastName: 'Demo', phone: '+32 470 12 34 56' });
    const employee = StripePerson.create({ firstName: 'Kim', lastName: 'Demo' });

    function find(persons: StripePerson[], stakeholders: CompanyStakeholders = 'directors', currentUser: UserWithMembers | null = user) {
        return getStripeRepresentativeWithoutTitle({ persons, stakeholders, user: currentUser, organization });
    }

    test('the current user can, unless they are a director or an employee of the platform', () => {
        expect(find([sam])).toMatchObject({ id: user.id, firstName: 'Alex', title: null, isOwner: false });
        expect(find([sam, director])).toBeNull();
        expect(find([sam], 'directors', UserWithMembers.create({ ...user, permissions: null }))).toBeNull();
    });

    test('a director with the same email address is somebody else', () => {
        expect(find([sam.patch({ email: user.email })])).toMatchObject({ firstName: 'Alex' });
    });

    test('what was filled in before is kept', () => {
        expect(find([sam, chosen])).toBe(chosen);
        expect(find([sam, chosen, director])).toBeNull();
        // Changed to somebody else
        expect(find([sam, employee, director])).toBe(employee);
    });

    test('an owner is not added twice, also when the company became an association', () => {
        expect(find([sam, owner], 'directors-and-owners')).toBe(owner);
        expect(find([sam, owner], 'directors')).toBe(owner);
    });

    test('the id of the user can already belong to somebody else', () => {
        const renamed = sam.patch({ id: user.id });
        expect(find([renamed])!.id).not.toBe(user.id);
    });
});
