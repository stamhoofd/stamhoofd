import type { Decoder } from '@stamhoofd/common-encoding';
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
import { Formatter } from '@stamhoofd/utility';
import { v4 as uuidv4 } from 'uuid';

import { SimpleError } from '@stamhoofd/common-errors';
import { BundleDiscountGroupPriceSettings } from './BundleDiscountGroupPriceSettings.js';
// Keep this a type import: Group.ts uses GroupSettings while it loads, so importing it at runtime fails when this file loads first.
// That is why the stock methods check for 'settings' instead of `instanceof Group` to tell a group from a register item.
import type { Group } from './Group.js';
import { GroupGenderType } from './GroupGenderType.js';
import { OldGroupPrices } from './OldGroupPrices.js';
import { ReduceablePrice } from './ReduceablePrice.js';
import type { OrganizationRegistrationPeriodSettings } from './RegistrationPeriod.js';
import { RegistrationPeriodBase } from './RegistrationPeriodBase.js';
import { StockReservation } from './StockReservation.js';
import { TranslatedString } from './TranslatedString.js';
import { Image } from './files/Image.js';
import { OrganizationRecordsConfiguration } from './members/OrganizationRecordsConfiguration.js';
import type { RegisterItem } from './members/checkout/RegisterItem.js';
import { RecordCategory } from './members/records/RecordCategory.js';

export class GroupPrice extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    @field({ decoder: StringDecoder, defaultValue: () => '' })
    @field(
        TranslatedString.field({
            version: 370,
            defaultValue: () => new TranslatedString($t('%132')),
        }),
    )
    name: TranslatedString;

    @field({ decoder: ReduceablePrice, defaultValue: () => ReduceablePrice.create({}) })
    price: ReduceablePrice;

    @field({ decoder: BooleanDecoder, version: 290 })
    hidden = false;

    /**
     * Total stock, excluding already sold items into account
     */
    @field({ decoder: IntegerDecoder, nullable: true, version: 290 })
    stock: number | null;

    /**
     * @deprecated removed
     */
    @field({ decoder: IntegerDecoder, optional: true, field: 'usedStock' })
    _usedStock: number;

    /**
     * @deprecated removed
     */
    @field({ decoder: IntegerDecoder, optional: true, field: 'reserved' })
    _reserved: number;

    /**
     * Bundle discounts that are enabled for this group price, and possible custom settings
     */
    @field({
        decoder: new MapDecoder(StringDecoder, BundleDiscountGroupPriceSettings),
        version: 374,
    })
    bundleDiscounts: Map<string, BundleDiscountGroupPriceSettings>;

    @field({ decoder: DateDecoder, nullable: true, version: 378 })
    startDate: Date | null;

    @field({ decoder: DateDecoder, nullable: true, version: 378 })
    endDate: Date | null;

    getUsedStock(group: Group) {
        const groupStockReservations = group.stockReservations;
        return StockReservation.getAmount('GroupPrice', this.id, groupStockReservations);
    }

    /**
     * Can be negative is we are editing items, positive if other items in the cart cause stock changes
     */
    getPendingStock(item: RegisterItem) {
        const stock = item.getCartPendingStockReservations(); // this is positive if it will be used
        return StockReservation.getAmount(
            'GroupPrice',
            this.id,
            StockReservation.filter('Group', item.group.id, stock),
        );
    }

    isSoldOut(item: RegisterItem | Group): boolean {
        if (this.stock === null) {
            return false;
        }
        if ('settings' in item) {
            return this.getUsedStock(item) >= this.stock;
        }
        return this.getUsedStock(item.group) + this.getPendingStock(item) >= this.stock;
    }

    getRemainingStock(item: RegisterItem | Group): number | null {
        if (this.stock === null) {
            return null;
        }
        if ('settings' in item) {
            return Math.max(0, this.stock - this.getUsedStock(item));
        }
        return Math.max(0, this.stock - this.getPendingStock(item) - this.getUsedStock(item.group));
    }

    isInPeriod(date: Date): boolean {
        if (this.startDate !== null && this.startDate > date) {
            return false;
        }

        if (this.endDate !== null && this.endDate < date) {
            return false;
        }

        return true;
    }

    hasBundleDiscounts(period: { settings: OrganizationRegistrationPeriodSettings }): boolean {
        for (const key of this.bundleDiscounts.keys()) {
            if (period.settings.bundleDiscounts.find((b) => b.id === key)) {
                return true;
            }
        }
        return false;
    }
}

