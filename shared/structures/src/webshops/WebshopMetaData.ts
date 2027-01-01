import type {
    AutoEncoderPatchType,
    Data,
    Decoder,
    PatchableDecoder,
} from '@stamhoofd/common-encoding';
import {
    ArrayDecoder,
    AutoEncoder,
    BooleanDecoder,
    DateDecoder,
    EnumDecoder,
    field,
    IntegerDecoder,
    StringDecoder,
    SymbolDecoder,
} from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { Colors, Formatter } from '@stamhoofd/utility';
import { v4 as uuidv4 } from 'uuid';

import type { Country } from '@stamhoofd/types/Country';
import { Language } from '@stamhoofd/types/Language';
import { Address } from '../addresses/Address.js';
import { City } from '../addresses/City.js';
import { CountryDecoder } from '../addresses/CountryDecoder.js';
import { Province } from '../addresses/Province.js';
import { DNSRecord, DNSRecordType } from '../DNSRecord.js';
import { Replacement } from '../endpoints/EmailRequest.js';
import { Image } from '../files/Image.js';
import { RecordCategory } from '../members/records/RecordCategory.js';
import { PaymentConfiguration, PrivatePaymentConfiguration } from '../PaymentConfiguration.js';
import { PaymentMethod } from '../PaymentMethod.js';
import { PermissionsByRole } from '../PermissionsByRole.js';
import { Policy } from '../Policy.js';
import { RichText } from '../RichText.js';
import { TranslatedRichText } from '../TranslatedRichText.js';
import { SeatingPlan } from '../SeatingPlan.js';
import { SponsorConfig } from '../SponsorConfig.js';
import { upgradePriceFrom2To4DecimalPlaces } from '../upgradePriceFrom2To4DecimalPlaces.js';
import { CustomerFieldRequirement } from './CustomerFieldRequirement.js';
import { CustomerSettings } from './CustomerSettings.js';
import { Discount } from './Discount.js';
import { TransferSettings } from './TransferSettings.js';
import { WebshopField } from './WebshopField.js';
import { Multilingual } from './Multilingual.js';
import { TranslatedString } from '../TranslatedString.js';

export enum WebshopLayout {
    Default = 'Default',
    Split = 'Split',
}

type CustomerSettingsField = 'phone' | 'birthDay' | 'gender' | 'address';

function toCustomerFieldRequirement(enabled: boolean): CustomerFieldRequirement {
    return enabled ? CustomerFieldRequirement.Required : CustomerFieldRequirement.Disabled;
}

/**
 * Keep the deprecated *Enabled flags correct for clients that don't know customerSettings yet.
 */
function downgradeCustomerField(key: CustomerSettingsField) {
    return function (this: WebshopMetaData) {
        return this.customerSettings[key] !== CustomerFieldRequirement.Disabled;
    };
}

function downgradeCustomerFieldPatch(key: CustomerSettingsField) {
    return function (this: AutoEncoderPatchType<WebshopMetaData>) {
        const requirement = this.customerSettings?.[key];
        if (requirement === undefined || requirement === null) {
            // Not part of this patch
            return undefined;
        }
        return requirement !== CustomerFieldRequirement.Disabled;
    };
}

export enum DarkMode {
    Off = 'Off',
    On = 'On',
    Auto = 'Auto',
}

