import { StripePerson } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import { expect, test } from 'vitest';
import { getPersonsForStripe } from './createStripeBody';

const director = StripePerson.create({ id: 'director', title: 'Bestuurder', isOwner: true });
const owner = StripePerson.create({ id: 'owner', isOwner: true });
const representative = StripePerson.create({ id: 'representative', isRepresentative: true });
const notChosen = StripePerson.create({ id: 'not-chosen' });

test.each([
    { stakeholders: 'directors-and-owners', expected: [{ id: 'director', isOwner: true }, { id: 'owner', isOwner: true }, { id: 'representative', isOwner: false }] },
    { stakeholders: 'directors', expected: [{ id: 'director', isOwner: false }, { id: 'representative', isOwner: false }] },
    { stakeholders: null, expected: [] },
] as const)('only sends the persons that Stripe needs: $stakeholders', ({ stakeholders, expected }) => {
    const persons = getPersonsForStripe([director, owner, representative, notChosen], stakeholders);
    expect(persons.map(({ id, isOwner }) => ({ id, isOwner }))).toEqual(expected);
});