export class GroupOption extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    @field({ decoder: StringDecoder })
    name = '';

    @field({ decoder: BooleanDecoder, version: 290 })
    hidden = false;

    /**
     * Price added (can be negative) is always in cents, to avoid floating point errors
     */
    @field({ decoder: ReduceablePrice })
    price = ReduceablePrice.create({});

    /**
     * Maximum per registration (if > 1, you can choose an amount for this option)
     * If null = infinite
     */
    @field({ decoder: BooleanDecoder })
    allowAmount = false;

    /**
     * Maximum per registration (in case allowAmount is true)
     * If null = infinite
     */
    @field({ decoder: IntegerDecoder, nullable: true })
    maximum: number | null = null;

    /**
     * Total stock, excluding already sold items into account
     */
    @field({ decoder: IntegerDecoder, nullable: true, version: 290 })
    stock: number | null = null;

    /**
     * @deprecated removed
     */
    @field({ decoder: IntegerDecoder, optional: true, field: 'usedStock' })
    _usedStock = 0;

    /**
     * @deprecated removed
     */
    @field({ decoder: IntegerDecoder, optional: true, field: 'reserved' })
    _reserved = 0;

    getUsedStock(group: Group) {
        const groupStockReservations = group.stockReservations;
        return StockReservation.getAmount('GroupOption', this.id, groupStockReservations);
    }

    /**
     * Can be negative is we are editing items, positive if other items in the cart cause stock changes
     */
    getPendingStock(item: RegisterItem) {
        const stock = item.getCartPendingStockReservations(); // this is positive if it will be used
        return StockReservation.getAmount(
            'GroupOption',
            this.id,
            StockReservation.filter('Group', item.group.id, stock),
        );
    }

    isSoldOut(item: RegisterItem | Group): boolean {
        if (this.stock === null) {
            return false;
        }
        if ('settings' in item) {
            return this.getUsedStock(item) >= this.stock;
        }
        return this.getUsedStock(item.group) + this.getPendingStock(item) >= this.stock;
    }

    getRemainingStock(item: RegisterItem | Group): number | null {
        if (this.stock === null) {
            return null;
        }
        if ('settings' in item) {
            return Math.max(0, this.stock - this.getUsedStock(item));
        }
        return Math.max(0, this.stock - this.getPendingStock(item) - this.getUsedStock(item.group));
    }

    getMaximumSelection(item: RegisterItem) {
        if (this.maximum === null) {
            return this.getRemainingStock(item);
        }

        const remaining = this.getRemainingStock(item);
        if (remaining === null) {
            return this.maximum;
        }

        return Math.min(this.maximum, remaining);
    }
}

export class GroupOptionMenu extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    @field({ decoder: StringDecoder })
    name = '';

    @field({ decoder: StringDecoder })
    description = '';

    @field({ decoder: BooleanDecoder })
    multipleChoice = false;

    @field({ decoder: new ArrayDecoder(GroupOption) })
    options: GroupOption[] = [GroupOption.create({})];

    get hidden() {
        return this.options.length > 0 && this.options.every((o) => o.hidden);
    }

    getFilteredOptions(options?: { admin?: boolean }) {
        return this.options.filter((p) => {
            if (p.hidden && !options?.admin) {
                return false;
            }
            return true;
        });
    }

    getDefaultOption(options?: { admin?: boolean }) {
        if (options?.admin || this.hidden) {
            return this.options[0];
        }

        return this.options.filter((o) => !o.hidden)[0];
    }

    /**
     * A single choice menu without options blocks registrations, because a registration needs a selected option for every single choice menu.
     */
    throwIfEmpty() {
        if (this.options.length === 0) {
            throw new SimpleError({
                code: 'empty_option_menu',
                message: 'Option menu has no options',
                human: this.name
                    ? $t('Het keuzemenu “{name}” heeft geen keuzes. Voeg minstens één keuze toe of verwijder het keuzemenu.', { name: this.name })
                    : $t('Een keuzemenu heeft geen keuzes. Voeg minstens één keuze toe of verwijder het keuzemenu.'),
            });
        }
    }
}

