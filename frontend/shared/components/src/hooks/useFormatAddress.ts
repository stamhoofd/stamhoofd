import type { Address } from '@stamhoofd/structures';
import { CountryHelper } from '@stamhoofd/structures';
import { useCountry } from './useCountry.ts';

/** Formats an address over several lines. The country is only included when it is not the country of the user. */
export function useFormatAddress() {
    const currentCountry = useCountry();

    return (address: Address) => {
        const lines = [`${address.street} ${address.number}`, `${address.postalCode} ${address.city}`];
        if (address.country !== currentCountry.value) {
            lines.push(CountryHelper.getName(address.country));
        }
        return lines.join('\n');
    };
}
