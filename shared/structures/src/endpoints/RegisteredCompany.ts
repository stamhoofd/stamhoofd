import {
    ArrayDecoder,
    AutoEncoder,
    BooleanDecoder,
    DateDecoder,
    EnumDecoder,
    field,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import { Address } from '../addresses/Address.js';
import { CompanyLegalForm, CompanyLegalFormHelper } from '../CompanyLegalForm.js';

/** The register only publishes the name of a person. */
export class RegisteredDirector extends AutoEncoder {
    @field({ decoder: StringDecoder })
    firstName: string;

    @field({ decoder: StringDecoder })
    lastName: string;

    @field({ decoder: BooleanDecoder })
    isChairperson = false;
}

/**
 * The data of a company in the Belgian company register (KBO).
 */
export class RegisteredCompany extends AutoEncoder {
    /** Ten digits, without dots. */
    @field({ decoder: StringDecoder })
    companyNumber: string;

    /** Null when the register only has another kind of name, such as an abbreviation. */
    @field({ decoder: StringDecoder, nullable: true })
    name: string | null = null;

    /** Null when we don't have an equivalent, for example for a trade union. */
    @field({ decoder: new EnumDecoder(CompanyLegalForm), nullable: true })
    legalForm: CompanyLegalForm | null = null;

    /** Null for a foreign or private address. */
    @field({ decoder: Address, nullable: true })
    address: Address | null = null;

    @field({ decoder: BooleanDecoder })
    isActive: boolean;

    /** Doesn't tell whether the company has to charge VAT: a company that is exempt can also have a VAT number. */
    @field({ decoder: BooleanDecoder })
    hasVATNumber: boolean;

    /** Everybody who is a director now. Without the companies that are a director. */
    @field({ decoder: new ArrayDecoder(RegisteredDirector), ...NextVersion })
    directors: RegisteredDirector[] = [];

    /**
     * The last day that is included in the data, to show when it differs from what the user filled in.
     * Null while the register is being updated at night.
     */
    @field({ decoder: DateDecoder, nullable: true })
    updatedAt: Date | null = null;

    /**
     * The ten digits of a Belgian company or VAT number, or null when it is incomplete or has a typo.
     */
    static parseNumber(value: string): string | null {
        const digits = value.replace(/\D/g, '');
        // Old numbers had nine digits. New numbers start with 0 or 1, so those are still incomplete.
        const companyNumber = /^[2-9]\d{8}$/.test(digits) ? '0' + digits : digits;
        if (!/^[01]\d{9}$/.test(companyNumber)) {
            return null;
        }
        // The last two digits are a checksum of the first eight
        const checksum = 97 - (Number(companyNumber.slice(0, 8)) % 97);
        return checksum === Number(companyNumber.slice(8)) ? companyNumber : null;
    }

    /** The register doesn't include the legal form in the name, only we do for an IVZW. */
    get fullName(): string {
        return CompanyLegalFormHelper.addToBelgianName(this.name ?? '', this.legalForm);
    }
}