export enum WaitingListType {
    None = 'None',
    PreRegistrations = 'PreRegistrations',
    ExistingMembersFirst = 'ExistingMembersFirst',
    All = 'All',
}

export class CycleInformation extends AutoEncoder {
    @field({ decoder: DateDecoder, nullable: true })
    startDate: Date | null = null;

    @field({ decoder: DateDecoder, nullable: true })
    endDate: Date | null = null;

    @field({
        decoder: IntegerDecoder,
        nullable: true,
    })
    registeredMembers: number | null = 0;

    /**
     * Amount of members that is reserved (e.g in payment process, or a member on the waiting list that is invited)
     */
    @field({
        decoder: IntegerDecoder,
        nullable: true,
        version: 139,
    })
    reservedMembers: number | null = 0;

    /**
     * Amount of members on the waiting list
     */
    @field({
        decoder: IntegerDecoder,
        nullable: true,
        version: 139,
    })
    waitingListSize: number | null = 0;
}

export class GroupDefaultEventTime extends AutoEncoder {
    @field({ decoder: IntegerDecoder })
    dayOfWeek = 1; // 1 = monday, 7 = sunday

    @field({ decoder: IntegerDecoder })
    startTime = 0; // minutes since midnight

    @field({ decoder: IntegerDecoder })
    endTime = 0; // minutes since midnight
}

export class GroupSettings extends AutoEncoder {
    @field({ decoder: StringDecoder })
    @field(TranslatedString.field({ version: 370 }))
    name = new TranslatedString();

    @field({ decoder: StringDecoder })
    @field(TranslatedString.field({ version: 370 }))
    description = new TranslatedString();

    /**
     * @deprecated
     */
    @field({ decoder: StringDecoder, version: 350, nullable: true })
    eventId: string | null = null;

    /**
     * Cached value so we know what period this group is in, to calculate the age requirements,
     * and to display the time period in the UI
     */
    @field({ decoder: RegistrationPeriodBase, nullable: true, version: 329 })
    period: RegistrationPeriodBase | null = null;

    @field({
        decoder: new ArrayDecoder(GroupPrice),
        version: 285,
        upgrade: () => {
            return [];
        },
    }) // Upgrade uses empty array to prevent generating random ids every time
    prices: GroupPrice[] = [GroupPrice.create({})];

    @field({ decoder: new ArrayDecoder(GroupOptionMenu), version: 285 })
    optionMenus: GroupOptionMenu[] = [];

    @field({
        decoder: OrganizationRecordsConfiguration,
        version: 291,
        defaultValue: () => OrganizationRecordsConfiguration.create({}),
    })
    recordsConfiguration: OrganizationRecordsConfiguration;

    /**
     * Note: these are saved in the registration, not the member.
     * Do not confuse with the member's record categories in recordsConfiguration
     */
    @field({ decoder: new ArrayDecoder(RecordCategory as Decoder<RecordCategory>), version: 338 })
    recordCategories: RecordCategory[] = [];

    /**
     * Date when the online registrations open automatically (note: the group should be open for this to work)
     */
    @field({
        decoder: DateDecoder,
        nullable: false,
        version: 73,
        upgrade: function (this: GroupSettings) {
            return this.startDate;
        },
    })
    @field({
        decoder: DateDecoder,
        nullable: true,
        version: 192,
        downgrade: function (this: GroupSettings) {
            return this.registrationStartDate ?? this.startDate;
        },
    })
    registrationStartDate: Date | null = null;

    /**
     * Date when the online registrations close automatically
     */
    @field({
        decoder: DateDecoder,
        nullable: false,
        version: 73,
        upgrade: function (this: GroupSettings) {
            return this.endDate;
        },
    })
    @field({
        decoder: DateDecoder,
        nullable: true,
        version: 192,
        downgrade: function (this: GroupSettings) {
            return this.registrationEndDate ?? this.endDate;
        },
    })
    registrationEndDate: Date | null = null;

