import {
    ArrayDecoder,
    AutoEncoder,
    BooleanDecoder,
    DateDecoder,
    EnumDecoder,
    field,
    IntegerDecoder,
    MapDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import { v4 as uuidv4 } from 'uuid';

import { Formatter, Sorter, STMath } from '@stamhoofd/utility';
import { getPricingTypeSuffix, STPricingType } from './billing/STPackage.js';
import type { StamhoofdFilter } from '@stamhoofd/common-filters/StamhoofdFilter';
import { Payment, PrivatePayment } from './members/Payment.js';
import type { PriceBreakdown } from './PriceBreakdown.js';
import { TranslatedString } from './TranslatedString.js';
import { upgradePriceFrom2To4DecimalPlaces } from './upgradePriceFrom2To4DecimalPlaces.js';

export enum BalanceItemStatusV352 {
    Hidden = 'Hidden',
    Pending = 'Pending',
    Paid = 'Paid',
}

export enum BalanceItemStatus {
    /**
     * The balance is not yet due, but it can be paid. As soon as it is paid, it will transform into 'Due' and automatic status changes can happen to connected resources.
     */
    Hidden = 'Hidden',

    /**
     * This means payment of the amount is a requirement.
     */
    Due = 'Due',

    /**
     * This means the balance is no longer due. If there is any paid amount, it is refundable.
     * In case you don't want to refund the amount, you should change the status to 'Due' and change the amount to the amount that is not refundable.
     */
    Canceled = 'Canceled',
}

export enum VATExcemptReason {
    /**
     * IC Goederen
     * Btw verlegd: Art. 39 bis – intracommunautaire levering
     */
    IntraCommunityGoods = 'IntraCommunityGoods',

    /**
     * IC Diensten
     * Btw verlegd: Art 21 § 2 van het Belgische btw-wetboek
     */
    IntraCommunityServices = 'IntraCommunityServices',

    /**
     * Voucher voor meervoudig gebruik: niet onderworpen aan btw overeenkomstig artikel 22ter, § 2 van het Btw-Wetboek.
     * The VAT is due when the voucher is used.
     */
    MultiPurposeVoucher = 'MultiPurposeVoucher',
}

export function getVATExcemptReasonName(reason: VATExcemptReason): string {
    switch (reason) {
        case VATExcemptReason.IntraCommunityGoods:
            return $t('%1X7');
        case VATExcemptReason.IntraCommunityServices:
            return $t('%1XO');
        case VATExcemptReason.MultiPurposeVoucher:
            return $t('Voucher voor meervoudig gebruik');
    }
}

export function getVATExcemptInvoiceNote(reason: VATExcemptReason): string {
    switch (reason) {
        case VATExcemptReason.IntraCommunityGoods:
            return $t('%1Km');
        case VATExcemptReason.IntraCommunityServices:
            return $t('%1b3');
        case VATExcemptReason.MultiPurposeVoucher:
            return $t(
                'Voucher voor meervoudig gebruik (Multi-Purpose Voucher) – niet onderworpen aan btw overeenkomstig artikel 22ter, § 2 van het Btw-Wetboek. Btw is verschuldigd bij inwisseling van de voucher.',
            );
    }
}

export function getVATExcemptPeppolTaxCategoryCode(reason: VATExcemptReason): string {
    // ref https://docs.peppol.eu/poacc/billing/3.0/codelist/vatex/
    // We follow https://docs.billit.be/docs/ventilation-codes as this isn't super well documented or clear
    switch (reason) {
        case VATExcemptReason.IntraCommunityGoods:
            return 'K';
        case VATExcemptReason.IntraCommunityServices:
            return 'K';
        case VATExcemptReason.MultiPurposeVoucher:
            return 'O';
    }
}

export function getVATExcemptPeppolExemptionReasonCode(reason: VATExcemptReason): string | null {
    // ref https://docs.peppol.eu/poacc/billing/3.0/codelist/vatex/
    switch (reason) {
        case VATExcemptReason.IntraCommunityGoods:
            return 'VATEX-EU-IC';
        case VATExcemptReason.IntraCommunityServices:
            return 'VATEX-EU-IC';
        case VATExcemptReason.MultiPurposeVoucher:
            return 'VATEX-EU-O';
    }
}

export enum BalanceItemType {
    Registration = 'Registration',
    AdministrationFee = 'AdministrationFee',
    FreeContribution = 'FreeContribution',
    Order = 'Order',
    Other = 'Other',
    PlatformMembership = 'PlatformMembership',
    CancellationFee = 'CancellationFee',
    RegistrationBundleDiscount = 'RegistrationBundleDiscount',
    /**
     * Platform package activation (features)
     */
    STPackage = 'STPackage',
    ServiceFee = 'ServiceFee',
    TransferFee = 'TransferFee',

    /**
     * Discount by referral
     */
    ReferralDiscount = 'ReferralDiscount',

    /**
     * Buying credits. The credits themselves are kept in a separate credit account.
     */
    CreditPurchase = 'CreditPurchase',

    /**
     * Only used on invoices, never for a balance item: the credits that paid the other lines. These lines refer to the
     * balance item of the purchase and have its VAT, see CreditUsage.
     */
    CreditUsage = 'CreditUsage',
}

export function getBalanceItemTypeVATType(type: BalanceItemType): 'services' | 'goods' | null {
    switch (type) {
        case BalanceItemType.Order:
            return null; // unknown
        case BalanceItemType.Other:
            return null; // unknown
    }
    return 'services';
}

export function getBalanceItemStatusName(type: BalanceItemStatus): string {
    switch (type) {
        case BalanceItemStatus.Hidden:
            return $t('%UC');
        case BalanceItemStatus.Due:
            return $t('%lb');
        case BalanceItemStatus.Canceled:
            return $t('%gg');
    }
}

export function getBalanceItemTypeName(type: BalanceItemType): string {
    switch (type) {
        case BalanceItemType.Registration:
            return $t('%lc');
        case BalanceItemType.AdministrationFee:
            return $t('%xK');
        case BalanceItemType.FreeContribution:
            return $t('%Ot');
        case BalanceItemType.Order:
            return $t('%ld');
        case BalanceItemType.Other:
            return $t('%1JG');
        case BalanceItemType.PlatformMembership:
            return $t('%1Ny');
        case BalanceItemType.CancellationFee:
            return $t('%17G');
        case BalanceItemType.RegistrationBundleDiscount:
            return $t('%16L');
        case BalanceItemType.STPackage:
            return $t('%1Ms');
        case BalanceItemType.ServiceFee:
            return $t('%1UX');
        case BalanceItemType.TransferFee:
            return $t('%wZ');
        case BalanceItemType.ReferralDiscount:
            return $t('%1Uz');
        case BalanceItemType.CreditPurchase:
            return $t('Aankoop credits');
        case BalanceItemType.CreditUsage:
            return $t('Gebruikte credits');
    }
}

export function getBalanceItemTypeIcon(type: BalanceItemType): string {
    switch (type) {
        case BalanceItemType.Registration:
            return 'group';
        case BalanceItemType.AdministrationFee:
            return 'calculator';
        case BalanceItemType.FreeContribution:
            return 'gift';
        case BalanceItemType.Order:
            return 'basket';
        case BalanceItemType.Other:
            return 'box';
        case BalanceItemType.PlatformMembership:
            return 'membership-filled';
        case BalanceItemType.CancellationFee:
            return 'canceled';
        case BalanceItemType.RegistrationBundleDiscount:
            return 'label';
        case BalanceItemType.STPackage:
            return 'box';
        case BalanceItemType.ServiceFee:
            return 'calculator';
        case BalanceItemType.TransferFee:
            return 'calculator';
        case BalanceItemType.ReferralDiscount:
            return 'label';
        case BalanceItemType.CreditPurchase:
        case BalanceItemType.CreditUsage:
            return 'ticket';
    }
}

export enum BalanceItemRelationType {
    Webshop = 'Webshop', // Contains the name of the webshop
    Group = 'Group', // Contains the name of the group you registered for
    GroupPrice = 'GroupPrice', // Contains the price of the group you registered for
    GroupOptionMenu = 'GroupOptionMenu', // Contains the option menu that was chosen for the group
    GroupOption = 'GroupOption', // Contains the option that was chosen for the group
    Member = 'Member', // Contains the name of the member you registered
    MembershipType = 'MembershipType',
    RegistrationPeriod = 'RegistrationPeriod', // Contains the name of the registration period (working year) associated with the registration, discount or membership
    Discount = 'Discount', // Name and id of the related discount

    STPackage = 'STPackage', // Purchase - Stamhoofd specific
    STPricingType = 'STPricingType', // Purchase - Stamhoofd specific
    PaymentProvider = 'PaymentProvider', // Name of the payment provider associated with the fees
}

export function getBalanceItemRelationTypeName(type: BalanceItemRelationType): string {
    switch (type) {
        case BalanceItemRelationType.Webshop:
            return $t('%2N');
        case BalanceItemRelationType.Group:
            return $t('%lc');
        case BalanceItemRelationType.GroupPrice:
            return $t('%62');
        case BalanceItemRelationType.GroupOptionMenu:
            return $t('%Tb');
        case BalanceItemRelationType.GroupOption:
            return $t('%TE');
        case BalanceItemRelationType.Member:
            return $t('%1PM');
        case BalanceItemRelationType.MembershipType:
            return $t('%Zd6');
        case BalanceItemRelationType.RegistrationPeriod:
            return $t('%7Z');
        case BalanceItemRelationType.Discount:
            return $t('%176');
        case BalanceItemRelationType.STPackage:
            return $t('%1Ms');
        case BalanceItemRelationType.STPricingType:
            return $t('%1YH');
        case BalanceItemRelationType.PaymentProvider:
            return $t('%wX');
    }
}

export function getBalanceItemRelationTypeDescription(type: BalanceItemRelationType): string {
    switch (type) {
        case BalanceItemRelationType.Webshop:
            return $t('%le');
        case BalanceItemRelationType.Group:
            return $t('%lf');
        case BalanceItemRelationType.GroupPrice:
            return $t('%lg');
        case BalanceItemRelationType.GroupOptionMenu:
            return $t('%lh');
        case BalanceItemRelationType.GroupOption:
            return $t('%li');
        case BalanceItemRelationType.Member:
            return $t('%lj');
        case BalanceItemRelationType.MembershipType:
            return $t('%Zd5');
        case BalanceItemRelationType.RegistrationPeriod:
            return $t('%Zbp');
        case BalanceItemRelationType.Discount:
            return $t('%177');
        case BalanceItemRelationType.STPackage:
            return $t('%1Mv');
        case BalanceItemRelationType.STPricingType:
            return $t('%1Xo');
        case BalanceItemRelationType.PaymentProvider:
            return $t('%1bJ');
    }
}

/**
 * Determines which categories of balance items are relevant to list or filter for the given organization and platform.
 */
function getBalanceItemVisibility(
    organization: { id: string } | null,
    platform: { membershipOrganizationId: string | null },
): { showStamhoofdBilling: boolean; showMembership: boolean } {
    // A null organization means we are looking at the platform/membership organization itself (e.g. platform-wide views)
    const isMembershipOrganization =
        organization === null || organization.id === platform.membershipOrganizationId;

    return {
        // Packages, referral discounts and transaction/service fees are only billed to the Stamhoofd membership organization itself
        showStamhoofdBilling:
            STAMHOOFD.platformName.toLocaleLowerCase() === 'stamhoofd' &&
            STAMHOOFD.userMode === 'organization' &&
            isMembershipOrganization,
        // Platform memberships are only relevant for the membership organization of a platform
        showMembership: STAMHOOFD.userMode === 'platform' && isMembershipOrganization,
    };
}

/**
 * Returns the balance item types that are relevant to list or filter for the given organization and platform.
 * Non-applicable types (packages, referral discounts, transaction/service fees and platform memberships) are hidden.
 */
export function getApplicableBalanceItemTypes(
    organization: { id: string } | null,
    platform: { membershipOrganizationId: string | null },
): BalanceItemType[] {
    const { showStamhoofdBilling, showMembership } = getBalanceItemVisibility(
        organization,
        platform,
    );

    return Object.values(BalanceItemType).filter((type) => {
        switch (type) {
            case BalanceItemType.STPackage:
            case BalanceItemType.ReferralDiscount:
            case BalanceItemType.CreditPurchase:
            case BalanceItemType.TransferFee:
            case BalanceItemType.ServiceFee:
                return showStamhoofdBilling;
            case BalanceItemType.CreditUsage:
                return false;
            case BalanceItemType.PlatformMembership:
                return showMembership;
            default:
                return true;
        }
    });
}

/**
 * Returns the balance item relation types that are relevant to list or filter for the given organization and platform.
 * Non-applicable relations (packages, pricing types, payment providers and membership types) are hidden.
 */
export function getApplicableBalanceItemRelationTypes(
    organization: { id: string } | null,
    platform: { membershipOrganizationId: string | null },
): BalanceItemRelationType[] {
    const { showStamhoofdBilling, showMembership } = getBalanceItemVisibility(
        organization,
        platform,
    );

    return Object.values(BalanceItemRelationType).filter((type) => {
        switch (type) {
            case BalanceItemRelationType.STPackage:
            case BalanceItemRelationType.STPricingType:
            case BalanceItemRelationType.PaymentProvider:
                return showStamhoofdBilling;
            case BalanceItemRelationType.MembershipType:
                return showMembership;
            default:
                return true;
        }
    });
}

/**
 * Return true if it is allowed to group balance items if they have a different value for this relation type
 */
export function shouldAggregateOnRelationType(
    type: BalanceItemRelationType,
    item: { type: BalanceItemType; relations: Map<BalanceItemRelationType, BalanceItemRelation> },
): boolean {
    switch (type) {
        case BalanceItemRelationType.Group: {
            if (item.type === BalanceItemType.RegistrationBundleDiscount) {
                // Aggregate across all groups
                return true;
            }
            return false;
        }
        case BalanceItemRelationType.GroupPrice:
            // Only aggregate on group price if it is not for a specific option (we'll combine all options in one group, regardless of the corresponding groupPrice)
            return !item.relations.has(BalanceItemRelationType.GroupOption);
        case BalanceItemRelationType.Member:
            return true;
    }
    return false;
}

/**
 * Helps you understand what a balance item is for. It can be for multiple things at the same time, e.g. when it is an option to buy a ticket, it is also a ticket.
 */
export class BalanceItemRelation extends AutoEncoder {
    @field({ decoder: StringDecoder })
    id: string;

    @field({ decoder: StringDecoder })
    @field(TranslatedString.field({ version: 372 }))
    name = new TranslatedString();
}

/**
 * Whether a relation says which article an item is. The ones a member's own balance adds up across
 * (see shouldAggregateOnRelationType) don't, except the price: a member only ever has one price, but a
 * report over many members has to tell them apart.
 */
function isArticleRelationType(item: BalanceItem, relationType: BalanceItemRelationType): boolean {
    return (
        relationType === BalanceItemRelationType.GroupPrice ||
        !shouldAggregateOnRelationType(relationType, item)
    );
}

/**
 * The types whose itemTitle is their name, which is then the only thing that tells two of their
 * articles apart. Kept in sync with itemTitle by a test.
 *
 * Decided per type instead of per item: two items of the same type have to agree on what makes them the
 * same article, otherwise no filter can select exactly one of those articles.
 */
export const NAME_TITLED_BALANCE_ITEM_TYPES: ReadonlySet<BalanceItemType> = new Set([
    BalanceItemType.AdministrationFee,
    BalanceItemType.Other,
    BalanceItemType.ReferralDiscount,
    BalanceItemType.CreditPurchase,
    BalanceItemType.CreditUsage,
]);

function getArticleNameCode(item: BalanceItem): string {
    return NAME_TITLED_BALANCE_ITEM_TYPES.has(item.type) ? '-name-' + item.name : '';
}

export function doBalanceItemRelationsMatch(
    a: Map<BalanceItemRelationType, BalanceItemRelation>,
    b: Map<BalanceItemRelationType, BalanceItemRelation>,
    allowedDifference = 0,
) {
    if (allowedDifference === 0 && a.size !== b.size) {
        return false;
    }

    if (a.size === 0 || b.size === 0) {
        return false;
    }

    allowedDifference = Math.min(allowedDifference, a.size, b.size);

    let differences = 0;

    for (const [key, value] of a.entries()) {
        const other = b.get(key);
        if (!other || other.id !== value.id) {
            differences++;

            if (differences > allowedDifference) {
                return false;
            }
        }
    }

    for (const [key] of b.entries()) {
        const other = a.get(key);
        if (other) {
            // Already handled in previous loop
            continue;
        }

        differences++;

        if (differences > allowedDifference) {
            return false;
        }
    }

    return true;
}

/**
 * The VAT for a group of balance items sharing the same VAT rate (and exemption).
 */
export type BalanceItemVATSubtotal = {
    VATPercentage: number;
    VATExcempt: VATExcemptReason | null;
    /**
     * Value on which the VAT is calculated (taxable amount, excluding VAT)
     */
    taxablePrice: number;
    VAT: number;
};

/**
 * Fee days are cut in the display timezone (Mollie) or in UTC (Stripe): formatted date when the
 * period is one day in either, null otherwise.
 */
function getFeeDay(startDate: Date, endDate: Date): string | null {
    if (Formatter.dateIso(startDate) === Formatter.dateIso(endDate)) {
        return Formatter.date(startDate, true);
    }
    if (startDate.toISOString().slice(0, 10) === endDate.toISOString().slice(0, 10)) {
        return Formatter.date(startDate, true, { timezone: 'UTC' });
    }
    return null;
}

export class BalanceItem extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    @field({ decoder: new EnumDecoder(BalanceItemType), version: 307 })
    type = BalanceItemType.Other;

    @field({
        decoder: new MapDecoder(new EnumDecoder(BalanceItemRelationType), BalanceItemRelation),
        version: 307,
    })
    relations: Map<BalanceItemRelationType, BalanceItemRelation> = new Map();

    @field({ decoder: StringDecoder, field: 'description' })
    @field({ decoder: StringDecoder, field: 'name', version: 416 })
    name = '';

    /**
     * Optional extra text for the item, shown below the name (e.g. on invoices)
     */
    @field({ decoder: StringDecoder, nullable: true, version: 416 })
    description: string | null = null;

    /**
     * quantity, should be renamed to quantity in the future
     */
    @field({ decoder: IntegerDecoder, version: 307 })
    amount = 1;

    get quantity() {
        return this.amount;
    }

    set quantity(value: number) {
        this.amount = value;
    }

    /**
     * Price per piece
     *
     * NOTE: We store an integer of the price up to 4 digits after the comma.
     * 1 euro = 10000.
     * 0,01 euro = 100
     * 0,0001 euro = 1
     *
     * This is required for correct VAT calculations without intermediate rounding.
     */
    @field({ decoder: IntegerDecoder, field: 'price' })
    @field({ decoder: IntegerDecoder, field: 'unitPrice', version: 307 })
    @field({ ...upgradePriceFrom2To4DecimalPlaces })
    unitPrice = 0; // unit price

    @field({ decoder: IntegerDecoder, nullable: true, version: 390 })
    VATPercentage: number | null = null;

    @field({ decoder: BooleanDecoder, version: 390 })
    VATIncluded = true;

    /**
     * Whether there is a VAT excempt reason.
     * Note: keep the original VAT in these cases. On time of payment or invoicing, the VAT excemption will be revalidated.
     * If that fails, we can still charge the VAT.
     */
    @field({ decoder: new EnumDecoder(VATExcemptReason), nullable: true, version: 390 })
    VATExcempt: VATExcemptReason | null = null;

    @field({ decoder: DateDecoder, nullable: true, version: 398 })
    paidAt: Date | null;

    /**
     * @deprecated use priceWithVAT in combination with isDue
     *
     * NOTE: We store an integer of the price up to 4 digits after the comma.
     * 1 euro = 10000.
     * 0,01 euro = 100
     * 0,0001 euro = 1
     *
     * This is required for correct VAT calculations without intermediate rounding.
     */
    get price() {
        if (
            this.status === BalanceItemStatus.Hidden ||
            this.status === BalanceItemStatus.Canceled
        ) {
            return 0;
        }
        return this.priceWithVAT;
    }

    /**
     * Total price that needs to be paid, not including already paid or pending payments.
     *
     * The difference with priceWithVAT is that it takes into account canceled and hidden balance items
     */
    get payablePriceWithVAT() {
        if (
            this.status === BalanceItemStatus.Hidden ||
            this.status === BalanceItemStatus.Canceled
        ) {
            return 0;
        }
        return this.priceWithVAT;
    }

    /**
     * The number of pieces that are actually charged.
     *
     * The difference with quantity is that it takes into account canceled and hidden balance items
     */
    get payableQuantity() {
        if (
            this.status === BalanceItemStatus.Hidden ||
            this.status === BalanceItemStatus.Canceled
        ) {
            return 0;
        }
        return this.amount;
    }

    /**
     * Total price excluding VAT that needs to be paid.
     *
     * The difference with priceWithoutVAT is that it takes into account canceled and hidden balance items
     */
    get payablePriceWithoutVAT() {
        if (
            this.status === BalanceItemStatus.Hidden ||
            this.status === BalanceItemStatus.Canceled
        ) {
            return 0;
        }
        return this.priceWithoutVAT;
    }

    /**
     * Difference here is that when the VAT is excempt, this is still set, while VAT will be zero.
     */
    get calculatedVAT() {
        if (!this.VATPercentage) {
            // VAT percentage not set, so treat as 0%
            return 0;
        }

        if (this.VATIncluded) {
            // Calculate VAT on price incl. VAT, which is not 100% correct and causes roudning issues
            return (
                this.unitPrice * this.amount -
                STMath.round((this.unitPrice * this.amount * 100) / (100 + this.VATPercentage))
            );
        }

        // Note: the rounding is only to avoid floating point errors in software, this should not cause any actual rounding
        // That is the reason why we store it up to 4 digits after comma
        return STMath.round((this.VATPercentage * this.unitPrice * this.amount) / 100);
    }

    /**
     * Note, this is not 100% accurate.
     * Legally we most often need to calculate the VAT on invoice level and round it there.
     * Technically we cannot pass infinite accurate numbers around in a system to avoid rounding. The returned number is
     * therefore rounded up to 4 digits after the comma. On normal amounts, with only 2 digits after the comma, this won't lose accuracy.
     * So the VAT calculation needs to happen at the end again before payment.
     */
    get VAT() {
        if (this.VATExcempt) {
            // Exempt from VAT
            return 0;
        }

        return this.calculatedVAT;
    }

    get priceWithVAT() {
        return this.priceWithoutVAT + this.VAT;
    }

    /**
     * Note: when the VAT is already included, the result of this will be unreliable because of rounding issues.
     * Do not use this in calculations!
     */
    get priceWithoutVAT() {
        if (this.VATIncluded) {
            return this.unitPrice * this.amount - this.calculatedVAT;
        }

        return this.unitPrice * this.amount;
    }

    get unitPriceWithVAT() {
        if (this.amount === 0) {
            return 0;
        }
        return STMath.round(this.priceWithVAT / this.amount);
    }

    get unitPriceWithoutVAT() {
        if (this.amount === 0) {
            return 0;
        }
        return STMath.round(this.priceWithoutVAT / this.amount);
    }

    /**
     * NOTE: We store an integer of the price up to 4 digits after the comma.
     * 1 euro = 10000.
     * 0,01 euro = 100
     * 0,0001 euro = 1
     *
     * This is required for correct VAT calculations without intermediate rounding.
     */
    get priceOpen() {
        if (this.status !== BalanceItemStatus.Due) {
            return -this.pricePaid - this.pricePending;
        }
        return this.priceWithVAT - this.pricePaid - this.pricePending;
    }

    /**
     * Cached value, for optimizations
     *
     * NOTE: We store an integer of the price up to 4 digits after the comma.
     * 1 euro = 10000.
     * 0,01 euro = 100
     * 0,0001 euro = 1
     *
     * This is required for correct VAT calculations without intermediate rounding.
     */
    @field({ decoder: IntegerDecoder })
    @field({ ...upgradePriceFrom2To4DecimalPlaces })
    pricePaid = 0;

    /**
     * Cached value, for optimizations
     *
     * NOTE: We store an integer of the price up to 4 digits after the comma.
     * 1 euro = 10000.
     * 0,01 euro = 100
     * 0,0001 euro = 1
     *
     * This is required for correct VAT calculations without intermediate rounding.
     */
    @field({ decoder: IntegerDecoder, version: 335 })
    @field({ ...upgradePriceFrom2To4DecimalPlaces })
    pricePending = 0;

    @field({ decoder: IntegerDecoder, version: 398, defaultValue: () => 0 })
    priceInvoiced: number;

    /**
     * How much has been invoiced
     */
    // @field({ decoder: IntegerDecoder, ... NextVersion })
    // priceInvoiced = 0;

    @field({ decoder: DateDecoder, nullable: true, version: 353 })
    dueAt: Date | null = null;

    @field({ decoder: DateDecoder })
    createdAt = new Date();

    @field({ decoder: DateDecoder, nullable: true, version: 399 })
    startDate: Date | null;

    @field({ decoder: DateDecoder, nullable: true, version: 399 })
    endDate: Date | null;

    @field({ decoder: new EnumDecoder(BalanceItemStatusV352) })
    @field({
        decoder: new EnumDecoder(BalanceItemStatus),
        version: 353,
        upgrade(old) {
            switch (old) {
                case BalanceItemStatusV352.Pending:
                    return BalanceItemStatus.Due;
                case BalanceItemStatusV352.Paid:
                    return BalanceItemStatus.Due;
            }
            return old as BalanceItemStatus;
        },
        downgrade(newer) {
            switch (newer) {
                case BalanceItemStatus.Due:
                    return BalanceItemStatusV352.Pending;
                case BalanceItemStatus.Canceled:
                    return BalanceItemStatusV352.Pending;
            }
            return newer as BalanceItemStatusV352;
        },
    })
    status: BalanceItemStatus = BalanceItemStatus.Due;

    get isPaid() {
        return this.pricePaid === this.priceWithVAT;
    }

    get isDue() {
        if (
            this.status === BalanceItemStatus.Hidden ||
            this.status === BalanceItemStatus.Canceled
        ) {
            if (this.priceOpen !== 0) {
                // A paid amount remaining
                return true;
            }
            return false;
        }

        return this.dueAt === null || this.dueAt <= BalanceItem.getDueOffset();
    }

    get isOverDue() {
        return this.priceOpen > 0 && this.dueAt !== null && this.dueAt <= new Date();
    }

    @field({ decoder: StringDecoder })
    organizationId = '';

    @field({ decoder: StringDecoder, nullable: true })
    memberId: string | null = null;

    @field({ decoder: StringDecoder, nullable: true })
    userId: string | null = null;

    @field({ decoder: StringDecoder, nullable: true })
    registrationId: string | null = null;

    @field({ decoder: StringDecoder, nullable: true, version: 353 })
    payingOrganizationId: string | null = null;

    @field({ decoder: StringDecoder, nullable: true, version: 394 })
    orderId: string | null = null;

    static getDueOffset(from: Date = new Date()) {
        const d = new Date(from.getTime() + 1000 * 60 * 60 * 24 * 7); // Added to outstanding balance 7 days before due date

        // Set time to midnight in Brussels timezone
        const l = Formatter.luxon(d);
        l.set({ hour: 0, minute: 0, second: 0, millisecond: 0 });

        return l.toJSDate();
    }

    static getOutstandingBalance(items: BalanceItem[]) {
        // Get sum of balance payments
        const totalPending = items.map((p) => p.pricePending).reduce((t, total) => total + t, 0);
        const totalPaid = items.map((p) => p.pricePaid).reduce((t, total) => total + t, 0);
        const totalPrice = items.map((p) => p.priceWithVAT).reduce((t, total) => total + t, 0);
        const payablePriceWithVAT = items
            .map((p) => p.payablePriceWithVAT)
            .reduce((t, total) => total + t, 0);
        const totalOpen = items.map((p) => p.priceOpen).reduce((t, total) => total + t, 0);

        return {
            priceWithVAT: totalPrice,
            payablePriceWithVAT,
            pricePending: totalPending,
            priceOpen: totalOpen,
            pricePaid: totalPaid,
        };
    }

    /**
     * Groups the VAT of the given balance items per VAT rate (and exemption).
     * Sums the payable prices: taxablePrice + VAT = the payable price including VAT of each group.
     * Items without VAT and empty groups are left out.
     */
    static getPayableVATBreakdown(items: BalanceItem[]): BalanceItemVATSubtotal[] {
        const map = new Map<string, BalanceItemVATSubtotal>();

        for (const item of items) {
            if (!item.VATPercentage && !item.VATExcempt) {
                continue;
            }

            // Exempt items are grouped per exemption reason with a 0% rate, like on invoices
            const VATPercentage = item.VATExcempt ? 0 : (item.VATPercentage ?? 0);
            const key = VATPercentage + '-' + (item.VATExcempt ?? '');
            let subtotal = map.get(key);
            if (!subtotal) {
                subtotal = {
                    VATPercentage,
                    VATExcempt: item.VATExcempt,
                    taxablePrice: 0,
                    VAT: 0,
                };
                map.set(key, subtotal);
            }

            subtotal.taxablePrice += item.payablePriceWithoutVAT;
            subtotal.VAT += item.payablePriceWithVAT - item.payablePriceWithoutVAT;
        }

        return Array.from(map.values())
            .filter((subtotal) => subtotal.taxablePrice !== 0 || subtotal.VAT !== 0)
            .sort((a, b) => Sorter.byNumberValue(a.VATPercentage, b.VATPercentage));
    }

    static filterBalanceItems(items: BalanceItem[]) {
        return items
            .filter((i) => i.priceOpen !== 0)
            .sort((a, b) =>
                Sorter.stack(
                    Sorter.byDateValue(b.dueAt ?? new Date(0), a.dueAt ?? new Date(0)),
                    Sorter.byDateValue(b.createdAt, a.createdAt),
                ),
            );
    }

    static filterPayableBalanceItems(items: BalanceItem[]) {
        return items
            .filter((i) => i.priceOpen > 0)
            .sort((a, b) =>
                Sorter.stack(
                    Sorter.byDateValue(b.dueAt ?? new Date(0), a.dueAt ?? new Date(0)),
                    Sorter.byDateValue(b.createdAt, a.createdAt),
                ),
            );
    }

    static filterDiscountBalanceItems(items: BalanceItem[]) {
        return items
            .filter((i) => i.priceOpen < 0)
            .sort((a, b) =>
                Sorter.stack(
                    Sorter.byDateValue(b.dueAt ?? new Date(0), a.dueAt ?? new Date(0)),
                    Sorter.byDateValue(b.createdAt, a.createdAt),
                ),
            );
    }

    get paymentShortDescription(): string {
        // This doesn't list individual options
        switch (this.type) {
            case BalanceItemType.Registration: {
                const option = this.relations.get(BalanceItemRelationType.GroupOption);
                const group =
                    this.relations.get(BalanceItemRelationType.Group)?.name.toString() || $t('%lk');

                if (option) {
                    return $t('%ll') + ' ' + group;
                }

                const member = this.relations.get(BalanceItemRelationType.Member);
                if (member) {
                    return $t('%1Mt', { name: member.name, group });
                }

                return $t('%lm') + ' ' + group;
            }

            case BalanceItemType.RegistrationBundleDiscount: {
                const discount = this.relations.get(BalanceItemRelationType.Discount);
                return (
                    discount?.name?.toString() ||
                    getBalanceItemTypeName(BalanceItemType.RegistrationBundleDiscount)
                );
            }

            case BalanceItemType.CancellationFee: {
                const option = this.relations.get(BalanceItemRelationType.GroupOption);
                const group = this.relations.get(BalanceItemRelationType.Group)?.name.toString();

                if (group) {
                    if (option) {
                        return $t('%ln') + ' ' + group;
                    }

                    return $t('%lo') + ' ' + group;
                }
                return $t('%lp');
            }
            case BalanceItemType.AdministrationFee:
                return $t('%lq');
            case BalanceItemType.FreeContribution:
                return $t('%lr');
            case BalanceItemType.Order:
                return (
                    this.relations.get(BalanceItemRelationType.Webshop)?.name.toString() ||
                    $t('%ls')
                );
            case BalanceItemType.Other:
                return this.name;
            case BalanceItemType.PlatformMembership:
                return (
                    $t('%lt') +
                        ' ' +
                        this.relations.get(BalanceItemRelationType.MembershipType)?.name ||
                    $t('%lu')
                );
            case BalanceItemType.STPackage:
                return this.itemTitle;
            case BalanceItemType.ServiceFee:
                return $t('%1dA');
            case BalanceItemType.TransferFee:
                return $t('%1Wb');
            case BalanceItemType.ReferralDiscount:
                return $t('%1VM');
            case BalanceItemType.CreditPurchase:
            case BalanceItemType.CreditUsage:
                return $t('Credits');
        }
    }

    /**
     * To help split payments in categories: return a more detailed category than purely the type
     */
    get category(): string {
        switch (this.type) {
            case BalanceItemType.Registration: {
                return (
                    this.relations.get(BalanceItemRelationType.Group)?.name.toString() ?? $t('%lv')
                );
            }
            case BalanceItemType.RegistrationBundleDiscount: {
                const discount = this.relations.get(BalanceItemRelationType.Discount);
                return (
                    discount?.name.toString() ||
                    getBalanceItemTypeName(BalanceItemType.RegistrationBundleDiscount)
                );
            }
            case BalanceItemType.CancellationFee:
                return (
                    this.relations.get(BalanceItemRelationType.Group)?.name.toString() ??
                    this.relations.get(BalanceItemRelationType.Webshop)?.name.toString() ??
                    this.relations.get(BalanceItemRelationType.MembershipType)?.name.toString() ??
                    $t('%lw')
                );
            case BalanceItemType.AdministrationFee:
                return $t('%lq');
            case BalanceItemType.FreeContribution:
                return $t('%lr');
            case BalanceItemType.Order:
                return (
                    this.relations.get(BalanceItemRelationType.Webshop)?.name.toString() ??
                    $t('%ls')
                );
            case BalanceItemType.Other:
                return this.name;
            case BalanceItemType.PlatformMembership:
                return (
                    this.relations.get(BalanceItemRelationType.MembershipType)?.name.toString() ??
                    $t('%BV')
                );
            case BalanceItemType.STPackage:
                return $t('%1Mu');
            case BalanceItemType.ServiceFee:
                return $t('%1dA');
            case BalanceItemType.TransferFee:
                return $t('%1Wb');
            case BalanceItemType.ReferralDiscount:
                return $t('%1VM');
            case BalanceItemType.CreditPurchase:
            case BalanceItemType.CreditUsage:
                return $t('Credits');
        }
    }

    /**
     * The relations this kind of item can be named after in `category`, most specific first. The first
     * one that is set names the item, the ones before it are missing.
     */
    get categoryRelationTypes(): BalanceItemRelationType[] {
        switch (this.type) {
            case BalanceItemType.Registration:
                // Options that were bought for a registration belong to the same group
                return [BalanceItemRelationType.Group];
            case BalanceItemType.RegistrationBundleDiscount:
                return [BalanceItemRelationType.Discount];
            case BalanceItemType.CancellationFee:
                return [
                    BalanceItemRelationType.Group,
                    BalanceItemRelationType.Webshop,
                    BalanceItemRelationType.MembershipType,
                ];
            case BalanceItemType.Order:
                return [BalanceItemRelationType.Webshop];
            case BalanceItemType.PlatformMembership:
                return [BalanceItemRelationType.MembershipType];
        }

        return [];
    }

    /**
     * The relation this item is named after in `category`, if it has one. An item can carry more
     * relations than this one: a bundle discount is for a group, but it is a discount.
     */
    get categoryRelationType(): BalanceItemRelationType | null {
        return this.categoryRelationTypes.find((type) => this.relations.has(type)) ?? null;
    }

    /**
     * Identifies the category of this item, so items of the same category can be added together even
     * when the name they are shown under changed in the meantime (e.g. a renamed group or webshop).
     *
     * Follows the same rules as `category`: whatever that getter names the item after, this getter
     * identifies.
     */
    get categoryId(): string {
        const relationType = this.categoryRelationType;

        if (relationType) {
            return this.type + ':' + this.relations.get(relationType)!.id;
        }

        if (this.type === BalanceItemType.Other) {
            // These have no relations: the name is the only thing that distinguishes them
            return this.type + ':' + this.name;
        }

        // Everything else is one category per type
        return this.type;
    }

    /**
     * Selects every balance item of the same category, so a selection can be narrowed down to it.
     *
     * Follows `categoryId`: the items this selects are exactly the ones that have the same categoryId.
     */
    get categoryFilter(): StamhoofdFilter {
        const relationType = this.categoryRelationType;
        const filters: StamhoofdFilter[] = [{ type: this.type }];

        // The item is named after the first relation that is set, so every relation that is more
        // specific than that one has to be missing here too
        for (const candidate of this.categoryRelationTypes) {
            filters.push({
                relations: {
                    [candidate]: {
                        id: candidate === relationType ? this.relations.get(candidate)!.id : null,
                    },
                },
            });

            if (candidate === relationType) {
                break;
            }
        }

        if (this.type === BalanceItemType.Other) {
            // These have no relations: the name is the only thing that distinguishes them
            filters.push({ name: this.name });
        }

        return { $and: filters };
    }

    /**
     * Identifies the article this item is for.
     *
     * This is the same unit a member sees on their own balance (see groupCode), with three differences
     * that matter for a report over many members:
     * - the chosen price is part of the article, because a member only ever has one price and doesn't
     *   need to tell them apart;
     * - what the article costs is not, because the same article sold at a reduced price to one member
     *   is still the same article. The same goes for the due date and the status;
     * - the fees of all periods are the same article.
     */
    get articleCode(): string {
        const relations = Array.from(this.relations.entries())
            .filter(([key]) => isArticleRelationType(this, key))
            .map(([key, value]) => key + '-' + value.id)
            // The order in which relations were added is not part of the article
            .sort();

        return 'type-' + this.type + getArticleNameCode(this) + '-relations-' + relations.join('-');
    }

    /**
     * Selects every balance item of the same article, so a selection can be narrowed down to it.
     *
     * Follows `articleCode`: the items this selects are exactly the ones that have the same
     * articleCode, so a relation this article doesn't have has to be missing there too.
     */
    get articleFilter(): StamhoofdFilter {
        const filters: StamhoofdFilter[] = [{ type: this.type }];

        for (const relationType of Object.values(BalanceItemRelationType)) {
            if (!isArticleRelationType(this, relationType)) {
                continue;
            }

            filters.push({
                relations: { [relationType]: { id: this.relations.get(relationType)?.id ?? null } },
            });
        }

        if (NAME_TITLED_BALANCE_ITEM_TYPES.has(this.type)) {
            filters.push({ name: this.name });
        }

        return { $and: filters };
    }

    get groupDescription() {
        switch (this.type) {
            case BalanceItemType.Registration: {
                const option = this.relations.get(BalanceItemRelationType.GroupOption);
                if (option) {
                    const group =
                        this.relations.get(BalanceItemRelationType.Group)?.name || $t('%lk');
                    return $t('%lx') + ' ' + group;
                }
                break;
            }
            case BalanceItemType.CancellationFee: {
                const list: string[] = [];
                // List all relations
                for (const [key, value] of this.relations.entries()) {
                    if (shouldAggregateOnRelationType(key, this)) {
                        list.push(
                            getBalanceItemRelationTypeName(key) + ': ' + value.name.toString(),
                        );
                    }
                }
                return list.join('\n');
            }
            case BalanceItemType.ServiceFee:
            case BalanceItemType.TransferFee:
                // All fees in a group have the same provider
                return this.itemDescription;
        }
        return null;
    }

    get priceBreakown(): PriceBreakdown {
        const all = [
            {
                name: $t('%ly'),
                price: this.pricePaid,
            },
            {
                name: $t('%1OL'),
                price: this.pricePending,
            },
        ].filter((a) => a.price !== 0);

        if (this.VATPercentage) {
            // Add VAT
            all.unshift(
                {
                    name: $t('%1I8'),
                    price: this.priceWithoutVAT,
                },
                {
                    name: $t('%1I9'),
                    price: this.VAT,
                },
                {
                    name: $t('%1IA'),
                    price: this.priceWithVAT,
                },
            );
        } else if (all.length > 0) {
            all.unshift({
                name: $t('%lz'),
                price: this.priceWithVAT,
            });
        }

        return [
            ...all,
            {
                name: this.priceOpen < 0 ? $t('%10b') : $t('%m0'),
                price: Math.abs(this.priceOpen),
            },
        ];
    }

    /**
     * Unique identifier whithing a reporting group
     */
    get groupCode() {
        if (this.type === BalanceItemType.Other) {
            return (
                'type-' +
                this.type +
                '-' +
                this.status +
                '-unit-price-' +
                this.unitPrice +
                '-vat-percentage-' +
                this.VATPercentage +
                '-vat-included-' +
                this.VATIncluded +
                '-vat-excempt-' +
                this.VATExcempt +
                '-name-' +
                this.name +
                '-due-date-' +
                (this.dueAt ? Formatter.dateIso(this.dueAt) : 'null')
            );
        }

        return (
            'type-' +
            this.type +
            '-' +
            this.status +
            '-unit-price-' +
            this.unitPrice +
            '-vat-percentage-' +
            this.VATPercentage +
            '-vat-included-' +
            this.VATIncluded +
            '-vat-excempt-' +
            this.VATExcempt +
            '-due-date-' +
            (this.dueAt ? Formatter.dateIso(this.dueAt) : 'null') +
            this.feePeriodCode +
            '-relations' +
            Array.from(this.relations.entries())
                .filter(([key]) => !shouldAggregateOnRelationType(key, this))
                .map(([key, value]) => key + '-' + value.id)
                .join('-')
        );
    }

    /**
     * The period is part of the title of a fee, so fees of different periods are never the same item
     */
    private get feePeriodCode() {
        if (this.type !== BalanceItemType.ServiceFee && this.type !== BalanceItemType.TransferFee) {
            return '';
        }
        return (
            '-period-' +
            (this.startDate ? Formatter.dateIso(this.startDate) : 'null') +
            '-' +
            (this.endDate ? Formatter.dateIso(this.endDate) : 'null')
        );
    }

    /**
     * When displayed as a single item
     */
    get itemTitle(): string {
        switch (this.type) {
            case BalanceItemType.Registration: {
                const option = this.relations.get(BalanceItemRelationType.GroupOption);
                if (option) {
                    const optionMenu = this.relations.get(BalanceItemRelationType.GroupOptionMenu);
                    return (optionMenu?.name ?? $t('%Gr')) + ': ' + option.name;
                }
                const group = this.relations.get(BalanceItemRelationType.Group)?.name || $t('%lk');
                const price = this.relations
                    .get(BalanceItemRelationType.GroupPrice)
                    ?.name.toString();
                return (
                    $t('%m1') +
                    ' ' +
                    group +
                    (price && price !== 'Standaardtarief' ? ' (' + price + ')' : '')
                );
            }
            case BalanceItemType.RegistrationBundleDiscount: {
                const discount = this.relations.get(BalanceItemRelationType.Discount);

                if (this.price > 0) {
                    // Undo the discount
                    return (
                        $t('%175') +
                        ' (' +
                        (discount?.name.toString() ||
                            getBalanceItemTypeName(BalanceItemType.RegistrationBundleDiscount)) +
                        ')'
                    );
                }
                return (
                    discount?.name.toString() ||
                    getBalanceItemTypeName(BalanceItemType.RegistrationBundleDiscount)
                );
            }
            case BalanceItemType.CancellationFee:
                return $t('%17G');
            case BalanceItemType.AdministrationFee: {
                return this.name || $t('%xK');
            }
            case BalanceItemType.FreeContribution:
                return $t('%Ot');
            case BalanceItemType.Order:
                return (
                    this.relations.get(BalanceItemRelationType.Webshop)?.name.toString() ||
                    $t('%m2')
                );
            case BalanceItemType.Other:
                return this.name;
            case BalanceItemType.PlatformMembership:
                return (
                    $t('%m3') +
                        ' ' +
                        this.relations
                            .get(BalanceItemRelationType.MembershipType)
                            ?.name.toString() || $t('%m4')
                );
            case BalanceItemType.STPackage: {
                const pack = this.relations.get(BalanceItemRelationType.STPackage);
                return pack?.name.toString() || getBalanceItemTypeName(BalanceItemType.STPackage);
            }
            case BalanceItemType.ServiceFee: {
                if (!this.startDate || !this.endDate) {
                    return $t('%1UX');
                }
                const day = getFeeDay(this.startDate, this.endDate);
                return day
                    ? $t('%1cJ', { date: day })
                    : $t('%1Z1', {
                          startDate: Formatter.startDate(this.startDate, false, true),
                          endDate: Formatter.endDate(this.endDate, false, true),
                      });
            }
            case BalanceItemType.TransferFee: {
                if (!this.startDate || !this.endDate) {
                    return $t('%wZ');
                }
                const day = getFeeDay(this.startDate, this.endDate);
                return day
                    ? $t('%1Yq', { date: day })
                    : $t('%1bd', {
                          startDate: Formatter.startDate(this.startDate, false, true),
                          endDate: Formatter.endDate(this.endDate, false, true),
                      });
            }
        }
        return this.name;
    }

    /**
     * When displayed as a single item
     */
    get itemDescription() {
        switch (this.type) {
            case BalanceItemType.Registration: {
                const option = this.relations.get(BalanceItemRelationType.GroupOption);
                const descriptions: string[] = [];
                if (option) {
                    const group =
                        this.relations.get(BalanceItemRelationType.Group)?.name.toString() ||
                        $t('%lk');
                    descriptions.push($t('%lx') + ' ' + group);
                }
                const member = this.relations.get(BalanceItemRelationType.Member);
                if (member) {
                    descriptions.push(member.name.toString());
                }
                const period = this.relations.get(BalanceItemRelationType.RegistrationPeriod);
                if (period) {
                    descriptions.push(period.name.toString());
                }
                return descriptions.join('\n');
            }
            case BalanceItemType.RegistrationBundleDiscount: {
                const descriptions: string[] = [];
                const member = this.relations.get(BalanceItemRelationType.Member);
                if (member) {
                    descriptions.push(member.name.toString());
                }
                const group = this.relations.get(BalanceItemRelationType.Group);
                if (group) {
                    descriptions.push($t('%m1') + ' ' + group.name);
                }
                const period = this.relations.get(BalanceItemRelationType.RegistrationPeriod);
                if (period) {
                    descriptions.push(period.name.toString());
                }
                return descriptions.join('\n');
            }
            case BalanceItemType.PlatformMembership: {
                const descriptions: string[] = [];
                const member = this.relations.get(BalanceItemRelationType.Member);
                if (member) {
                    descriptions.push(member.name.toString());
                }
                const period = this.relations.get(BalanceItemRelationType.RegistrationPeriod);
                if (period) {
                    descriptions.push(period.name.toString());
                }
                if (descriptions.length === 0) {
                    break;
                }
                return descriptions.join('\n');
            }
            case BalanceItemType.CancellationFee: {
                const list: string[] = [];
                // List all relations
                for (const [key, value] of this.relations.entries()) {
                    list.push(getBalanceItemRelationTypeName(key) + ': ' + value.name.toString());
                }
                return list.join('\n');
            }
            case BalanceItemType.STPackage: {
                const list: string[] = [];
                const base =
                    this.startDate && this.endDate
                        ? Formatter.dateIso(this.startDate) !== Formatter.dateIso(this.endDate)
                            ? $t('%1c2', {
                                  startDate: Formatter.date(this.startDate),
                                  endDate: Formatter.date(this.endDate),
                              })
                            : $t('%Zg1', { date: Formatter.date(this.startDate) })
                        : null;

                if (base) {
                    list.push(base);
                }

                return list.join('\n');
            }

            case BalanceItemType.ServiceFee:
            case BalanceItemType.TransferFee: {
                const list: string[] = [];

                const provider = this.relations.get(BalanceItemRelationType.PaymentProvider);
                if (provider) {
                    list.push(provider.name.toString());
                }

                return list.join('\n');
            }
        }
        return null;
    }

    /**
     * When displayed as a single item
     */
    get unitPriceSuffix() {
        switch (this.type) {
            case BalanceItemType.STPackage: {
                const packageType = this.relations.get(BalanceItemRelationType.STPricingType);
                if (packageType) {
                    const decoded = Object.values(STPricingType).includes(
                        packageType.id as STPricingType,
                    )
                        ? (packageType.id as STPricingType)
                        : null;
                    if (decoded) {
                        return getPricingTypeSuffix(decoded);
                    }
                }
            }
        }
        return null;
    }

    static getDetailsHTMLTable(items: BalanceItem[]): string {
        const grouped = GroupedBalanceItems.group(BalanceItem.filterBalanceItems(items));

        if (grouped.length === 0) {
            return '<p class="description">' + $t('%hX') + '</p>';
        }

        let str = '';
        str +=
            '<table width="100%" cellspacing="0" cellpadding="0" class="email-data-table"><tbody>';

        for (const item of grouped) {
            let prefix = '';
            let prefixClass = '';
            const title = item.itemTitle;
            let description = Formatter.escapeHtml(item.itemDescription ?? '');
            let price: string;

            if (item.dueAt) {
                prefix = `Te betalen tegen ${Formatter.date(item.dueAt)}`;

                if (item.isOverDue) {
                    prefixClass = 'error';
                }
            } else if (item.status === BalanceItemStatus.Canceled) {
                prefix = $t('%gg');
                prefixClass = 'error';
            } else if (
                item.priceOpen < 0 &&
                item.pricePaid > item.payablePriceWithVAT &&
                item.pricePaid > 0
            ) {
                prefix = $t('%gh');
            } else if (item.priceOpen < 0) {
                prefix = $t('%10a');
            }

            if (!item.isDue) {
                price = `(${Formatter.price(item.priceOpen)})`;
            } else {
                price = Formatter.price(item.priceOpen);
            }

            if (item.payablePriceWithVAT === item.amount * item.unitPrice) {
                if (description) {
                    description += '\n';
                }
                description += `${Formatter.escapeHtml(Formatter.float(item.amount))} x ${Formatter.escapeHtml(Formatter.price(item.unitPrice))}`;
            } else {
                if (description) {
                    description += '\n';
                }
                description += `<span class="email-style-discount-old-price">${Formatter.escapeHtml(Formatter.float(item.amount))} x ${Formatter.escapeHtml(Formatter.price(item.unitPrice))}</span><span class="email-style-discount-price">${Formatter.escapeHtml(Formatter.price(item.payablePriceWithVAT))}</span>`;
            }

            if (item.pricePaid !== 0 && item.pricePaid !== item.amount * item.unitPrice) {
                if (description) {
                    description += '\n';
                }
                description += `Betaald: ${Formatter.price(item.pricePaid)}`;
            }

            if (item.pricePending !== 0) {
                if (description) {
                    description += '\n';
                }
                description += `In verwerking: ${Formatter.price(item.pricePending)}`;
            }

            str += `<tr><td>${prefix ? `<p class="email-style-title-prefix-list${prefixClass ? ' ' + prefixClass : ''}">${Formatter.escapeHtml(prefix)}</p>` : ''}<h4 class="email-style-title-list">${Formatter.escapeHtml(title)}</h4>${description ? `<p class="email-style-description-small pre-wrap">${description}</p>` : ''}</td><td>${Formatter.escapeHtml(price)}</td></tr>`;
        }

        return str + '</tbody></table>';
    }
}

