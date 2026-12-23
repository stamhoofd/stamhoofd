import type { StripePerson } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import { Country } from '@stamhoofd/types/Country';
import { Formatter } from '@stamhoofd/utility';
import type Stripe from 'stripe';

/** The fields that are the same for the person behind a company and for somebody with a one-man business. */
type PersonData = Pick<
    Stripe.AccountCreatePersonParams,
    'first_name' | 'last_name' | 'email' | 'phone' | 'address'
> & { dob?: { day: number; month: number; year: number } };

export function getStripePersonData(person: StripePerson): PersonData {
    const { address } = person;
    const birthDay = person.birthDay ? Formatter.luxon(person.birthDay) : null;

    return {
        first_name: person.firstName || undefined,
        last_name: person.lastName || undefined,
        email: person.email || undefined,
        phone: person.phone?.replace(/[^\d+]/g, '') || undefined,
        dob: birthDay
            ? { day: birthDay.day, month: birthDay.month, year: birthDay.year }
            : undefined,
        address:
            address && address.country !== Country.Other
                ? {
                      line1: `${address.street} ${address.number}`.trim() || undefined,
                      postal_code: address.postalCode || undefined,
                      city: address.city || undefined,
                      country: address.country,
                  }
                : undefined,
    };
}