export class WebshopTimeSlot extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    /**
     * Day. The time is ignored, and timezone should be same timezone as the webshop/organization
     */
    @field({ decoder: DateDecoder })
    date: Date;

    /**
     * Saved in minutes since midnight
     */
    @field({ decoder: IntegerDecoder })
    startTime: number = 12 * 60;

    /**
     * Saved in minutes since midnight (so can also keep going after midnight to indicate an event that keeps going until e.g. 03:00)
     */
    @field({ decoder: IntegerDecoder })
    endTime: number = 14 * 60;

    @field({ decoder: IntegerDecoder, nullable: true, version: 143 })
    maxOrders: number | null = null;

    @field({ decoder: IntegerDecoder, version: 143 })
    usedOrders = 0;

    @field({ decoder: IntegerDecoder, nullable: true, version: 143 })
    maxPersons: number | null = null;

    @field({ decoder: IntegerDecoder, version: 143 })
    usedPersons = 0;

    get remainingOrders(): number | null {
        if (this.maxOrders === null) {
            return null;
        }
        return Math.max(0, this.maxOrders - this.usedOrders);
    }

    get remainingPersons(): number | null {
        if (this.maxPersons === null) {
            return null;
        }
        return Math.max(0, this.maxPersons - this.usedPersons);
    }

    /**
     * In case maxPersons and maxOrders are used at the same time, try to transform it onto 1 number of remainign 'stock' for this timeslot,
     * which will be visible for customers
     */
    get listedRemainingStock(): number | null {
        const remainingOrders = this.remainingOrders;
        const remainingPersons = this.remainingPersons;
        if (remainingOrders === null && remainingPersons === null) {
            return null;
        }

        if (remainingPersons === null) {
            return remainingOrders;
        }

        if (remainingOrders === null) {
            return remainingPersons;
        }

        if (remainingPersons === 0 || remainingOrders === 0) {
            return 0;
        }

        // If we still have at least one remaining order, the remaining persons always is the number we need to show
        return remainingPersons;
    }

    static sort(a: WebshopTimeSlot, b: WebshopTimeSlot) {
        const aa =
            Formatter.dateIso(a.date) +
            ' ' +
            Formatter.minutesPadded(a.startTime) +
            ' ' +
            Formatter.minutesPadded(a.endTime);
        const bb =
            Formatter.dateIso(b.date) +
            ' ' +
            Formatter.minutesPadded(b.startTime) +
            ' ' +
            Formatter.minutesPadded(b.endTime);
        if (aa < bb) {
            return -1;
        }
        if (aa > bb) {
            return 1;
        }
        return 0;
    }

    /**
     * Index for sorting on both start and end time
     */
    get timeIndex(): string {
        return Formatter.timeIndex(this.startTime) + Formatter.timeIndex(this.endTime);
    }

    toString() {
        return this.dateString() + ', ' + this.timeRangeString();
    }

    dateString() {
        return Formatter.dateWithDay(this.date);
    }

    dateStringShort() {
        return Formatter.date(this.date);
    }

    timeRangeString() {
        return Formatter.minutes(this.startTime) + ' - ' + Formatter.minutes(this.endTime);
    }

    /**
     * Returns a check that tells whether the day of a time slot is not enough to know which moment it is, given all time slots of the webshop.
     * That is the case for every time slot as soon as one day has different hours, so all orders are shown the same way.
     * Also true if the hours of a time slot differ from the ones on its day, e.g. because they were changed or removed after the order.
     */
    static needsTimeRange(
        timeSlots: readonly WebshopTimeSlot[],
    ): (timeSlot: WebshopTimeSlot) => boolean {
        const timeByDay = new Map<string, string>();
        for (const timeSlot of timeSlots) {
            const day = Formatter.dateIso(timeSlot.date);
            const time = timeByDay.get(day);
            if (time !== undefined && time !== timeSlot.timeIndex) {
                return () => true;
            }
            timeByDay.set(day, timeSlot.timeIndex);
        }
        return (timeSlot) => timeByDay.get(Formatter.dateIso(timeSlot.date)) !== timeSlot.timeIndex;
    }

    clearStock() {
        this.usedOrders = 0;
        this.usedPersons = 0;
    }
}

/**
 * Configuration to keep track of available time slots. Can be a fixed number or an infinite amount of time slots
 */
export class WebshopTimeSlots extends AutoEncoder {
    @field({ decoder: new ArrayDecoder(WebshopTimeSlot) })
    timeSlots: WebshopTimeSlot[] = [];
}

export enum CheckoutMethodType {
    OnSite = 'OnSite',
    Takeout = 'Takeout',
    Delivery = 'Delivery',
}

export class CheckoutMethodTypeHelper {
    static getName(type: CheckoutMethodType): string {
        switch (type) {
            case CheckoutMethodType.OnSite:
                return $t('%VY');
            case CheckoutMethodType.Takeout:
                return $t('%xG');
            case CheckoutMethodType.Delivery:
                return $t('%tI');
        }
    }
}

export abstract class CheckoutMethod extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    // @field({ decoder: new EnumDecoder(CheckoutMethodType), defaultValue: () => CheckoutMethodType.Takeout })
    abstract type: CheckoutMethodType;

    @field({ decoder: StringDecoder })
    @field(TranslatedString.field({ ...NextVersion }))
    name = TranslatedString.create();

    @field({ decoder: StringDecoder })
    @field(TranslatedString.field({ ...NextVersion }))
    description = TranslatedString.create();

    @field({ decoder: WebshopTimeSlots })
    timeSlots: WebshopTimeSlots = WebshopTimeSlots.create({});

    get typeName() {
        return CheckoutMethodTypeHelper.getName(this.type);
    }

    clearStock() {
        for (const slot of this.timeSlots.timeSlots) {
            slot.clearStock();
        }
    }
}