    /**
     * Experimental feature to suggest when to create new activities in the calendar.
     */
    @field({ decoder: GroupDefaultEventTime, nullable: true, version: 283 })
    defaultEventTime: GroupDefaultEventTime | null = null;

    @field({ decoder: new EnumDecoder(GroupGenderType) })
    genderType: GroupGenderType = GroupGenderType.Mixed;

    /**
     * Number of days on trial for new members
     */
    @field({ decoder: IntegerDecoder, version: 353 })
    trialDays = 0;

    @field({ decoder: IntegerDecoder, nullable: true, field: 'maxBirthYear' })
    @field({
        decoder: IntegerDecoder,
        nullable: true,
        version: 12,
        upgrade: (year) => {
            if (year === null) {
                return null;
            }
            return 2020 - year;
        },
    })
    minAge: number | null = null;

    @field({ decoder: IntegerDecoder, nullable: true, field: 'minBirthYear' })
    @field({
        decoder: IntegerDecoder,
        nullable: true,
        version: 12,
        upgrade: (year) => {
            if (year === null) {
                return null;
            }
            return 2020 - year;
        },
    })
    maxAge: number | null = null;

    @field({ decoder: new EnumDecoder(WaitingListType), version: 16 })
    waitingListType: WaitingListType = WaitingListType.None;

    /**
     * Only used for waitingListType = PreRegistrations
     */
    @field({ decoder: DateDecoder, nullable: true, version: 16 })
    preRegistrationsDate: Date | null = null;

    @field({
        decoder: IntegerDecoder,
        nullable: true,
        version: 16,
    })
    @field({
        decoder: IntegerDecoder,
        nullable: true,
        version: 74,
        upgrade: function (this: GroupSettings, old: number | null): number | null {
            // Clear value if waiting list type is none
            if ((this.waitingListType as any as WaitingListType) !== WaitingListType.None) {
                return old;
            }
            return null;
        },
    })
    maxMembers: number | null = null;

    /**
     * @deprecated
     * Use waitinglist instead to determine if a waiting list is enabled
     */
    @field({
        decoder: BooleanDecoder,
        version: 79,
    })
    waitingListIfFull = true;

    /**
     * @deprecated
     * If maxMembers is not null, this will get filled in by the backend
     */
    @field({
        decoder: IntegerDecoder,
        nullable: true,
        version: 77,
    })
    registeredMembers: number | null = 0;

    /**
     * @deprecated
     * Amount of members that is reserved (e.g in payment process, or a member on the waiting list that is invited)
     */
    @field({
        decoder: IntegerDecoder,
        nullable: true,
        version: 139,
    })
    reservedMembers: number | null = 0;

    /**
     * @deprecated
     * Amount of members on the waiting list
     */
    @field({
        decoder: IntegerDecoder,
        nullable: true,
        version: 139,
        optional: true,
    })
    waitingListSize: number | null = null;

    get pricesTextList() {
        if (this.prices.length === 0) {
            return $t('%1VV');
        }

        return Array.from(
            new Set(
                this.prices.flatMap((p) => {
                    const standardPrice = p.price.price;
                    const reducedPrice = p.price.reducedPrice;
                    if (reducedPrice) return [standardPrice, reducedPrice];
                    return [standardPrice];
                }),
            ),
        )
            .sort((a, b) => a - b)
            .map((price) => Formatter.price(price))
            .join(' / ');
    }

    /**
     * Return the pre registration date only if is is active right now
     */
    get activePreRegistrationDate() {
        if (!this.registrationStartDate) {
            // Registration start date is a requirement for pre registrations
            return null;
        }
        if (
            this.registrationStartDate < new Date() ||
            this.waitingListType !== WaitingListType.PreRegistrations
        ) {
            // Start date is in the past: registrations are open
            return null;
        }
        if (this.preRegistrationsDate && this.registrationStartDate < this.preRegistrationsDate) {
            // Invalid configuration
            return null;
        }
        return this.preRegistrationsDate;
    }

