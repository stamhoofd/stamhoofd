import { RegisteredCompany } from '../endpoints/RegisteredCompany.js';
import type { CountryCode } from '@stamhoofd/types/Country';
import { Country } from '@stamhoofd/types/Country';

/**
 * One line of a Belcotax JSON-lines file
 */
export type BelcotaxJsonLine = Record<string, unknown>;

export type BelcotaxAddressLike = {
    street?: string | null;
    number?: string | null;
    postalCode?: string | null;
    city?: string | null;
    country?: string | null;
};

/**
 * Belcotax expects NIS country codes. Source: socialsecurity.be, LOIC glossary annex 5 "Lijst met landcodes" (version 2026/2).
 */
const NIS_COUNTRY_CODES: Record<CountryCode, string> = {
    [Country.Belgium]: '150',
    [Country.Netherlands]: '129',
    [Country.Luxembourg]: '113',
    [Country.France]: '111',
    [Country.Germany]: '103',
    [Country.Sweden]: '126',
    [Country.UnitedKingdom]: '112',
    [Country.Switzerland]: '127',
    [Country.Afghanistan]: '251',
    [Country.CzechRepublic]: '140',
    [Country.UnitedStates]: '402',
    [Country.Austria]: '105',
    [Country.Portugal]: '123',
};

/**
 * Value rules of Belcotax that the fiche and the shared resources (organiser, certifier) have in common.
 */
export class BelcotaxFormat {
    /**
     * Prefix of every key we generate. Belcotax overwrites a fiche or resource with the same key of the same sender,
     * so other software of the organization can never overwrite our fiches unless it uses this prefix.
     */
    static readonly keyPrefix = 'STA';

    static clean(value: string | null | undefined, maxLength = 100): string | undefined {
        const trimmed = value?.trim();
        if (!trimmed) {
            return undefined;
        }
        return trimmed.substring(0, maxLength);
    }

    static digits(value: string | null | undefined): string {
        return (value ?? '').replace(/\D+/g, '');
    }

    static hasNisCountryCode(country: string | null | undefined): boolean {
        return !!country && Object.hasOwn(NIS_COUNTRY_CODES, country);
    }

    /**
     * Undefined when Belcotax does not know the country, so the address cannot be sent at all
     */
    static buildAddress(
        address: BelcotaxAddressLike | null | undefined,
    ): BelcotaxJsonLine | undefined {
        if (!address || !this.hasNisCountryCode(address.country)) {
            return undefined;
        }
        const result: BelcotaxJsonLine = { l: NIS_COUNTRY_CODES[address.country as CountryCode] };
        const fields: [string, string | undefined][] = [
            ['s', this.clean(address.street)],
            ['n', this.clean(address.number, 20)],
            ['p', this.clean(address.postalCode, 50)],
            ['c', this.clean(address.city)],
        ];
        for (const [field, value] of fields) {
            if (value) {
                result[field] = value;
            }
        }
        return result;
    }

    static isCompleteAddress(address: BelcotaxJsonLine | undefined): boolean {
        return !!address && !!address['s'] && !!address['p'] && !!address['c'];
    }

    /**
     * The company number (KBO) in the 10 digit form Belcotax expects, or null when it cannot be one
     */
    static normalizeCompanyNumber(companyNumber: string | null | undefined): string | null {
        const value = this.digits(companyNumber);
        // Belcotax also accepts numbers that start with a 9, for which we do not know the check digits
        return /^9\d{9}$/.test(value) ? value : RegisteredCompany.parseNumber(value);
    }

    /**
     * Converts a Stamhoofd price (4 decimal places) to euros with at most two decimals
     */
    static euros(price: number): number {
        return Math.round(price / 100) / 100;
    }
}