export class WebshopTakeoutMethod extends CheckoutMethod {
    @field({
        decoder: new EnumDecoder(CheckoutMethodType),
        patchDefaultValue: () => CheckoutMethodType.Takeout,
        defaultValue: () => CheckoutMethodType.Takeout,
    }) // patchDefaultVAlue -> to include this value in all patches and make sure we can recognize the type of the patch
    type: CheckoutMethodType.Takeout;

    @field({ decoder: Address })
    address: Address;
}

/**
 * Choose a location and time to eat / consume the order
 */
export class WebshopOnSiteMethod extends CheckoutMethod {
    // Indicate this field exists for all versions, but the downgrade should get executed
    @field({
        decoder: new EnumDecoder(CheckoutMethodType),
        defaultValue: () => CheckoutMethodType.Takeout,
    })
    @field({
        decoder: new EnumDecoder(CheckoutMethodType),
        version: 105,
        downgrade: () => {
            // Return takeout method for old clients
            return CheckoutMethodType.Takeout;
        },
        patchDefaultValue: () => CheckoutMethodType.OnSite,
        defaultValue: () => CheckoutMethodType.OnSite,
    }) // patchDefaultVAlue -> to include this value in all patches and make sure we can recognize the type of the patch
    type: CheckoutMethodType.OnSite;

    // TODO: transform into an address with coordinates (used by e-tickets)
    @field({ decoder: Address })
    address: Address;
}

/**
 * If you want to have some sort of cost (e.g. delivery cost that is variable depending on the cart value)
 */
export class CheckoutMethodPrice extends AutoEncoder {
    @field({ decoder: IntegerDecoder })
    @field({ ...upgradePriceFrom2To4DecimalPlaces })
    price = 0;

    /**
     * At what price of the cart the discount price should be used instead.
     * If it is null, the discount price will never get used
     */
    @field({ decoder: IntegerDecoder, nullable: true })
    @field({ ...upgradePriceFrom2To4DecimalPlaces, nullable: true })
    minimumPrice: number | null = null;

    @field({ decoder: IntegerDecoder })
    @field({ ...upgradePriceFrom2To4DecimalPlaces })
    discountPrice = 0;

    /**
     * Whether the price drops once the cart reaches the minimum price.
     * Organizations can also use the minimum price to raise the price instead.
     */
    get hasReducedPrice() {
        return this.minimumPrice !== null && this.discountPrice < this.price;
    }
}

export class WebshopDeliveryMethod extends CheckoutMethod {
    @field({
        decoder: new EnumDecoder(CheckoutMethodType),
        patchDefaultValue: () => CheckoutMethodType.Delivery,
        defaultValue: () => CheckoutMethodType.Delivery,
    }) // patchDefaultVAlue -> to include this value in all patches and make sure we can recognize the type of the patch
    type: CheckoutMethodType.Delivery;

    @field({ decoder: CheckoutMethodPrice, version: 45 })
    price: CheckoutMethodPrice = CheckoutMethodPrice.create({});

    @field({ decoder: new ArrayDecoder(City), version: 46 })
    cities: City[] = [];

    @field({ decoder: new ArrayDecoder(Province), version: 46 })
    provinces: Province[] = [];

    @field({ decoder: new ArrayDecoder(CountryDecoder), version: 46 })
    countries: Country[] = [];
}

export type AnyCheckoutMethod = WebshopTakeoutMethod | WebshopDeliveryMethod | WebshopOnSiteMethod;
export type AnyCheckoutMethodPatch =
    | AutoEncoderPatchType<WebshopTakeoutMethod>
    | AutoEncoderPatchType<WebshopDeliveryMethod>
    | AutoEncoderPatchType<WebshopOnSiteMethod>;