    /**
     * Closed now, but will open in the future
     */
    get notYetOpen() {
        if (!this.registrationStartDate) {
            return false;
        }

        const now = new Date();
        const preRegistrationDate = this.activePreRegistrationDate;

        if (
            this.registrationStartDate > now &&
            (!preRegistrationDate || preRegistrationDate > now)
        ) {
            // Start date or pre registration date are in the future

            return true;
        }

        return false;
    }

    getUsedStock(group: Group) {
        const groupStockReservations = group.stockReservations;
        return StockReservation.getAmount('GroupPrice', null, groupStockReservations);
    }

    /**
     * Can be negative is we are editing items, positive if other items in the cart cause stock changes
     */
    getPendingStock(item: RegisterItem) {
        const stock = item.getCartPendingStockReservations(); // this is positive if it will be used
        return StockReservation.getAmount('Group', item.group.id, stock);
    }

    isSoldOut(item: RegisterItem | Group): boolean {
        if (this.maxMembers === null) {
            return false;
        }
        if ('settings' in item) {
            return this.getUsedStock(item) >= this.maxMembers;
        }
        return this.getUsedStock(item.group) + this.getPendingStock(item) >= this.maxMembers;
    }

    getRemainingStock(item: RegisterItem | Group): number | null {
        if (this.maxMembers === null) {
            return null;
        }
        if ('settings' in item) {
            return Math.max(0, this.maxMembers - this.getUsedStock(item));
        }
        return Math.max(
            0,
            this.maxMembers - this.getPendingStock(item) - this.getUsedStock(item.group),
        );
    }

    /**
     * Total amount that can still be registered taking the stock of the individual prices into
     * account. Returns null if no price imposes a limit (at least one selectable price has unlimited
     * stock). Hidden prices are ignored since they cannot be selected for new registrations.
     */
    getTotalRemainingPricesStock(item: RegisterItem | Group): number | null {
        let total: number | null = null;
        for (const price of this.prices) {
            if (price.hidden) {
                continue;
            }
            const remaining = price.getRemainingStock(item);
            if (remaining === null) {
                // This price has unlimited stock, so prices don't impose a limit
                return null;
            }
            total = total === null ? remaining : total + remaining;
        }
        return total;
    }

    /**
     * Total amount per menu that can still be registered taking the stock of the individual options into
     * account. Only includes menu if it imposes a limit. Hidden options are ignored since they cannot be selected for new registrations.
     */
    getTotalRemainingMenuOptionsStock(item: RegisterItem | Group): number[] {
        const results: number[] = [];

        for (const menu of this.optionMenus) {
            // no selection is required if multiple choice is true
            if (menu.multipleChoice) {
                continue;
            }

            let total: number = 0;
            let skip = false;
            let hasOne = false;

            for (const option of menu.options) {
                if (option.hidden) {
                    continue;
                }

                hasOne = true;

                const remaining = option.getRemainingStock(item);
                if (remaining === null) {
                    skip = true;
                    // This option has unlimited stock, so menu does not impose a limit
                    break;
                }

                total = total + remaining;
            }

            if (!skip && hasOne) {
                results.push(total);
            }
        }

        return results;
    }

    /**
     * Remaining stock taking both the group its own stock (maxMembers), the stock of the
     * individual prices and the stock of the options into account. Returns the minimum of both, or null if neither imposes a limit.
     */
    getRemainingStockIncludingPricesAndOptions(item: RegisterItem | Group): number | null {
        const groupStock = this.getRemainingStock(item);
        const pricesStock = this.getTotalRemainingPricesStock(item);
        const optionsStock = this.getTotalRemainingMenuOptionsStock(item);

        const limits = [groupStock, pricesStock, ...optionsStock].filter((limit) => limit !== null);
        if (limits.length === 0) {
            // if no limits
            return null;
        }

        // return lowest limit
        return Math.min(...limits);
    }

    get isFull() {
        return (
            this.maxMembers !== null &&
            this.registeredMembers !== null &&
            this.registeredMembers + (this.reservedMembers ?? 0) >= this.maxMembers
        );
    }

    get availableMembers() {
        if (this.maxMembers === null) {
            return null;
        }
        if (this.registeredMembers === null) {
            return null;
        }
        return this.maxMembers - this.registeredMembers - (this.reservedMembers ?? 0);
    }

