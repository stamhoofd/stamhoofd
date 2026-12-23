import {
    ArrayDecoder,
    AutoEncoder,
    BooleanDecoder,
    DateDecoder,
    EnumDecoder,
    field,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import { v4 as uuidv4 } from 'uuid';
import { Address } from '../addresses/Address.js';
import { MerchantCategory } from '../MerchantCategory.js';

/**
 * Somebody Stripe has to know because of the law against money laundering. We only pass this on: we never save it.
 */
export class StripePerson extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    @field({ decoder: StringDecoder })
    firstName = '';

    @field({ decoder: StringDecoder })
    lastName = '';

    @field({ decoder: DateDecoder, nullable: true })
    birthDay: Date | null = null;

    @field({ decoder: StringDecoder, nullable: true })
    email: string | null = null;

    @field({ decoder: StringDecoder, nullable: true })
    phone: string | null = null;

    @field({ decoder: Address, nullable: true })
    address: Address | null = null;

    /** The function in the organization, such as chairperson. */
    @field({ decoder: StringDecoder, nullable: true })
    title: string | null = null;

    /** Completes the registration at Stripe and proves their identity. An account has exactly one. */
    @field({ decoder: BooleanDecoder })
    isRepresentative = false;

    @field({ decoder: BooleanDecoder })
    isDirector = false;

    /** Owns at least 25% of a company. */
    @field({ decoder: BooleanDecoder })
    isOwner = false;

    get name() {
        return `${this.firstName} ${this.lastName}`.trim();
    }
}

export class StripeBankAccount extends AutoEncoder {
    @field({ decoder: StringDecoder })
    iban: string;

    @field({ decoder: StringDecoder })
    holderName: string;
}

/**
 * What we already fill in at Stripe for a new account.
 */
export class ConnectStripeBody extends AutoEncoder {
    /** One of the companies of the organization. */
    @field({ decoder: StringDecoder })
    companyId: string;

    @field({ decoder: StringDecoder })
    website: string;

    @field({ decoder: new EnumDecoder(MerchantCategory), nullable: true, ...NextVersion })
    category: MerchantCategory | null = null;

    @field({ decoder: StringDecoder, nullable: true, ...NextVersion })
    productDescription: string | null = null;

    @field({ decoder: new ArrayDecoder(StripePerson), ...NextVersion })
    persons: StripePerson[] = [];

    /** The list contains all directors and owners, so Stripe doesn't have to ask for others. */
    @field({ decoder: BooleanDecoder, ...NextVersion })
    hasAllPersons = false;

    @field({ decoder: StripeBankAccount, nullable: true, ...NextVersion })
    bankAccount: StripeBankAccount | null = null;
}
