import {
    AnyDecoder,
    ArrayDecoder,
    AutoEncoder,
    DateDecoder,
    EnumDecoder,
    field,
    IntegerDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import { v4 as uuidv4 } from 'uuid';
import { BalanceItem, BalanceItemWithPayments } from './BalanceItem.js';
import { Invoice } from './billing/Invoice.js';
import { Image } from './files/Image.js';
import { TranslateMethod } from './I18nInterface.js';
import { PaymentGeneral } from './members/PaymentGeneral.js';
import { upgradePriceFrom2To4DecimalPlaces } from './upgradePriceFrom2To4DecimalPlaces.js';
import { PaymentCustomer } from './PaymentCustomer.js';

export enum ReceivableBalanceType {
    organization = 'organization',
    member = 'member',
    user = 'user',
    registration = 'registration',
    userWithoutMembers = 'userWithoutMembers',
}

export function getReceivableBalanceTypeName(type: ReceivableBalanceType): string {
    switch (type) {
        case ReceivableBalanceType.organization:
            return $t('%78');
        case ReceivableBalanceType.member:
            return $t('%79');
        case ReceivableBalanceType.user:
            return $t('%2S');
        case ReceivableBalanceType.registration:
            return $t('%82');
        case ReceivableBalanceType.userWithoutMembers:
            return $t('%2S');
    }
}

export class ReceivableBalanceObjectContact extends AutoEncoder {
    @field({ decoder: StringDecoder, nullable: true })
    firstName: string | null = null;

    @field({ decoder: StringDecoder, nullable: true })
    lastName: string | null = null;

    @field({ decoder: new ArrayDecoder(StringDecoder) })
    emails: string[] = [];

    /**
     * Meta data that is used for filtering who to email
     */
    @field({ decoder: AnyDecoder, nullable: true, version: 346 })
    meta: any = null;
}

/**
 * How a list shows a member, account or organization: the image, or else the initials
 */
export class ReceivableBalancePicture extends AutoEncoder {
    /**
     * The logo of an organization, or the profile picture of a member. The picture is only set in the list of
     * receivable balances, for a user that has access to the member.
     */
    @field({ decoder: Image, nullable: true })
    image: Image | null = null;

    @field({ decoder: StringDecoder })
    initials = '';

    /**
     * Only for an organization
     */
    @field({ decoder: StringDecoder, nullable: true })
    color: string | null = null;
}

export class ReceivableBalanceObject extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    @field({ decoder: StringDecoder })
    name = '';

    /**
     * Only used for organization type
     */
    @field({ decoder: StringDecoder, nullable: true, version: 362 })
    uri: string | null = null;

    /**
     * Readonly
     */
    @field({ decoder: ReceivableBalancePicture, nullable: true, ...NextVersion })
    picture: ReceivableBalancePicture | null = null;

    // E-mail addresses to reach out to this entity
    @field({ decoder: new ArrayDecoder(ReceivableBalanceObjectContact) })
    contacts: ReceivableBalanceObjectContact[] = [];

    /**
     * Customer to use when creating new payments
     */
    @field({ decoder: new ArrayDecoder(PaymentCustomer), version: 393 })
    customers: PaymentCustomer[] = [];
}

/**
 * An entity (organization, member or user) that has an outstanding balance towards an organization
 */
export class ReceivableBalance extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    @field({ decoder: new EnumDecoder(ReceivableBalanceType) })
    objectType: ReceivableBalanceType;

    @field({ decoder: ReceivableBalanceObject })
    object: ReceivableBalanceObject;

    /**
     * The organization that should receive the outstanding balance
     */
    @field({ decoder: StringDecoder })
    organizationId: string;

    @field({ decoder: IntegerDecoder, version: 354 })
    @field({ ...upgradePriceFrom2To4DecimalPlaces })
    amountPaid = 0;

    @field({ decoder: IntegerDecoder, field: 'amount' })
    @field({ decoder: IntegerDecoder, version: 354 })
    @field({ ...upgradePriceFrom2To4DecimalPlaces })
    amountOpen = 0;

    @field({ decoder: IntegerDecoder })
    @field({ ...upgradePriceFrom2To4DecimalPlaces })
    amountPending = 0;

    @field({ decoder: DateDecoder, nullable: true, version: 355 })
    lastReminderEmail: Date | null = null;

    @field({ decoder: IntegerDecoder, version: 355 })
    @field({ ...upgradePriceFrom2To4DecimalPlaces })
    lastReminderAmountOpen = 0;

    @field({ decoder: IntegerDecoder, version: 355 })
    reminderEmailCount = 0;
}

export class DetailedReceivableBalance extends ReceivableBalance {
    @field({ decoder: new ArrayDecoder(BalanceItemWithPayments) })
    balanceItems: BalanceItemWithPayments[] = [];

    @field({ decoder: new ArrayDecoder(PaymentGeneral) })
    payments: PaymentGeneral[] = [];

    /**
     * All invoices related to this receivable balance (via the paying organization or via the invoiced balance items)
     */
    @field({ decoder: new ArrayDecoder(Invoice), version: 401 })
    invoices: Invoice[] = [];

    get filteredBalanceItems() {
        return BalanceItem.filterBalanceItems(this.balanceItems);
    }

    get payableBalanceItems() {
        return BalanceItem.filterPayableBalanceItems(this.balanceItems);
    }

    get discountBalanceItems() {
        return BalanceItem.filterDiscountBalanceItems(this.balanceItems);
    }
}