    hasBundleDiscounts(period: { settings: OrganizationRegistrationPeriodSettings }): boolean {
        return this.prices.some((price) => price.hasBundleDiscounts(period));
    }

    /**
     * Of er voorrang moet gegeven worden aan broers en/of zussen als er wachtlijsten of voorinschrijvingen zijn
     */
    @field({ decoder: BooleanDecoder, version: 16 })
    priorityForFamily = true;

    @field({ decoder: Image, nullable: true, version: 65 })
    coverPhoto: Image | null = null;

    @field({ decoder: Image, nullable: true, version: 66 })
    squarePhoto: Image | null = null;

    /**
     * @deprecated
     */
    @field({ decoder: new ArrayDecoder(OldGroupPrices), field: 'prices' })
    @field({
        decoder: new ArrayDecoder(OldGroupPrices),
        field: 'oldPrices',
        optional: true,
        version: 284,
    })
    oldPrices: OldGroupPrices[] = [];

    /**
     * @deprecated
     */
    @field({ decoder: new ArrayDecoder(Image), version: 58, optional: true })
    images: Image[] = [];

    /**
     * @deprecated
     */
    @field({ decoder: StringDecoder, version: 76, optional: true })
    location = '';

    /**
     * Require that the member is already registered for one of these groups before allowing to register for this group.
     * If it is empty, then it is not enforced
     */
    @field({ decoder: new ArrayDecoder(StringDecoder), version: 83 })
    requireGroupIds: string[] = [];

    /**
     * Prevent members from these groups from registering for this group.
     */
    @field({ decoder: new ArrayDecoder(StringDecoder), version: 386 })
    preventGroupIds: string[] = [];

    /**
     * Require that the member is already registered for one of these groups before allowing to register for this group.
     * If it is empty, then it is not enforced
     */
    @field({ decoder: new ArrayDecoder(StringDecoder), version: 297 })
    requireDefaultAgeGroupIds: string[] = [];

    /**
     * The member should have a platform membership for the provided date before being able to register
     * OR on the date of the registration
     */
    @field({ decoder: DateDecoder, nullable: true, version: 297 })
    requirePlatformMembershipOn: Date | null = null;

    /**
     * The member should have a platform membership on the date of the registration before being able to register
     */
    @field({ decoder: BooleanDecoder, version: 358 })
    requirePlatformMembershipOnRegistrationDate: boolean = false;

    /**
     * The member should have a valid registration (type = GroupType.Membership) for one of these organization ids
     *
     * If empty and requireOrganizationTags empty: new members without registrations can also register
     */
    @field({ decoder: new ArrayDecoder(StringDecoder), version: 297 })
    requireOrganizationIds: string[] = [];

    /**
     * The member should have a valid registration (type = GroupType.Membership) for one of these organization tags
     *
     * If empty AND requireOrganizationIds empty: new members without registrations can also register
     */
    @field({ decoder: new ArrayDecoder(StringDecoder), version: 297 })
    requireOrganizationTags: string[] = [];

    /**
     * Allow other admins to see registrations of this group - but only for the members they have access to.
     * Note: when allowRegistrationsByOrganization is enabled, this is implied
     */
    @field({ decoder: BooleanDecoder, version: 387 })
    allowViewRegistrations = false;

    /**
     * Allow other organizations to register members in this group
     * This would create a payment between the organizations instead, so that often requires invoicing
     */
    @field({ decoder: BooleanDecoder, version: 303 })
    allowRegistrationsByOrganization = false;

    get implicitlyAllowViewRegistrations() {
        return this.allowRegistrationsByOrganization || this.allowViewRegistrations;
    }

    /**
     * @deprecated
     * Require that the member is already registered for one of these groups before allowing to register for this group.
     * If it is empty, then it is not enforced
     */
    @field({ decoder: new ArrayDecoder(StringDecoder), version: 100, optional: true })
    requirePreviousGroupIds: string[] = [];

    /**
     * @deprecated
     */
    @field({ decoder: new ArrayDecoder(StringDecoder), version: 102, optional: true })
    preventPreviousGroupIds: string[] = [];