export class BalanceItemPayment extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    @field({ decoder: IntegerDecoder })
    @field({ ...upgradePriceFrom2To4DecimalPlaces })
    price: number;
}

export class BalanceItemPaymentWithPayment extends BalanceItemPayment {
    @field({ decoder: Payment })
    payment: Payment;
}

export class BalanceItemPaymentWithPrivatePayment extends BalanceItemPayment {
    @field({ decoder: PrivatePayment })
    payment: PrivatePayment;
}

export class BalanceItemWithPayments extends BalanceItem {
    @field({ decoder: new ArrayDecoder(BalanceItemPaymentWithPayment) })
    payments: BalanceItemPaymentWithPayment[] = [];

    updatePricePaid() {
        this.pricePaid = this.payments.reduce(
            (total, payment) => total + (payment.payment.isSucceeded ? payment.price : 0),
            0,
        );
    }

    /**
     * Return whether a payment has been initiated for this balance item
     */
    get hasPendingPayment() {
        return !!this.payments.find((p) => p.payment.isPending);
    }
}

export class BalanceItemWithPrivatePayments extends BalanceItemWithPayments {
    @field({ decoder: new ArrayDecoder(BalanceItemPaymentWithPrivatePayment) })
    payments: BalanceItemPaymentWithPrivatePayment[] = [];
}

