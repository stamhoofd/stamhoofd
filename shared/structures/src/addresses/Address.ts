import { AutoEncoder, field, ObjectData, StringDecoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { Country } from '@stamhoofd/types/Country';
import { Formatter, StringCompare } from '@stamhoofd/utility';
import { CountryDecoder, CountryHelper } from './CountryDecoder.js';

function trimAndJoin(parts: string[], separator: string = ', '): string {
    return parts
        .map((part) => part.trim())
        .filter((part) => part !== '')
        .join(separator)
        .trim();
}

/**
 * The ways to write that an address has no number, with an optional box ('z/n bus 3').
 * The Belgian company register (KBO) uses a dash.
 */
const numberPlaceholder = String.raw`(z\/?n|s\/?n|z\.n\.|zonder nummer|-)(\s(?:bus|bte\.?|bt\.?|box|boite|boîte)(?:\s\S+|\d\S*))?`;
const numberPlaceholderRegex = new RegExp(`^${numberPlaceholder}$`, 'i');
const streetWithNumberPlaceholderRegex = new RegExp(String.raw`^(.*?)\s${numberPlaceholder}$`, 'i');

export class Address extends AutoEncoder {
    get id() {
        return (
            this.street +
            ' ' +
            this.number +
            ', ' +
            this.postalCode +
            ' ' +
            this.city +
            ', ' +
            this.country
        );
    }

    static patchIdentifier() {
        return StringDecoder;
    }

    @field({ decoder: StringDecoder })
    street = '';

    @field({ decoder: StringDecoder })
    number = '';

    @field({ decoder: StringDecoder })
    postalCode = '';

    @field({ decoder: StringDecoder })
    city = '';

    @field({ decoder: CountryDecoder, defaultValue: () => $getCountry() })
    country: Country;

    toString(): string {
        return trimAndJoin([
            this.street !== '' ? this.street + ' ' + this.number : '', // if no street the number is irrelevant
            this.postalCode + ' ' + this.city, // if no city the postal code may still be relevant
            CountryHelper.getName(this.country),
        ]);
    }

    shortString(): string {
        return trimAndJoin([this.street !== '' ? this.street + ' ' + this.number : '', this.city]);
    }

    getDiffName() {
        return this.shortString();
    }

    anonymousString(currentCountry: Country = $getCountry()): string {
        const location = trimAndJoin([this.street, this.city]);
        if (this.country !== currentCountry) {
            return location === ''
                ? CountryHelper.getName(this.country)
                : location + ' (' + CountryHelper.getName(this.country) + ')';
        }
        return location; // empty or location without country
    }

    equals(other: Address) {
        return this.toString() === other.toString();
    }

    /**
     * @deprecated
     * Use .create({}) instead
     */
    static createDefault(country: Country = $getCountry()): Address {
        return Address.create({
            street: '',
            number: '',
            postalCode: '',
            city: '',
            country,
        });
    }

    /**
     * Call this to clean up capitals in all the available data
     */
    cleanData(): void {
        if (StringCompare.isFullCaps(this.street)) {
            this.street = Formatter.capitalizeWords(this.street.toLowerCase());
        }

        if (StringCompare.isFullCaps(this.city)) {
            this.city = Formatter.capitalizeWords(this.city.toLowerCase());
        }

        this.number = this.number.trim();
        this.street = Formatter.capitalizeFirstLetter(this.street.trim());
        this.city = Formatter.capitalizeFirstLetter(this.city.trim());
        this.postalCode = this.postalCode.trim().toLocaleUpperCase();
    }

    static createFromFields(
        addressLine1: string,
        postalCode: string,
        city: string,
        country: string,
    ): Address {
        const { street, number } = Address.splitAddressLine(addressLine1);

        if (postalCode.length == 0) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Empty postalcode',
                human: $t('%no'),
            });
        }

        if (city.length == 0) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Empty city',
                human: $t('%np'),
            });
        }

        let c: Country;

        try {
            c = CountryDecoder.decode(new ObjectData(country, { version: 0 }));
        } catch (e) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Invalid country',
                human: $t('%nq'),
                field: 'country',
            });
        }

        city = city.trim();
        if (city.match(/\d/)) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Invalid city',
                human: $t('%nr'),
                field: 'city',
            });
        }

        if (c === Country.Belgium) {
            postalCode = postalCode.trim();
            if (postalCode.length !== 4 || !postalCode.match(/^\d+$/)) {
                throw new SimpleError({
                    code: 'invalid_field',
                    message: 'Invalid postalCode',
                    human: $t('%ns'),
                    field: 'postalCode',
                });
            }
        }

        if (c === Country.Netherlands) {
            postalCode = postalCode.trim();
            const firstFour = postalCode.substring(0, 4);
            const remaining = postalCode.substring(4).trim().toLocaleUpperCase();

            if (
                firstFour.length !== 4 ||
                !firstFour.match(/^\d+$/) ||
                remaining.length !== 2 ||
                !remaining.match(/^[A-Z]+$/)
            ) {
                throw new SimpleError({
                    code: 'invalid_field',
                    message: 'Invalid postalCode',
                    human: $t('%nt'),
                    field: 'postalCode',
                });
            }

            postalCode = firstFour + ' ' + remaining;
        }

        const address = Address.create({
            street,
            number,
            postalCode: postalCode,
            city: city,
            country: c,
        });
        address.cleanData();

        return address;
    }

    /** Removes 'z/n', '-'... from the number of an address without a number. A box is kept. */
    static removeNumberPlaceholder(number: string): string {
        return number.trim().replace(numberPlaceholderRegex, '$2').trim();
    }

    /** Whether a street and number says that there is no number, such as 'Demostraat z/n'. */
    static hasNumberPlaceholder(addressLine1: string): boolean {
        return streetWithNumberPlaceholderRegex.test(addressLine1.trim());
    }

    static splitAddressLine(addressLine1: string) {
        if (addressLine1.length == 0) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Empty address line 1',
                human: $t('%nu'),
            });
        }

        if (addressLine1.includes(',')) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Empty address line 1',
                human: $t('%nv'),
            });
        }

        if (addressLine1.length > 500) {
            // Helps with DoS attacks on the Regex
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Empty address line 1',
                human: $t('%nw'),
            });
        }
        const cleanAddress = Formatter.removeDuplicateSpaces(
            Formatter.normalizeWhitespace(addressLine1),
        ).trim();

        const tailRegex =
            /\d{1,5}\.?\d{0,4}\s?[a-z]{0,2}\s?(?:bis|ter|quater)?\s?(?:(?:bus|bte\.?|b\.|box|boite|boîte|bt|[/\-&\s])\s?\d{0,8}\s?[a-z]{0,2}\s?[./]?\s?\d{0,4}[a-z]{0,2})?$/i;

        // STAP 1: De "Zonder Nummer" edge case aan het einde
        const placeholderMatch = cleanAddress.match(streetWithNumberPlaceholderRegex);
        if (placeholderMatch) {
            const [, street, placeholder, box = ''] = placeholderMatch;
            // A dash can also follow a real number: 'Demostraat 12 -'
            if (placeholder !== '-' || !tailRegex.test(street)) {
                return { street: street.trim(), number: placeholder.toLowerCase() + box };
            }
        }

        const match = cleanAddress.match(tailRegex);

        if (match) {
            let number = match[0];
            let street = cleanAddress.substring(0, cleanAddress.length - number.length);

            // De 'Wijk' uitzondering (als de straat eindigt op wijk en het nummer op een getal)
            const wijkCheck = number.trim().match(/^(\d+)\s+(\d.*)$/);
            if (street.trim().toLowerCase().endsWith('wijk') && wijkCheck) {
                street = `${street}${wijkCheck[1]}`;
                number = wijkCheck[2];
            }

            // 19XX-19XX, 'XX-'XX uitzondering
            const historyMatch = number.match(/^19\d{2}-19\d{2}|19\d{2}|'\d{2}-'\d{2}\s/);
            if (historyMatch) {
                const common = historyMatch[0].length;
                street = street + number.substring(0, common).trim();
                number = number.substring(common).trim();
            }

            return { street: street.trim(), number: number.trim() };
        }

        throw new SimpleError({
            code: 'invalid_field',
            message: 'Missing number in address line 1',
            human: $t('%nx'),
        });
    }

    throwIfIncomplete() {
        if (this.street.trim().length == 0) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Empty street',
                human: $t('%ny'),
            });
        }

        if (this.number.trim().length == 0) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Empty number',
                human: $t('%nz'),
            });
        }

        if (this.postalCode.trim().length == 0) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Empty postal code',
                human: $t('%o0'),
            });
        }

        if (this.city.trim().length == 0) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Empty city',
                human: $t('%o1'),
            });
        }

        if (this.country == null) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Empty country',
                human: $t('%o2'),
            });
        }
    }
}

export class ValidatedAddress extends Address {
    @field({ decoder: StringDecoder })
    cityId: string;

    @field({ decoder: StringDecoder, nullable: true })
    parentCityId: string | null;

    @field({ decoder: StringDecoder })
    provinceId: string;
}