export class AnyCheckoutMethodPatchDecoder {
    static decode(data: Data): AnyCheckoutMethodPatch {
        const type = data.field('type').enum(CheckoutMethodType);
        if (type === CheckoutMethodType.Takeout) {
            return WebshopTakeoutMethod.patchType().decode(data);
        }

        if (type === CheckoutMethodType.Delivery) {
            return WebshopDeliveryMethod.patchType().decode(data);
        }

        if (type === CheckoutMethodType.OnSite) {
            return WebshopOnSiteMethod.patchType().decode(data);
        }

        throw new SimpleError({
            code: 'invalid_field',
            message:
                'Unsupported checkout type in patch. Make sure checkout type is always set when patching.',
            field: data.addToCurrentField('type'),
        });
    }

    static patchType(): PatchableDecoder<AnyCheckoutMethodPatchDecoder> {
        // We never allow patches on this type
        return AnyCheckoutMethodPatchDecoder;
    }
}

export class AnyCheckoutMethodDecoder {
    static decode(data: Data): AnyCheckoutMethod {
        const type = data.field('type').enum(CheckoutMethodType);
        if (type === CheckoutMethodType.Takeout) {
            return WebshopTakeoutMethod.decode(data);
        }

        if (type === CheckoutMethodType.Delivery) {
            return WebshopDeliveryMethod.decode(data);
        }

        if (type === CheckoutMethodType.OnSite) {
            return WebshopOnSiteMethod.decode(data);
        }

        throw new SimpleError({
            code: 'invalid_field',
            message: 'Unsupported checkout type',
            field: data.addToCurrentField('type'),
        });
    }

    static patchType(): PatchableDecoder<AnyCheckoutMethodPatch> {
        // We never allow patches on this type
        return AnyCheckoutMethodPatchDecoder;
    }

    static patchIdentifier(): Decoder<string> {
        // We never allow patches on this type
        return StringDecoder;
    }
}

export enum WebshopType {
    /**
     * Simple webshop
     */
    Webshop = 'Webshop',
    Donations = 'Donations',
    TakeawayAndDelivery = 'TakeawayAndDelivery',

    Performance = 'Performance',
    Event = 'Event',
    Registrations = 'Registrations',
}

export enum WebshopTicketType {
    None = 'None',

    /**
     * Create a single ticket for every order. Used to scan the order on takeout
     */
    SingleTicket = 'SingleTicket',

    /**
     * Create a single ticket for every product in an order
     * + this disables the use of checkout methods
     * + this enables the use of locations and times on products
     */
    Tickets = 'Tickets',
}

export enum WebshopOrderMode {
    /**
     * Classic flow: product → cart item view → cart → checkout
     */
    Cart = 'Cart',

    /**
     * Only one cart item per order, no cart
     */
    Single = 'Single',

    /**
     * All products are listed with an amount input, no cart.
     */
    Bulk = 'Bulk',
}

export enum WebshopStatus {
    Open = 'Open',
    Closed = 'Closed',
    Archived = 'Archived',
}

export function getWebshopTypeName(type: WebshopType): string {
    switch (type) {
        case WebshopType.Performance:
            return $t('%1Nl');
        case WebshopType.Event:
            return $t('%1PG');
        case WebshopType.Registrations:
            return $t('%1EI');
        case WebshopType.TakeawayAndDelivery:
            return $t('%1OT');
        case WebshopType.Donations:
            return $t('%1O4');
        case WebshopType.Webshop:
            return $t('%1OV');
    }
}

export function getWebshopOrderModeName(mode: WebshopOrderMode, meta: WebshopMetaData): string {
    switch (mode) {
        case WebshopOrderMode.Cart:
            return $t('%1DQ');
        case WebshopOrderMode.Single: {
            if (meta.isTicketBased) {
                return $t('%Zyf');
            }
            if (meta.isRegistrations) {
                return $t('%ZyT');
            }
            return $t('%Zxs');
        }
        case WebshopOrderMode.Bulk:
            return $t('%Zzo');
    }
}

export function getWebshopStatusName(status: WebshopStatus): string {
    switch (status) {
        case WebshopStatus.Open:
            return $t('%1Nw');
        case WebshopStatus.Closed:
            return $t('%1PH');
        case WebshopStatus.Archived:
            return $t('%1Pg');
    }
}

export enum WebshopNumberingType {
    Continuous = 'Continuous',
    Random = 'Random',
}

export enum WebshopAuthType {
    Disabled = 'Disabled',
    Required = 'Required',
}

export class WebshopCrowdfunding extends AutoEncoder {
    /**
     * NOTE: We store an integer of the price up to 4 digits after the comma.
     * 1 euro = 10000.
     */
    @field({ decoder: IntegerDecoder, nullable: true })
    goalAmount: number | null = null;