    /**
     * @deprecated
     * Information about previous cycles
     */
    @field({
        decoder: new MapDecoder(IntegerDecoder, CycleInformation),
        version: 193,
        optional: true,
    })
    cycleSettings: Map<number, CycleInformation> = new Map();

    @field({ decoder: BooleanDecoder, version: 383 })
    hasCustomDates = false;

    @field({ decoder: DateDecoder })
    @field({
        decoder: DateDecoder,
        version: 33,
        upgrade: (d: Date) => {
            const d2 = new Date(d);
            d2.setUTCHours(-2, 0, 0, 0); // brussels time
            return d2;
        },
        optional: true,
    })
    startDate: Date = new Date();

    @field({ decoder: DateDecoder })
    @field({
        decoder: DateDecoder,
        version: 33,
        upgrade: (d: Date) => {
            const d2 = new Date(d);
            d2.setUTCHours(23 - 2, 59, 0, 0); // brussels time
            return d2;
        },
        optional: true,
    })
    endDate: Date = new Date();

    /**
     * @deprecated
     * Dispay start and end date times
     */
    @field({ decoder: BooleanDecoder, version: 78, optional: true })
    displayStartEndTime = false;

    /**
     * @deprecated
     */
    getGroupPrices(date: Date) {
        let foundPrice: OldGroupPrices | undefined = undefined;

        // Determine price
        for (const price of this.oldPrices) {
            if (!price.startDate || price.startDate <= date) {
                foundPrice = price;
            }
        }
        return foundPrice;
    }

    get maxYear() {
        if (this.minAge === null) {
            return null;
        }
        return this.startDate.getFullYear() - this.minAge;
    }

    get minYear() {
        if (this.maxAge === null) {
            return null;
        }
        return this.startDate.getFullYear() - this.maxAge;
    }

    get forAdults() {
        return (this.minAge && this.minAge >= 18) || (this.maxAge && this.maxAge > 18);
    }

    getAgeGenderDescription({
        includeAge = false,
        includeGender = false,
    }: { includeAge?: boolean; includeGender?: boolean } = {}) {
        let who = '';

        if (includeAge && this.minYear && this.maxYear) {
            if (includeGender && this.genderType === GroupGenderType.OnlyMale) {
                if (this.forAdults) {
                    who += $t('%133');
                } else {
                    who += $t('%134');
                }
            } else if (includeGender && this.genderType === GroupGenderType.OnlyFemale) {
                if (this.forAdults) {
                    who += $t('%135');
                } else {
                    who += $t('%136');
                }
            } else {
                who += $t('%137');
            }

            if (this.minYear === this.maxYear) {
                who += ' ' + this.minYear;
            } else {
                who += ' ' + this.minYear + ' - ' + this.maxYear;
            }
        } else if (includeAge && this.maxYear) {
            if (includeGender && this.genderType === GroupGenderType.OnlyMale) {
                if (this.forAdults) {
                    who += $t('%138');
                } else {
                    who += $t('%139');
                }
            } else if (includeGender && this.genderType === GroupGenderType.OnlyFemale) {
                if (this.forAdults) {
                    who += $t('%13A');
                } else {
                    who += $t('%13B');
                }
            } else {
                who += $t('%13C');
            }
            who += ' ' + this.maxYear;
        } else if (includeAge && this.minYear) {
            if (includeGender && this.genderType === GroupGenderType.OnlyMale) {
                if (this.forAdults) {
                    who += $t('%13D');
                } else {
                    who += $t('%13E');
                }
            } else if (includeGender && this.genderType === GroupGenderType.OnlyFemale) {
                if (this.forAdults) {
                    who += $t('%13F');
                } else {
                    who += $t('%13G');
                }
            } else {
                who += $t('%13H');
            }
            who += ' ' + this.minYear;
        } else if (includeGender) {
            if (this.genderType === GroupGenderType.OnlyMale) {
                if (this.forAdults) {
                    who += $t('%13I');
                } else {
                    who += $t('%13J');
                }
            } else if (this.genderType === GroupGenderType.OnlyFemale) {
                if (this.forAdults) {
                    who += $t('%13K');
                } else {
                    who += $t('%13L');
                }
            }
        }

        if (!who) {
            return null;
        }
        return who;
    }