/**
 * What one balance item is called on a balance, or what all items of the same article are called together
 * in a report. Fees of all periods are one article there, so their title has no date.
 *
 * Only whether there is more than one changes the title, not how many, so a caller that counts its
 * items elsewhere doesn't have to hand them all over (see BreakdownRow.describeArticle).
 */
export function getBalanceItemTitle(item: BalanceItem, isPlural: boolean): string {
    if (isPlural && item.type === BalanceItemType.ServiceFee) {
        return $t('%1UX');
    }
    if (isPlural && item.type === BalanceItemType.TransferFee) {
        return $t('%wZ');
    }
    return item.itemTitle;
}

export class GroupedBalanceItems {
    items: BalanceItem[];

    constructor() {
        this.items = [];
    }

    get id() {
        return this.items[0].groupCode;
    }

    add(item: BalanceItem) {
        this.items.push(item);
    }

    get balanceItem() {
        return this.items[0];
    }

    /**
     * Only shows amount open
     */
    get amount() {
        return this.items.reduce((acc, item) => acc + item.amount, 0);
    }

    get status() {
        return this.balanceItem.status;
    }

    /**
     * Only shows outstanding price
     */
    get priceOpen() {
        return this.items.reduce((acc, item) => acc + item.priceOpen, 0);
    }