    /**
     * Cached sum of the paid amounts (pricePaid) of all balance items of this webshop.
     *
     * NOTE: We store an integer of the price up to 4 digits after the comma.
     * 1 euro = 10000.
     */
    @field({ decoder: IntegerDecoder })
    progressAmount = 0;

    /**
     * Cached sum of the pending payment amounts (pricePending) of all balance items of this webshop.
     *
     * NOTE: We store an integer of the price up to 4 digits after the comma.
     * 1 euro = 10000.
     */
    @field({ decoder: IntegerDecoder })
    pendingAmount = 0;
}

export class WebshopMetaData extends AutoEncoder {
    @field({ decoder: StringDecoder })
    @field(TranslatedString.field({ ...NextVersion }))
    name = TranslatedString.create();

    @field({ decoder: StringDecoder })
    @field(TranslatedString.field({ ...NextVersion }))
    title = TranslatedString.create();

    @field({ decoder: StringDecoder })
    @field({
        decoder: RichText,
        version: 181,
        // Older data without a description already has the default value of the class here
        upgrade: (data: string | TranslatedRichText) =>
            typeof data === 'string' ? RichText.create({ text: data }) : data,
        downgrade: (data: RichText) => data.text,
        upgradePatch: (data: string | undefined) =>
            data === undefined ? undefined : RichText.create({ text: data }),
        downgradePatch: (data: RichText | AutoEncoderPatchType<RichText> | undefined) => data?.text,
    })
    @field(TranslatedRichText.field({ ...NextVersion }))
    description = TranslatedRichText.create();

    /**
     * Serves as a hint in the UI for better suggestions and UX.
     */
    @field({
        decoder: new EnumDecoder(WebshopType),
        version: 395,
        upgrade: function (this: WebshopMetaData) {
            if (this.type) {
                return this.type;
            }
            if (this.ticketType === WebshopTicketType.Tickets && this.seatingPlans.length > 0) {
                return WebshopType.Performance;
            }

            if (this.ticketType === WebshopTicketType.Tickets) {
                return WebshopType.Event;
            }
            return WebshopType.Webshop;
        },
    })
    type: WebshopType = WebshopType.Webshop;

    @field({ decoder: new EnumDecoder(WebshopTicketType), version: 105 })
    ticketType = WebshopTicketType.None;

    @field({ decoder: Image, nullable: true })
    coverPhoto: Image | null = null;

    @field({ decoder: BooleanDecoder, version: 94 })
    allowComments = false;

    /**
     * @deprecated
     * Replaced by customerSettings. Kept in sync for older clients, never read by new code.
     */
    @field({ decoder: BooleanDecoder, optional: true, field: 'phoneEnabled' })
    @field({
        decoder: BooleanDecoder,
        version: 419,
        field: 'phoneEnabled',
        downgrade: downgradeCustomerField('phone'),
        downgradePatch: downgradeCustomerFieldPatch('phone'),
    })
    legacyPhoneEnabled = true;

    /**
     * @deprecated
     * Replaced by customerSettings.
     */
    @field({ decoder: BooleanDecoder, version: 403, field: 'birthDayEnabled' })
    @field({
        decoder: BooleanDecoder,
        version: 419,
        field: 'birthDayEnabled',
        downgrade: downgradeCustomerField('birthDay'),
        downgradePatch: downgradeCustomerFieldPatch('birthDay'),
    })
    legacyBirthDayEnabled = false;

    /**
     * @deprecated
     * Replaced by customerSettings.
     */
    @field({ decoder: BooleanDecoder, version: 403, field: 'addressEnabled' })
    @field({
        decoder: BooleanDecoder,
        version: 419,
        field: 'addressEnabled',
        downgrade: downgradeCustomerField('address'),
        downgradePatch: downgradeCustomerFieldPatch('address'),
    })
    legacyAddressEnabled = false;

    /**
     * @deprecated
     * Replaced by customerSettings.
     */
    @field({ decoder: BooleanDecoder, version: 403, field: 'genderEnabled' })
    @field({
        decoder: BooleanDecoder,
        version: 419,
        field: 'genderEnabled',
        downgrade: downgradeCustomerField('gender'),
        downgradePatch: downgradeCustomerFieldPatch('gender'),
    })
    legacyGenderEnabled = false;