    get whoShort() {
        const who: string[] = [];
        const includeGender = true;

        if (includeGender && this.genderType === GroupGenderType.OnlyMale) {
            if (this.forAdults) {
                who.push($t('%1Vv'));
            } else {
                who.push($t('%1bE'));
            }
        } else if (includeGender && this.genderType === GroupGenderType.OnlyFemale) {
            if (this.forAdults) {
                who.push($t('%1Wr'));
            } else {
                who.push($t('%1XH'));
            }
        }

        if (this.minAge && this.maxAge) {
            if (this.minAge === this.maxAge) {
                who.push($t('%1Wl', { x: this.minAge.toString() }));
            } else {
                who.push($t('%1WI', { x: this.minAge.toString(), y: this.maxAge.toString() }));
            }
        } else if (this.minAge) {
            who.push($t('%1Ue', { x: this.minAge.toString() }));
        } else if (this.maxAge) {
            who.push($t('%1c6', { x: this.maxAge.toString() }));
        }

        if (!who.length) {
            return null;
        }
        return who.join(' • ');
    }

    getMemberCount() {
        return this.registeredMembers;
    }

    getShortCode(maxLength: number) {
        return Formatter.firstLetters(this.name, maxLength);
    }

    getNameWithPeriod(): string {
        if (!this.period) {
            return this.name.toString();
        }
        return this.name.toString() + ' (' + this.period.nameShort + ')';
    }

    getFilteredPrices(options?: { admin?: boolean; date?: Date }) {
        if (options?.admin) {
            return [...this.prices];
        }

        return this.prices.filter((p) => {
            if (p.hidden) {
                return false;
            }

            if (options?.date && !p.isInPeriod(options.date)) {
                return false;
            }

            return true;
        });
    }

    getFilteredOptionMenus(options?: { admin?: boolean }) {
        return this.optionMenus.filter((p) => {
            return p.getFilteredOptions(options).length > 0;
        });
    }

    get isFree() {
        return (
            !this.prices.find((p) => p.price.price > 0) &&
            !this.optionMenus.find((o) => o.options.find((p) => p.price.price > 0))
        );
    }

    validateName() {
        const name = Formatter.normalizeWhitespace(this.name.toString()).trim();
        if (name.length === 0) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'settings.name',
                message: 'Group name cannot be empty',
                human: $t('%1aj'),
            });
        }

        if (Formatter.slug(name).length === 0) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'settings.name',
                message: 'Group name must include at least one letter or number',
                human: $t('%1bv'),
            });
        }

        this.name = TranslatedString.create(name);
    }

    throwIfInvalidOptionMenus() {
        for (const menu of this.optionMenus) {
            menu.throwIfEmpty();
        }
    }

    throwIfInvalidPrices() {
        const isForever = coversForever(this.prices);
        if (!isForever) {
            throw new SimpleError({
                code: 'prices_period_gap',
                message: 'Not every date has a price.',
                human: $t('%1Cn'),
            });
        }
    }
}

type Period = {
    startDate: Date | null;
    endDate: Date | null;
};

function coversForever(periods: Period[]): boolean {
    const allowedGap = 1; // Allow 1ms gaps (23:59:59.999 to 00:00:00.000)
    const normalized = periods
        .map(({ startDate, endDate }) => ({
            startDate: startDate ? startDate.getTime() : -Infinity,
            endDate: endDate ? endDate.getTime() : Infinity,
        }))
        .filter((p) => p.startDate < p.endDate) // Skip empty periods
        .sort((a, b) => a.startDate - b.startDate);

    if (normalized.length === 0) return false;

    const currentStart = normalized[0].startDate;
    let currentEnd = normalized[0].endDate;

    for (let i = 1; i < normalized.length; i++) {
        const { startDate, endDate } = normalized[i];
        if (startDate > currentEnd + allowedGap) {
            // Gap found
            return false;
        }
        currentEnd = Math.max(currentEnd, endDate);
    }

    return currentStart === -Infinity && currentEnd === Infinity;
}

export const GroupSettingsPatch = GroupSettings.patchType();
