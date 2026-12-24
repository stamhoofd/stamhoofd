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
import { PaymentMethod } from '../PaymentMethod.js';

/**
 * A director, an owner or the representative of an organization. Stripe has to know them because of the law against money laundering.
 * We only pass this on: the backend never saves it.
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

    /** The function in the board, such as chairperson. Null for somebody who isn't a director. */
    @field({ decoder: StringDecoder, nullable: true })
    title: string | null = null;

    /** Completes the registration at Stripe and proves their identity. An account has exactly one. */
    @field({ decoder: BooleanDecoder })
    isRepresentative = false;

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

    /** Null for the default methods of the country. */
    @field({
        decoder: new ArrayDecoder(new EnumDecoder(PaymentMethod)),
        nullable: true,
        ...NextVersion,
    })
    paymentMethods: PaymentMethod[] | null = null;

    @field({ decoder: new EnumDecoder(MerchantCategory), nullable: true, ...NextVersion })
    category: MerchantCategory | null = null;

    @field({ decoder: StringDecoder, nullable: true, ...NextVersion })
    productDescription: string | null = null;

    /** All directors, the owners of a company, and the representative when that is somebody else. */
    @field({ decoder: new ArrayDecoder(StripePerson), ...NextVersion })
    persons: StripePerson[] = [];

    @field({ decoder: StripeBankAccount, nullable: true, ...NextVersion })
    bankAccount: StripeBankAccount | null = null;
}