    /**
     * Details asked from the person placing the order. Replaces the deprecated *Enabled flags.
     */
    @field({
        decoder: CustomerSettings,
        version: 419,
        upgrade: function (this: WebshopMetaData) {
            return CustomerSettings.create({
                // Always asked from the person placing the order
                name: CustomerFieldRequirement.Required,
                email: CustomerFieldRequirement.Required,
                phone: toCustomerFieldRequirement(this.legacyPhoneEnabled),
                birthDay: toCustomerFieldRequirement(this.legacyBirthDayEnabled),
                gender: toCustomerFieldRequirement(this.legacyGenderEnabled),
                address: toCustomerFieldRequirement(this.legacyAddressEnabled),
            });
        },
        upgradePatch: function (this: AutoEncoderPatchType<WebshopMetaData>) {
            const patch = CustomerSettings.patch({});

            for (const [key, enabled] of [
                ['phone', this.legacyPhoneEnabled],
                ['birthDay', this.legacyBirthDayEnabled],
                ['gender', this.legacyGenderEnabled],
                ['address', this.legacyAddressEnabled],
            ] as const) {
                if (enabled !== undefined) {
                    patch[key] = toCustomerFieldRequirement(enabled);
                }
            }

            return patch;
        },
        defaultValue: () =>
            CustomerSettings.create({
                name: CustomerFieldRequirement.Required,
                email: CustomerFieldRequirement.Required,
                phone: CustomerFieldRequirement.Required,
            }),
    })
    @field({
        decoder: CustomerSettings,
        version: 424,
        defaultValue: () =>
            CustomerSettings.create({
                name: CustomerFieldRequirement.Required,
                email: CustomerFieldRequirement.Required,
            }),
    })
    customerSettings: CustomerSettings;

    @field({ decoder: BooleanDecoder, version: 242 })
    allowDiscountCodeEntry = false;

    @field({ decoder: new ArrayDecoder(RecordCategory as Decoder<RecordCategory>), optional: true })
    recordCategories: RecordCategory[] = [];

    /**
     * Every category that stores answers in `Checkout.recordAnswers`: the questions asked next to the
     * customer details, followed by the extra checkout steps.
     */
    get allRecordCategories(): RecordCategory[] {
        const customerCategory = this.customerSettings.recordCategory;
        return customerCategory
            ? [customerCategory, ...this.recordCategories]
            : this.recordCategories;
    }

    /**
     * @deprecated
     */
    @field({ decoder: new ArrayDecoder(WebshopField), version: 94 })
    customFields: WebshopField[] = [];

    @field({ decoder: new ArrayDecoder(AnyCheckoutMethodDecoder) })
    checkoutMethods: CheckoutMethod[] = [];

    @field({ decoder: new ArrayDecoder(SeatingPlan), version: 211 })
    seatingPlans: SeatingPlan[] = [];

    @field({ decoder: BooleanDecoder, version: 233, optional: true })
    reduceBranding = false;

    @field({ decoder: new ArrayDecoder(Discount), version: 235 })
    defaultDiscounts: Discount[] = [];

    /**
     * @deprecated
     * Use paymentConfiguration.paymentMethods instead
     */
    @field({
        decoder: new ArrayDecoder(new EnumDecoder(PaymentMethod)),
        version: 151,
        field: 'paymentMethods',
        optional: true, // We no longer expect this from the backend, so it can get removed in a future version
    })
    @field({
        decoder: new ArrayDecoder(new EnumDecoder(PaymentMethod)),
        version: 208,
        field: 'oldPaymentMethods',
        optional: true, // We no longer expect this from the backend, so it can get removed in a future version
        downgrade: function () {
            // This return value for old clients
            return this.paymentMethods;
        },
    })
    oldPaymentMethods: PaymentMethod[] = [PaymentMethod.Transfer];

    /**
     * @deprecated
     * Use paymentConfiguration.transferSettings instead
     */
    @field({
        decoder: TransferSettings,
        version: 49,
        field: 'transferSettings',
        optional: true, // We no longer expect this from the backend, so it can get removed in a future version
    })
    @field({
        decoder: TransferSettings,
        version: 208,
        field: 'oldTransferSettings',
        optional: true, // We no longer expect this from the backend, so it can get removed in a future version
        downgrade: function () {
            // This return value for old clients
            return this.transferSettings;
        },
    })
    oldTransferSettings = TransferSettings.create({});