    get payablePriceWithVAT() {
        return this.items.reduce((acc, item) => acc + item.payablePriceWithVAT, 0);
    }

    get payablePriceWithoutVAT() {
        return this.items.reduce((acc, item) => acc + item.payablePriceWithoutVAT, 0);
    }

    get unitPriceWithVAT() {
        if (this.amount === 0) {
            return 0;
        }
        return Math.round(this.payablePriceWithVAT / this.amount);
    }

    get pricePending() {
        return this.items.reduce((acc, item) => acc + item.pricePending, 0);
    }

    get pricePaid() {
        return this.items.reduce((acc, item) => acc + item.pricePaid, 0);
    }

    get itemTitle() {
        return this.items[0].itemTitle;
    }

    get unitPriceSuffix() {
        if (this.items.length === 1) {
            // Return normal prefix
            return this.items[0].unitPriceSuffix;
        }

        return this.items[0].unitPriceSuffix;
    }

    get itemDescription() {
        if (this.items.length === 1) {
            // Return normal prefix
            return this.items[0].itemDescription;
        }
        return this.items[0].groupDescription;
    }

    get unitPrice() {
        return this.items[0].unitPrice;
    }

    get unitPriceWithoutVAT() {
        if (this.amount === 0) {
            return 0;
        }
        return Math.round(this.payablePriceWithoutVAT / this.amount);
    }

    get dueAt() {
        return this.items[0].dueAt;
    }

    get isDue() {
        return this.items[0].isDue;
    }

    get isOverDue() {
        return this.items[0].isOverDue;
    }

    get type() {
        return this.items[0].type;
    }

    static group(items: BalanceItem[]): GroupedBalanceItems[] {
        const map = new Map<string, GroupedBalanceItems>();

        for (const item of items) {
            const code = item.groupCode;
            if (!map.has(code)) {
                map.set(code, new GroupedBalanceItems());
            }

            map.get(code)!.add(item);
        }

        return Array.from(map.values()).filter((v) => v.priceOpen !== 0);
    }
}
