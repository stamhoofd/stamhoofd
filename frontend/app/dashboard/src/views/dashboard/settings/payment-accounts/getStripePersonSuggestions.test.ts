import { Address, MemberDetails, Organization, Parent, Permissions, User, UserPermissions, UserWithMembers } from '@stamhoofd/structures';
import { StripePerson } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import { Country } from '@stamhoofd/types/Country';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { expect, test } from 'vitest';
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

test('the current user can represent the organization without being a director', () => {
    const user = UserWithMembers.create({ ...createAdmin('Alex') });
    const sam = StripePerson.create({ firstName: 'Sam', lastName: 'Demo', title: 'Voorzitter' });

    const representative = getStripeRepresentativeWithoutTitle([sam], user, organization)!;
    expect(representative).toMatchObject({ firstName: 'Alex', title: null, isOwner: false });

    // Stays the same person when returning to the step
    const chosen = representative.patch({ isRepresentative: true, phone: '+32 470 12 34 56' });
    expect(getStripeRepresentativeWithoutTitle([sam, chosen], user, organization)).toBe(chosen);

    // Is one of the directors after all
    const director = StripePerson.create({ firstName: 'alex', lastName: 'Demo', title: 'Bestuurder' });
    expect(getStripeRepresentativeWithoutTitle([sam, chosen, director], user, organization)).toBeNull();

    // An employee of the platform
    user.permissions = null;
    expect(getStripeRepresentativeWithoutTitle([sam], user, organization)).toBeNull();
});