    @field({
        decoder: PaymentConfiguration,
        version: 205,
        upgrade: function () {
            return PaymentConfiguration.create({
                transferSettings: this.oldTransferSettings,
                paymentMethods: this.oldPaymentMethods,
            });
        },
    })
    paymentConfiguration = PaymentConfiguration.create({});

    /**
     * @deprecated
     * Use paymentConfiguration.paymentMethods instead
     */
    get paymentMethods(): PaymentMethod[] {
        return this.paymentConfiguration.paymentMethods;
    }

    /**
     * @deprecated
     * Use paymentConfiguration.paymentMethods instead
     */
    get transferSettings(): TransferSettings {
        return this.paymentConfiguration.transferSettings;
    }

    @field({ decoder: new ArrayDecoder(Policy), version: 116 })
    policies: Policy[] = [];

    @field({ decoder: SponsorConfig, version: 226, nullable: true })
    sponsors: SponsorConfig | null = null;

    @field({ decoder: DateDecoder, nullable: true, version: 43 })
    availableUntil: Date | null = null;

    @field({ decoder: DateDecoder, nullable: true, version: 170 })
    openAt: Date | null = null;

    /**
     * Manually close a webshop
     */
    @field({ decoder: new EnumDecoder(WebshopStatus), version: 136 })
    status = WebshopStatus.Open;

    @field({ decoder: new EnumDecoder(WebshopLayout), version: 180 })
    layout = WebshopLayout.Default;

    /**
     * Split layout only: the title above the ordering part next to the content.
     * Empty = the default title, which depends on what the webshop sells (e.g. 'Tickets').
     */
    @field({ decoder: StringDecoder, version: 425 })
    @field(TranslatedString.field({ ...NextVersion }))
    orderTitle = TranslatedString.create();

    @field({ decoder: new EnumDecoder(DarkMode), version: 182 })
    darkMode = DarkMode.Off;

    @field({ decoder: StringDecoder, nullable: true, version: 183 })
    color: string | null = null;

    @field({ decoder: Image, nullable: true, version: 183 })
    horizontalLogo: Image | null = null;

    @field({ decoder: Image, nullable: true, version: 183 })
    squareLogo: Image | null = null;

    @field({ decoder: Image, nullable: true, version: 183 })
    horizontalLogoDark: Image | null = null;

    @field({ decoder: Image, nullable: true, version: 183 })
    squareLogoDark: Image | null = null;

    @field({ decoder: BooleanDecoder, version: 184 })
    useLogo = false;

    @field({ decoder: BooleanDecoder, optional: true, version: 183 })
    expandLogo = false;

    /**
     * Older clients only know the cartEnabled flag: true = Cart, false = Single. Bulk is sent to them as cartEnabled = true.
     */
    @field({ decoder: BooleanDecoder, version: 180, field: 'cartEnabled', upgrade: () => true })
    @field({
        decoder: new EnumDecoder(WebshopOrderMode),
        version: 422,
        upgrade: (cartEnabled: boolean) =>
            cartEnabled ? WebshopOrderMode.Cart : WebshopOrderMode.Single,
        downgrade: (orderMode: WebshopOrderMode) => orderMode !== WebshopOrderMode.Single,
    })
    orderMode = WebshopOrderMode.Cart;

    /**
     * Whether the domain name has been validated and is active. Only used to know if this domain should get used emails and in the dashboard.
     * This is to prevent invalid url's from being used in emails.
     * Lookups for a given domain still work if not active
     */
    @field({ decoder: BooleanDecoder, version: 135 })
    domainActive = false;

    @field({ decoder: new EnumDecoder(WebshopAuthType), version: 188 })
    authType: WebshopAuthType = WebshopAuthType.Disabled;

    @field({ decoder: StringDecoder, nullable: true, version: 374 })
    customCode: string | null = null;

    /**
     * The only language of the webshop. Null uses the language of the organization. With Multilingual, visitors choose
     * their language, also when the organization has a fixed language.
     */
    @field({ decoder: new EnumDecoder(Language), version: 404, defaultValue: () => Language.Dutch })
    @field({
        decoder: new EnumDecoder(Language),
        nullable: true,
        version: 414,
        upgrade: (d) => d,
        downgrade: (d) => (d === null ? Language.Dutch : d),
        defaultValue: () => null,
    })
    @field({
        decoder: new SymbolDecoder(new EnumDecoder(Language), Multilingual),
        nullable: true,
        ...NextVersion,
        downgrade: (d: Language | typeof Multilingual | null) => (d === Multilingual ? null : d),
        defaultValue: () => null,
    })
    defaultLanguage: Language | typeof Multilingual | null;

    /**
     * The only language the webshop is shown in, or null when visitors can choose their language.
     */
    getFixedLanguage(organizationLanguage: Language | null): Language | null {
        if (this.defaultLanguage === Multilingual) {
            return null;
        }
        return this.defaultLanguage ?? organizationLanguage;
    }

    /**
     * The language to use when the language of a customer is not known, also in a multilingual webshop.
     */
    getMainLanguage(organizationLanguage: Language | null): Language | null {
        return this.getFixedLanguage(organizationLanguage) ?? organizationLanguage;
    }

    /**
     * Enables crowdfunding: publicly shows the (goal and) progress of the total revenue of this webshop.
     * When null, the cached amounts are not calculated or updated.
     */
    @field({ decoder: WebshopCrowdfunding, nullable: true, version: 410 })
    crowdfunding: WebshopCrowdfunding | null = null;

    @field({ decoder: BooleanDecoder, version: 420 })
    noServiceFees = false;

    /**
     * Returns whether the webshop is event/ticketing based - regardless whether scanners are used or not
     */
    get isTicketBased() {
        return (
            this.type === WebshopType.Event ||
            this.type === WebshopType.Performance ||
            this.ticketType === WebshopTicketType.Tickets
        );
    }

    get isRegistrations() {
        return this.type === WebshopType.Registrations;
    }

    get hasTickets() {
        return (
            this.ticketType === WebshopTicketType.SingleTicket ||
            this.ticketType === WebshopTicketType.Tickets
        );
    }

    get hasSingleTickets() {
        return this.ticketType === WebshopTicketType.SingleTicket;
    }

    getEmailReplacements() {
        // Do not return a replacement in case we don't have a color (= default to organization color)
        if (!this.color) {
            return [];
        }

        return [
            Replacement.create({
                token: 'primaryColor',
                value: this.color,
            }),
            Replacement.create({
                token: 'primaryColorContrast',
                value: this.color ? Colors.getContrastColor(this.color) : '#fff',
            }),
        ];
    }
}

export class WebshopPrivateMetaData extends AutoEncoder {
    /**
     * Automatically has full access
     */
    @field({ decoder: StringDecoder, version: 59 })
    authorId = '';

    /**
     * @deprecated
     * Use role resources instead
     */
    @field({ decoder: PermissionsByRole, version: 60, optional: true })
    permissions = PermissionsByRole.create({});

    /**
     * @deprecated
     * Use role resources instead
     */
    @field({ decoder: PermissionsByRole, version: 202, optional: true })
    scanPermissions = PermissionsByRole.create({});

    @field({ decoder: IntegerDecoder, optional: true }) // Made optional because of multi-branch addition
    startNumber = 1;

    /**
     * DNS records that need to be set in order to activate mail domain and registration domain
     */
    @field({ decoder: new ArrayDecoder(DNSRecord), version: 135 })
    dnsRecords: DNSRecord[] = [];

    @field({ decoder: StringDecoder, nullable: true, version: 145 })
    defaultEmailId: string | null = null;

    @field({ decoder: new ArrayDecoder(StringDecoder), version: 163 })
    notificationEmails: string[] = [];

    @field({ decoder: new EnumDecoder(WebshopNumberingType), optional: true })
    numberingType = WebshopNumberingType.Continuous;

    static buildDNSRecords(domain: string): DNSRecord[] {
        if (!STAMHOOFD.domains.webshopCname) {
            throw new SimpleError({
                code: 'invalid_configuration',
                message: 'Missing configuration for webshop domain',
                human: $t('%tJ'),
                statusCode: 500,
            });
        }
        return [
            DNSRecord.create({
                type: DNSRecordType.CNAME,
                name: domain + '.',
                value: STAMHOOFD.domains.webshopCname + '.',
            }),
        ];
    }

    @field({ decoder: PrivatePaymentConfiguration, version: 175, field: 'providerConfiguration' })
    @field({ decoder: PrivatePaymentConfiguration, version: 205 })
    paymentConfiguration = PrivatePaymentConfiguration.create({});
}

export class WebshopServerMetaData extends AutoEncoder {
    @field({ decoder: StringDecoder })
    placeholder = '';
}
