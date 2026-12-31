import {
    ArrayDecoder,
    AutoEncoder,
    BooleanDecoder,
    DateDecoder,
    field,
    IntegerDecoder,
    patchObject,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import { isSimpleError, isSimpleErrors, SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import { Formatter } from '@stamhoofd/utility';
import { v4 as uuidv4 } from 'uuid';
import { BalanceItem } from '../../BalanceItem.js';
import { compileToInMemoryFilter, reportFilterError } from '../../filters/InMemoryFilter.js';
import { registerItemInMemoryFilterCompilers } from '../../filters/inMemoryFilterDefinitions.js';
import type { StamhoofdFilter } from '@stamhoofd/common-filters/StamhoofdFilter';
import type { Group } from '../../Group.js';
import type { GroupCategory } from '../../GroupCategory.js';
import { GroupOption, GroupOptionMenu, GroupPrice, WaitingListType } from '../../GroupSettings.js';
import { GroupType } from '../../GroupType.js';
import type { Organization } from '../../Organization.js';
import { PlatformMembershipTypeBehaviour } from '../../PlatformMembershipTypeBehaviour.js';
import type { PriceBreakdown } from '../../PriceBreakdown.js';
import type { RegistrationPeriod } from '../../RegistrationPeriod.js';
import type { RegistrationPeriodBase } from '../../RegistrationPeriodBase.js';
import { StockReservation } from '../../StockReservation.js';
import { TranslatedString } from '../../TranslatedString.js';
import type { ObjectWithRecords, PatchAnswers } from '../ObjectWithRecords.js';
import type { PlatformMember } from '../PlatformMember.js';
import type { RecordAnswer } from '../records/RecordAnswer.js';
import { RecordAnswerMapDecoder } from '../records/RecordAnswer.js';
import { RecordCategory } from '../records/RecordCategory.js';
import type { RecordSettings } from '../records/RecordSettings.js';
import type { Registration } from '../Registration.js';
import type { RegisterCart } from './RegisterCart.js';
import type { RegisterContext } from './RegisterCheckout.js';
import { RegistrationWithPlatformMember } from './RegistrationWithPlatformMember.js';

export class RegisterItemOption extends AutoEncoder {
    @field({ decoder: GroupOption })
    option: GroupOption;

    @field({ decoder: GroupOptionMenu })
    optionMenu: GroupOptionMenu;

    @field({ decoder: IntegerDecoder })
    amount = 1;
}

export class IDRegisterItem extends AutoEncoder {
    @field({ decoder: StringDecoder })
    id: string;

    @field({ decoder: StringDecoder })
    memberId: string;

    @field({ decoder: StringDecoder })
    groupId: string;

    @field({ decoder: StringDecoder })
    organizationId: string;

    @field({ decoder: GroupPrice })
    groupPrice: GroupPrice;

    @field({ decoder: new ArrayDecoder(RegisterItemOption) })
    options: RegisterItemOption[] = [];

    @field({ decoder: RecordAnswerMapDecoder, version: 338 })
    recordAnswers: Map<string, RecordAnswer> = new Map();

    @field({ decoder: new ArrayDecoder(StringDecoder) })
    replaceRegistrationIds: string[] = [];

    @field({ decoder: BooleanDecoder, version: 354 })
    trial = false;

    @field({ decoder: DateDecoder, nullable: true, version: 354 })
    customStartDate: Date | null = null;

    @field({ decoder: DateDecoder, nullable: true, version: 391 })
    customEndDate: Date | null = null;

    hydrate(context: RegisterContext) {
        return RegisterItem.fromId(this, context);
    }
}

export type RegisterItemSingleChoice =
    | { type: 'price'; prices: GroupPrice[] }
    | { type: 'option'; menu: GroupOptionMenu; options: GroupOption[] };

export class RegisterItem implements ObjectWithRecords {
    id: string;

    member: PlatformMember;
    group: Group;
    organization: Organization;
    trial = false;

    groupPrice: GroupPrice;
    options: RegisterItemOption[] = [];
    recordAnswers: Map<string, RecordAnswer> = new Map();
    customStartDate: Date | null = null;
    customEndDate: Date | null = null;

    /**
     * Price for the new registration
     */
    calculatedPrice = 0;

    /**
     * Price for the new registration that is due later
     */
    calculatedPriceDueLater = 0;

    /**
     * Refund for the replaced registrations
     */
    calculatedRefund = 0;

    /**
     * These registrations will be replaced as part of this new registration (moving or updating a registration is possible this way)
     */
    replaceRegistrations: RegistrationWithPlatformMember[] = [];

    /**
     * Show an error in the cart for recovery
     */
    cartError: SimpleError | SimpleErrors | null = null;

    /**
     * @deprecated
     */
    get waitingList() {
        return false;
    }

    static defaultFor(member: PlatformMember, group: Group, organization: Organization) {
        if (group.organizationId !== organization.id) {
            throw new Error('Group and organization do not match in RegisterItem.defaultFor');
        }

        const item = new RegisterItem({
            member,
            group,
            organization,
        });

        return item;
    }

    constructor(data: {
        id?: string;
        member: PlatformMember;
        group: Group;
        organization: Organization;
        groupPrice?: GroupPrice;
        options?: RegisterItemOption[];
        recordAnswers?: Map<string, RecordAnswer>;
        replaceRegistrations?: RegistrationWithPlatformMember[];
        cartError?: SimpleError | SimpleErrors | null;
        calculatedPrice?: number;
        calculatedRefund?: number;
        calculatedPriceDueLater?: number;
        trial?: boolean;
        customStartDate?: Date | null;
        customEndDate?: Date | null;
    }) {
        this.id = data.id ?? uuidv4();
        this.member = data.member;
        this.group = data.group;
        if (data.customStartDate !== undefined) {
            this.customStartDate = data.customStartDate;
        }
        if (data.customEndDate !== undefined) {
            this.customEndDate = data.customEndDate;
        }

        if (!data.groupPrice) {
            this.groupPrice =
                this.getDefaultPrice() ??
                GroupPrice.create({ name: TranslatedString.create($t('%15L')), id: '' });
        } else {
            this.groupPrice = data.groupPrice;
        }

        this.organization = data.organization;
        this.options = data.options ?? [];
        this.recordAnswers = data.recordAnswers ?? new Map();
        this.replaceRegistrations = data.replaceRegistrations ?? [];
        this.cartError = data.cartError ?? null;
        this.calculatedPrice = data.calculatedPrice ?? 0;
        this.calculatedRefund = data.calculatedRefund ?? 0;
        this.calculatedPriceDueLater = data.calculatedPriceDueLater ?? 0;
        this.trial = data.trial ?? false;

        // Select all defaults
        for (const optionMenu of this.group.settings.optionMenus) {
            if (!optionMenu.multipleChoice) {
                if (this.options.find((o) => o.optionMenu.id === optionMenu.id)) {
                    continue;
                }

                let added = false;
                const options = this.getFilteredOptions(optionMenu);

                for (const option of options) {
                    const stock = option.getRemainingStock(this);
                    if (stock === 0) {
                        continue;
                    }

                    this.options.push(
                        RegisterItemOption.create({
                            option,
                            optionMenu: optionMenu,
                            amount: 1,
                        }),
                    );
                    added = true;
                    break;
                }

                if (!added) {
                    if (options.length > 0) {
                        // Add the first (this one is sold out, but still required for correct error handling)
                        this.options.push(
                            RegisterItemOption.create({
                                option: options[0],
                                optionMenu: optionMenu,
                                amount: 1,
                            }),
                        );
                    } else if (optionMenu.hidden) {
                        // Add the default option if the option menu is hidden
                        this.options.push(
                            RegisterItemOption.create({
                                option: optionMenu.getDefaultOption(),
                                optionMenu,
                                amount: 1,
                            }),
                        );
                    }
                }
            }
        }

        if (data.trial === undefined) {
            this.trial = this.canHaveTrial;
        }
    }

    static fromRegistration(
        registration: Registration,
        member: PlatformMember,
        organization: Organization,
    ) {
        return new RegisterItem({
            id: registration.id,
            member,
            group: registration.group,
            organization,
            groupPrice: registration.groupPrice,
            recordAnswers: registration.recordAnswers,
            options: registration.options,
            trial: registration.trialUntil !== null,
            customStartDate: registration.startDate,
            customEndDate: registration.endDate,
        });
    }

    clone() {
        return new RegisterItem({
            id: this.id,
            member: this.member,
            group: this.group,
            organization: this.organization,
            groupPrice: this.groupPrice.clone(),
            options: this.options.map((o) => o.clone()),
            recordAnswers: new Map(
                [...this.recordAnswers.entries()].map(([k, v]) => [k, v.clone()]),
            ),
            replaceRegistrations: this.replaceRegistrations.map((r) => r.clone()),
            cartError: this.cartError,
            calculatedPrice: this.calculatedPrice,
            calculatedRefund: this.calculatedRefund,
            calculatedPriceDueLater: this.calculatedPriceDueLater,
            trial: this.trial,
            customStartDate: this.customStartDate,
            customEndDate: this.customEndDate,
        });
    }

    copyFrom(item: RegisterItem) {
        this.groupPrice = item.groupPrice.clone();
        this.options = item.options.map((o) => o.clone());
        this.recordAnswers = new Map(
            [...item.recordAnswers.entries()].map(([k, v]) => [k, v.clone()]),
        );
        this.calculatedPrice = item.calculatedPrice;
        this.calculatedRefund = item.calculatedRefund;
        this.calculatedPriceDueLater = item.calculatedPriceDueLater;
        this.trial = item.trial;
        this.customStartDate = item.customStartDate;
        this.customEndDate = item.customEndDate;
    }

    static fromId(idRegisterItem: IDRegisterItem, context: RegisterContext) {
        const member = context.members.find((m) => m.member.id === idRegisterItem.memberId);
        if (!member) {
            throw new Error('Member not found: ' + idRegisterItem.memberId);
        }

        const organization = context.organizations.find(
            (o) => o.id === idRegisterItem.organizationId,
        );
        if (!organization) {
            throw new Error('Organization not found: ' + idRegisterItem.organizationId);
        }

        const group = context.groups.find((g) => g.id === idRegisterItem.groupId);
        if (!group) {
            throw new Error('Group not found: ' + idRegisterItem.groupId);
        }

        const replaceRegistrations: RegistrationWithPlatformMember[] = [];

        for (const registrationId of idRegisterItem.replaceRegistrationIds) {
            const registration = member.patchedMember.registrations.find(
                (r) => r.id === registrationId,
            );
            if (!registration) {
                throw new Error('Registration not found: ' + registrationId);
            }
            replaceRegistrations.push(
                new RegistrationWithPlatformMember({
                    registration: registration,
                    member: member,
                }),
            );
        }

        return new RegisterItem({
            id: idRegisterItem.id,
            member,
            group,
            organization,
            groupPrice: idRegisterItem.groupPrice,
            options: idRegisterItem.options,
            recordAnswers: idRegisterItem.recordAnswers,
            replaceRegistrations,
            trial: idRegisterItem.trial,
            customStartDate: idRegisterItem.customStartDate,
            customEndDate: idRegisterItem.customEndDate,
        });
    }

    convert(): IDRegisterItem {
        return IDRegisterItem.create({
            id: this.id,
            memberId: this.member.member.id,
            groupId: this.group.id,
            organizationId: this.organization.id,
            groupPrice: this.groupPrice,
            options: this.options,
            replaceRegistrationIds: this.replaceRegistrations.map((r) => r.registration.id),
            recordAnswers: this.recordAnswers,
            trial: this.trial,
            customStartDate: this.customStartDate,
            customEndDate: this.customEndDate,
        });
    }

    get isInCart() {
        return this.member.family.checkout.cart.contains(this);
    }

    get showItemView() {
        return (
            this.checkout.isAdminFromSameOrganization ||
            !!this.replaceRegistrations.length ||
            this.group.settings.prices.length !== 1 ||
            this.group.settings.optionMenus.length > 0 ||
            this.group.type === GroupType.WaitingList ||
            this.group.settings.description.length > 2 ||
            this.group.settings.prices[0].price.price > 0 ||
            (!this.isInCart && !this.isValid)
        );
    }

    calculatePrice() {
        this.calculatedPrice = this.groupPrice.price.forMember(this.member);
        this.calculatedRefund = 0;

        for (const option of this.options) {
            this.calculatedPrice += option.option.price.forMember(this.member) * option.amount;
        }

        for (const { registration } of this.replaceRegistrations) {
            this.calculatedRefund += registration.calculatedPrice;
        }

        // Small edge case for admins:
        // The registrations we are going to replace, can be in trial, and it is possible they have a balance already (shows as - X.XX in the cart total)
        // but if we add an item in trial, with a very short trail period, it will get added to the balance immediately (if we add it to calculatedPriceDueLater, it won't count the two together)
        // in order to calculate the difference between the added and removed balance, we are using getDueOffset
        if (
            this.calculatedTrialUntil &&
            (this.replaceRegistrations.length === 0 ||
                this.calculatedTrialUntil >= BalanceItem.getDueOffset())
        ) {
            this.calculatedPriceDueLater = this.calculatedPrice;
            this.calculatedPrice = 0;
        } else {
            this.calculatedPriceDueLater = 0;
        }
    }

    get totalPrice() {
        return this.calculatedPrice - this.calculatedRefund;
    }

    get priceBreakown(): PriceBreakdown {
        return this.getPriceBreakown(null);
    }

    getPriceBreakown(cart: RegisterCart | null): PriceBreakdown {
        let all: PriceBreakdown = [];

        for (const { registration } of this.replaceRegistrations) {
            all.push({
                name: this.checkout.isAdminFromSameOrganization
                    ? $t('%vZ', { group: registration.group.settings.name })
                    : $t('%Zg0', { group: registration.group.settings.name }),
                price: -registration.calculatedPrice,
            });
        }

        // Discounts
        let discountsTotal = 0;
        let discountsLater = 0;
        if (cart) {
            for (const discount of cart.bundleDiscounts) {
                const value = discount.getTotalFor(this);
                if (value !== 0) {
                    all.push({
                        name: discount.name,
                        price: -value,
                    });
                    if (this.calculatedTrialUntil) {
                        discountsLater += value;
                    } else {
                        discountsTotal += value;
                    }
                }

                for (const registration of this.replaceRegistrations) {
                    const value = discount.getTotalFor(registration);
                    if (value !== 0) {
                        all.push({
                            name: discount.name,
                            price: -value,
                        });
                        discountsTotal += value;
                    }
                }
            }
        }

        if (this.calculatedPriceDueLater !== 0) {
            const trialUntil = this.calculatedTrialUntil;
            all.push({
                name: $t('%10Z'),
                price: this.calculatedPriceDueLater - discountsLater,
                description: trialUntil
                    ? $t('%va', { date: Formatter.date(trialUntil) })
                    : undefined,
            });
        }

        all = all.filter((a) => a.price !== 0);

        if (all.length > 0) {
            all.unshift({
                name: $t('%xJ'),
                price: this.calculatedPrice + this.calculatedPriceDueLater,
            });
        }

        const correctedTotalPrice = this.totalPrice - discountsTotal;
        return [
            ...all,
            {
                name: this.checkout.isAdminFromSameOrganization
                    ? correctedTotalPrice >= 0
                        ? $t('%vb')
                        : $t('%vc')
                    : this.calculatedPriceDueLater !== 0
                      ? $t('%10c')
                      : $t('%xL'),
                price: this.checkout.isAdminFromSameOrganization
                    ? Math.abs(correctedTotalPrice)
                    : correctedTotalPrice,
            },
        ];
    }

    /**
     * Prices this member can choose. Admins can choose every price.
     *
     * The current price is always included, even if it is no longer available, so it stays visible and can be changed.
     */
    getFilteredPrices() {
        const admin = this.checkout.isAdminFromSameOrganization;
        const prices = this.getPricesForAllMembers().filter(
            (price) => admin || this.doesMeetPriceGroups(price),
        );

        if (
            this.groupPrice &&
            this.groupPrice.id !== '' &&
            !prices.some((p) => p.id === this.groupPrice.id)
        ) {
            return [this.groupPrice, ...prices];
        }
        return prices;
    }

    /**
     * Selects a price if there was none to choose when this item was created,
     * e.g. because the checkout wasn't an admin checkout yet.
     */
    selectDefaultPrice() {
        if (this.groupPrice.id === '') {
            this.groupPrice = this.getDefaultPrice() ?? this.groupPrice;
        }
    }

    /**
     * The price that is selected until another one is chosen: the first one that isn't sold out.
     */
    private getDefaultPrice(): GroupPrice | null {
        const prices = this.getFilteredPrices();

        // Admins can choose prices that are restricted to other groups, but shouldn't get those by default
        const unrestricted = prices.filter((price) => this.doesMeetPriceGroups(price));
        const candidates = unrestricted.length > 0 ? unrestricted : prices;

        return (
            candidates.find((price) => price.getRemainingStock(this) !== 0) ?? candidates[0] ?? null
        );
    }

    /**
     * Prices that are available now, including the ones that are restricted to groups this member is not registered for
     */
    private getPricesForAllMembers() {
        return this.group.settings.getFilteredPrices({
            admin: this.checkout.isAdminFromSameOrganization,
            date: this.calculatedRegistrationDate,
        });
    }

    private doesMeetPriceGroups(price: GroupPrice) {
        if (!price.groups?.length) {
            return true;
        }
        return this.isRegisteredForAnyGroup(price.groups.map((g) => g.id));
    }

    getFilteredOptionMenus() {
        return this.group.settings.getFilteredOptionMenus({
            admin: this.checkout.isAdminFromSameOrganization,
        });
    }

    getFilteredOptions(menu: GroupOptionMenu) {
        return menu.getFilteredOptions({ admin: this.checkout.isAdminFromSameOrganization });
    }

    get memberId() {
        return this.member.id;
    }

    get groupId() {
        return this.group.id;
    }

    get family() {
        return this.member.family;
    }

    get checkout() {
        return this.family.checkout;
    }

    /**
     * Update self to the newest available data, and throw error if something failed (only after refreshing other ones)
     */
    refresh(
        group: Group,
        options?: { warnings?: boolean; forWaitingList?: boolean; final?: boolean },
    ) {
        this.group = group;

        const errors = new SimpleErrors();

        if (this.group.settings.prices.length === 0) {
            errors.addError(
                new SimpleError({
                    code: 'product_unavailable',
                    message: 'Product unavailable',
                    human: $t('%13o', { group: this.group.settings.name }),
                }),
            );
        } else {
            this.selectDefaultPrice();

            const groupPrice = this.group.settings.prices.find((p) => p.id === this.groupPrice.id);
            if (groupPrice) {
                this.groupPrice = groupPrice;
            } else if (!this.hasOnlyRestrictedPrices()) {
                errors.addError(
                    new SimpleError({
                        code: 'product_unavailable',
                        message: 'Product unavailable',
                        human: $t('%14J', {
                            group: this.group.settings.name,
                        }),
                        meta: { recoverable: true },
                    }),
                );
            }
        }

        // Check all options
        const remainingMenus = this.group.settings.optionMenus.slice();

        for (const o of this.options) {
            const index = remainingMenus.findIndex((m) => m.id === o.optionMenu.id);
            if (index === -1) {
                // Check if it has a multiple choice one
                errors.addError(
                    new SimpleError({
                        code: 'option_menu_unavailable',
                        message: 'Option menu unavailable',
                        human: $t('%14K', {
                            group: this.group.settings.name,
                        }),
                        meta: { recoverable: true },
                    }),
                );
                continue;
            }

            const menu = remainingMenus[index];
            if (!menu.multipleChoice) {
                // Already used: not possible to add another
                remainingMenus.splice(index, 1);
            }

            const option = menu.options.find((m) => m.id === o.option.id);

            if (!option) {
                errors.addError(
                    new SimpleError({
                        code: 'option_unavailable',
                        message: 'Option unavailable',
                        human: $t('%14K', {
                            group: this.group.settings.name,
                        }),
                        meta: { recoverable: true },
                    }),
                );
                continue;
            }

            // Update to latest data
            o.optionMenu = menu;
            o.option = option;
        }

        if (remainingMenus.filter((m) => !m.multipleChoice).length > 0) {
            errors.addError(
                new SimpleError({
                    code: 'missing_menu',
                    message:
                        "Missing menu's " +
                        remainingMenus
                            .filter((m) => !m.multipleChoice)
                            .map((m) => m.name)
                            .join(', '),
                    human: $t('%13p', { group: this.group.settings.name }),
                    meta: { recoverable: true },
                }),
            );
        }

        if (options?.final) {
            // Check all answers are answered
            try {
                RecordCategory.validate(this.group.settings.recordCategories, this);
            } catch (e) {
                if (isSimpleErrors(e) || isSimpleError(e)) {
                    // Recoverable, so the item stays in the cart and the questions can still be answered
                    errors.addError(
                        new SimpleError({
                            code: 'missing_record_answers',
                            message: 'Missing record answers: ' + e.message,
                            human: $t('%aD0', {
                                group: this.group.settings.name,
                            }),
                            meta: { recoverable: true },
                        }),
                    );
                } else {
                    throw e;
                }
            }

            // Remove unsued answers
            this.recordAnswers = RecordCategory.removeOldAnswers(
                this.group.settings.recordCategories,
                this,
            ).getRecordAnswers();
        }

        errors.throwIfNotEmpty();
    }

    willReplace(registrationId: string) {
        return this.replaceRegistrations.some((rr) => rr.registration.id === registrationId);
    }

    isAlreadyRegistered() {
        return !!this.member.member.registrations.find(
            (r) =>
                !this.willReplace(r.id) &&
                r.groupId === this.group.id &&
                r.registeredAt !== null &&
                r.deactivatedAt === null,
        );
    }

    hasReachedCategoryMaximum(): { category: GroupCategory; groups: Group[] } | null {
        if (this.group.type !== GroupType.Membership) {
            return null;
        }

        const parents = this.group.getParentCategories(
            this.organization.period.settings.categories,
            false,
        );

        for (const parent of parents) {
            if (parent.settings.maximumRegistrations !== null) {
                const registrations = this.member.patchedMember.registrations.filter((r) => {
                    if (
                        !this.willReplace(r.id) &&
                        r.registeredAt !== null &&
                        r.deactivatedAt === null &&
                        parent.groupIds.includes(r.groupId)
                    ) {
                        return true;
                    }
                    return false;
                });
                const count = registrations.length;

                const cartItems = this.checkout.cart.items.filter((item) => {
                    return (
                        item.member.member.id === this.member.member.id &&
                        parent.groupIds.includes(item.group.id) &&
                        item.group.id !== this.group.id
                    );
                });

                const waiting = cartItems.length;
                if (count + waiting >= parent.settings.maximumRegistrations) {
                    return {
                        category: parent,
                        groups: [
                            ...registrations.map((registration) => registration.group),
                            ...cartItems.map((item) => item.group),
                        ],
                    };
                }
            }
        }
        return null;
    }

    isInvited() {
        return this.member.member.registrationInvitations?.some(
            (invitation) =>
                invitation.group.id === this.group.id &&
                // ignore invitation if already registered (for trial period the invitation will be only removed on final registration)
                !this.member.member.registrations.some(
                    (r) => r.groupId === invitation.group.id && r.registeredAt === null,
                ),
        );
    }

    /**
     * Whether the member is registered for one of these groups, or will be after this checkout.
     */
    private isRegisteredForAnyGroup(groupIds: string[]) {
        return (
            this.member.member.registrations.some(
                (r) =>
                    !this.willReplace(r.id) &&
                    r.registeredAt !== null &&
                    r.deactivatedAt === null &&
                    groupIds.includes(r.groupId),
            ) ||
            this.checkout.cart.items.some(
                (item) => item.member.id === this.member.id && groupIds.includes(item.group.id),
            )
        );
    }

    /**
     * Whether there are prices, but this member can't choose any of them.
     * validate() explains which groups are required.
     */
    private hasOnlyRestrictedPrices() {
        return (
            this.groupPrice.id === '' &&
            this.getPricesForAllMembers().length > 0 &&
            this.getFilteredPrices().length === 0
        );
    }

    /**
     * Error for when the member is not registered for the groups of the chosen price.
     * This is only a warning for admins.
     */
    getPriceGroupsError() {
        const firstName = this.member.patchedMember.details.firstName;

        if (this.hasOnlyRestrictedPrices()) {
            return $t('%1GO', {
                firstName,
                aOrB: this.joinPriceGroups(this.getPricesForAllMembers()),
                group: this.group.settings.name.toString(),
            });
        }

        if (this.doesMeetPriceGroups(this.groupPrice)) {
            return null;
        }

        return $t(
            '{firstName} moet ingeschreven zijn voor {aOrB} om het tarief {price} te kunnen kiezen',
            {
                firstName,
                aOrB: this.joinPriceGroups([this.groupPrice]),
                price: this.groupPrice.name.toString(),
            },
        );
    }

    private validatePriceGroups() {
        const error = this.getPriceGroupsError();
        if (error) {
            throw new SimpleError({
                code: 'invalid_price',
                message: 'GroupPrice is not available for this member',
                human: error,
                meta: { recoverable: true },
            });
        }
    }

    private joinPriceGroups(prices: GroupPrice[]) {
        const names = new Map(prices.flatMap((p) => p.groups ?? []).map((g) => [g.id, g.name]));
        return Formatter.joinLast([...names.values()], ', ', ' ' + $t('%GT') + ' ');
    }

    getRequireGroupIdsError() {
        if (this.group.settings.requireGroupIds.length > 0) {
            if (!this.isRegisteredForAnyGroup(this.group.settings.requireGroupIds)) {
                const requiredGroups = this.group.settings.requireGroupIds
                    .map((id) => this.organization.period.groups.find((g) => g.id === id))
                    .filter((g) => !!g)
                    .map((g) => g!.settings.name.toString());

                if (
                    requiredGroups.length &&
                    requiredGroups.length === this.group.settings.requireGroupIds.length
                ) {
                    return $t('%1GO', {
                        firstName: this.member.patchedMember.details.firstName,
                        aOrB: Formatter.joinLast(requiredGroups, ', ', ' ' + $t('%GT') + ' '),
                        group: this.group.settings.name.toString(),
                    });
                }

                if (this.group.settings.requireGroupIds.length > 1) {
                    return $t('%1GP', {
                        firstName: this.member.patchedMember.details.firstName,
                        group: this.group.settings.name.toString(),
                    });
                }
                return $t('%1GQ', {
                    firstName: this.member.patchedMember.details.firstName,
                    group: this.group.settings.name.toString(),
                });
            }
        }

        return null;
    }

    getRequireDefaultAgeGroupIdsError() {
        if (this.group.settings.requireDefaultAgeGroupIds.length > 0) {
            const hasGroup = this.member.member.registrations.find((r) => {
                return (
                    r.registeredAt !== null &&
                    r.deactivatedAt === null &&
                    r.group.defaultAgeGroupId &&
                    this.isActivePeriodId(r.group.periodId) &&
                    !this.willReplace(r.id) &&
                    this.group.settings.requireDefaultAgeGroupIds.includes(
                        r.group.defaultAgeGroupId,
                    )
                );
            });

            if (
                !hasGroup &&
                !this.checkout.cart.items.find(
                    (item) =>
                        item.member.id === this.member.id &&
                        item.group.defaultAgeGroupId &&
                        this.group.settings.requireDefaultAgeGroupIds.includes(
                            item.group.defaultAgeGroupId,
                        ),
                )
            ) {
                const defaultAgeGroups = this.group.settings.requireDefaultAgeGroupIds
                    .map((id) =>
                        this.member.platform.config.defaultAgeGroups.find((d) => d.id === id),
                    )
                    .filter((d) => !!d)
                    .map((d) => d!.name);
                return $t('%1GO', {
                    firstName: this.member.patchedMember.details.firstName,
                    aOrB:
                        defaultAgeGroups.length > 0
                            ? Formatter.joinLast(defaultAgeGroups, ', ', ' ' + $t('%GT') + ' ')
                            : $t('%1GN'),
                    group: this.group.settings.name.toString(),
                });
            }
        }
        return null;
    }

    doesMeetPreventGroupIds() {
        if (this.group.settings.preventGroupIds.length > 0) {
            const hasGroup = this.member.member.registrations.find((r) => {
                return (
                    !this.willReplace(r.id) &&
                    r.registeredAt !== null &&
                    r.deactivatedAt === null &&
                    this.group.settings.preventGroupIds.includes(r.groupId)
                );
            });

            if (
                hasGroup ||
                this.checkout.cart.items.find(
                    (item) =>
                        item.member.id === this.member.id &&
                        this.group.settings.preventGroupIds.includes(item.group.id),
                )
            ) {
                return false;
            }
        }

        return true;
    }

    doesMeetRequireOrganizationIds() {
        if (this.group.settings.requireOrganizationIds.length > 0) {
            const hasGroup = this.member.member.registrations.find((r) => {
                return (
                    r.group.type === GroupType.Membership &&
                    r.registeredAt !== null &&
                    r.deactivatedAt === null &&
                    this.group.settings.requireOrganizationIds.includes(r.organizationId) &&
                    this.isActivePeriodId(r.group.periodId) &&
                    !this.willReplace(r.id)
                );
            });

            if (
                !hasGroup &&
                !this.checkout.cart.items.find(
                    (item) =>
                        item.member.id === this.member.id &&
                        this.group.settings.requireOrganizationIds.includes(item.organization.id),
                )
            ) {
                return false;
            }
        }
        return true;
    }

    doesMeetRequireOrganizationTags() {
        if (this.group.settings.requireOrganizationTags.length > 0) {
            const periodIds = this.group.getActivePeriodIds(this.organization);
            const hasOrganization = this.member
                .filterOrganizations({ periodIds, types: [GroupType.Membership] })
                .find((organization) => {
                    return organization.meta.matchTags(this.group.settings.requireOrganizationTags);
                });

            if (
                !hasOrganization &&
                !this.checkout.cart.items.find(
                    (item) =>
                        item.member.id === this.member.id &&
                        item.organization.meta.matchTags(
                            this.group.settings.requireOrganizationTags,
                        ),
                )
            ) {
                return false;
            }
        }
        return true;
    }

    doesMeetRequirePlatformMembershipOn() {
        if (this.group.settings.requirePlatformMembershipOn !== null) {
            const requirePlatformMembershipOn = this.group.settings.requirePlatformMembershipOn;
            const now = new Date();
            return (
                !!this.member.patchedMember.platformMemberships.find((m) =>
                    m.isActive(requirePlatformMembershipOn),
                ) || !!this.member.patchedMember.platformMemberships.find((m) => m.isActive(now))
            );
        }
        return true;
    }

    doesMeetRequirePlatformMembershipOnRegistrationDate() {
        if (this.group.settings.requirePlatformMembershipOnRegistrationDate === true) {
            const now = new Date();
            return !!this.member.patchedMember.platformMemberships.find((m) => m.isActive(now));
        }
        return true;
    }

    isExistingMemberOrFamily() {
        return (
            this.member.isExistingMember(this.organization) ||
            (this.group.settings.priorityForFamily &&
                !!this.family.members.find((f) => f.isExistingMember(this.organization)))
        );
    }

    /**
     * Whether there is something to choose when registering: a price, or an option in a menu.
     */
    get hasChoices() {
        return this.getFilteredPrices().length > 1 || this.getMenusWithChoice().length > 0;
    }

    /**
     * Option menus where something can be chosen (a single choice menu with only one option has nothing to choose)
     */
    private getMenusWithChoice() {
        return this.getFilteredOptionMenus().filter(
            (menu) => menu.multipleChoice || this.getFilteredOptions(menu).length > 1,
        );
    }

    /**
     * Returns the choice when there is exactly one thing to choose, and it can be chosen from a simple list:
     * a price, or a single choice menu without amounts.
     */
    getSingleChoice(): RegisterItemSingleChoice | null {
        const prices = this.getFilteredPrices();
        const menus = this.getMenusWithChoice();

        if (prices.length > 1) {
            return menus.length === 0 ? { type: 'price', prices } : null;
        }

        if (menus.length !== 1 || menus[0].multipleChoice) {
            return null;
        }
        const menu = menus[0];
        const options = this.getFilteredOptions(menu);
        if (options.some((o) => o.allowAmount)) {
            return null;
        }
        return { type: 'option', menu, options };
    }

    get description() {
        return this.getDescription();
    }

    /**
     * @param options.excludeSingleChoice Leave out the choice of getSingleChoice, for when it is shown separately
     */
    getDescription(options?: { excludeSingleChoice?: boolean }) {
        const descriptions: string[] = [];
        const excluded = options?.excludeSingleChoice ? this.getSingleChoice() : null;

        if (this.replaceRegistrations.length > 0) {
            for (const { registration } of this.replaceRegistrations) {
                descriptions.push($t('%13q') + ' ' + registration.group.settings.name);
            }
        }

        // Also mention the price if this member can't choose another one, to explain differences between members
        const hasMultiplePrices =
            this.getFilteredPrices().length > 1 || this.getPricesForAllMembers().length > 1;
        if (hasMultiplePrices && excluded?.type !== 'price') {
            descriptions.push(this.groupPrice.name.toString());
        }

        for (const option of this.options) {
            if (excluded?.type === 'option' && excluded.menu.id === option.optionMenu.id) {
                continue;
            }
            descriptions.push(
                option.optionMenu.name +
                    ': ' +
                    option.option.name +
                    (option.option.allowAmount ? ` x ${option.amount}` : ''),
            );
        }

        if (this.customStartDate) {
            descriptions.push($t('%kR', { date: Formatter.startDate(this.calculatedStartDate) }));
        }

        if (this.customEndDate) {
            descriptions.push($t('%ZdR', { date: Formatter.endDate(this.calculatedEndDate) }));
        }

        return descriptions.filter((d) => !!d).join('\n');
    }

    hasReachedGroupMaximum() {
        const available = this.group.settings.getRemainingStock(this);

        if (available !== null && available <= 0) {
            return true;
        }

        // If all prices are sold out -> also reached maximum
        const prices = this.getFilteredPrices();
        if (prices.length > 0) {
            let allPricesSoldOut = true;
            for (const price of prices) {
                const remaining = price.getRemainingStock(this);
                if (remaining === null || remaining > 0) {
                    allPricesSoldOut = false;
                    break;
                }
            }

            if (allPricesSoldOut) {
                return true;
            }
        }

        // If non-multiple choice option menu's are sold out -> also reached maximum
        const optionMenus = this.getFilteredOptionMenus();
        for (const menu of optionMenus) {
            if (!menu.multipleChoice) {
                let allOptionsSoldOut = true;
                for (const option of menu.options) {
                    const remaining = option.getRemainingStock(this);
                    if (remaining === null || remaining > 0) {
                        allOptionsSoldOut = false;
                        break;
                    }
                }

                if (allOptionsSoldOut) {
                    return true;
                }
            }
        }

        return false;
    }

    get validationErrorForWaitingList() {
        try {
            this.validate({ forWaitingList: true });
        } catch (e) {
            if (isSimpleError(e) || isSimpleErrors(e)) {
                return e.getHuman();
            }
            throw e;
        }
        return null;
    }

    get validationError() {
        try {
            this.validate();
        } catch (e) {
            if (isSimpleError(e) || isSimpleErrors(e)) {
                return e.getHuman();
            }
            throw e;
        }
        return null;
    }

    get validationWarning() {
        if (this.validationError) {
            return null;
        }

        if (!this.member.family.checkout.isAdminFromSameOrganization) {
            // Warnings are only for admins
            return null;
        }

        try {
            this.validate({ warnings: true });
        } catch (e) {
            if (isSimpleError(e) || isSimpleErrors(e)) {
                return e.getHuman();
            }
            throw e;
        }
        return null;
    }

    get isValid() {
        return this.validationError === null;
    }

    get defaultStartDate() {
        if (this.replaceRegistrations.length > 0) {
            const { registration } = this.replaceRegistrations[0];
            if (
                registration.startDate &&
                registration.startDate.getTime() >= this.group.settings.startDate.getTime()
            ) {
                return registration.startDate;
            }
            return this.group.settings.startDate;
        }

        // If the group is 'active', we'll use the current date, otherwise we always take the start date of the group
        if (this.group.settings.endDate < new Date()) {
            // Group is not active anymore, so we use the start date
            return this.group.settings.startDate;
        }

        let startDate = Formatter.luxon(new Date());
        startDate = startDate.set({ hour: 0, minute: 0, second: 0, millisecond: 0 });
        return new Date(
            Math.max(startDate.toJSDate().getTime(), this.group.settings.startDate.getTime()),
        );
    }

    get defaultEndDate() {
        if (this.replaceRegistrations.length > 0) {
            const { registration } = this.replaceRegistrations[0];
            if (
                registration.endDate &&
                registration.endDate.getTime() <= this.group.settings.endDate.getTime()
            ) {
                return registration.endDate;
            }
        }

        return this.group.settings.endDate;
    }

    get calculatedStartDate() {
        return this.customStartDate ?? this.defaultStartDate;
    }

    /**
     * Used to calculate what prices a user can choose.
     * For admins we use the start date that is chosen if it is set. Otherwise the current date is used.
     */
    get calculatedRegistrationDate() {
        if (this.customStartDate && this.customStartDate > this.group.settings.startDate) {
            // Starting at a later time: use the price at that time
            return this.customStartDate;
        }
        return new Date();
    }

    get calculatedEndDate() {
        return this.customEndDate ?? this.defaultEndDate;
    }

    get calculatedTrialUntil() {
        if (!this.trial) {
            return null;
        }

        let trialUntil = Formatter.luxon(this.calculatedStartDate).plus({
            days: this.group.settings.trialDays,
        });
        trialUntil = trialUntil.set({ hour: 23, minute: 59, second: 59, millisecond: 0 });
        return trialUntil.toJSDate();
    }

    get canHaveTrial() {
        if (this.group.type !== GroupType.Membership) {
            return false;
        }

        if (this.group.settings.trialDays <= 0) {
            return false;
        }

        if (this.replaceRegistrations.find((r) => r.registration.trialUntil !== null)) {
            return true;
        }
        const currentPeriodId = this.organization.period.period.id;
        const previousPeriodId = this.organization.period.period.previousPeriodId;

        if (!previousPeriodId) {
            // We have no data: never give trails to avoid accidental trials
            return false;
        }

        if (this.group.periodId !== currentPeriodId) {
            return false;
        }

        if (this.group.defaultAgeGroupId) {
            // Use platform based logic to determine if it is a new member by looking at memberships
            const types = this.member.platform.config.membershipTypes
                .filter((m) => m.behaviour === PlatformMembershipTypeBehaviour.Period)
                .map((m) => m.id);
            const hasBlockingMemberships = !!this.member.patchedMember.platformMemberships.find(
                (m) => {
                    if (!types.includes(m.membershipTypeId)) {
                        return false;
                    }

                    if (m.periodId === currentPeriodId && m.balanceItemId) {
                        // Already has a membership for the current period - which is not deletable
                        return true;
                    }

                    if (m.periodId !== previousPeriodId) {
                        // Not previous period
                        return false;
                    }

                    return true;
                },
            );

            if (hasBlockingMemberships) {
                return false;
            }

            return true;
        }

        // Should not have a registration last period
        const reg = this.member.filterRegistrations({
            organizationId: this.group.organizationId,
            types: [GroupType.Membership],
            periodId: previousPeriodId,
        });
        return reg.length === 0;
    }

    /**
     * Return wheter a given period id matches the period of this group for a requirement.
     * E.g. if you need to be registered for a default age group or organization, only count registrations that are in an active period.
     *
     * This evaluates to either the period of the group or the current period of the organization. The platform period is ignored and does not count as active.
     * This allows organizations to switch to a new period earlier and disable allowing registrations of the previous organization as being valid.
     */
    isActivePeriodId(periodId: string) {
        const activePeriodIds = new Set(this.group.getActivePeriodIds(this.organization));
        return activePeriodIds.has(periodId);
    }

    validatePeriod(group: Group, type: 'move' | 'register', admin = false) {
        if (group.type === GroupType.WaitingList) {
            return;
        }

        const platform = this.family.platform;

        const periodId = group.periodId;
        if (periodId !== this.organization.period.period.id) {
            if (group.type === GroupType.Membership) {
                if (!admin) {
                    throw new SimpleError({
                        code: 'different_period',
                        message: 'Different period',
                        human:
                            type === 'register'
                                ? $t('%Bs', { group: group.settings.name })
                                : $t('%Bt', { group: group.settings.name }),
                    });
                }
            }
        }

        let period: RegistrationPeriod | RegistrationPeriodBase;

        if (periodId === platform.period.id && STAMHOOFD.userMode === 'platform') {
            period = platform.period;
        } else if (periodId === this.organization.period.period.id) {
            period = this.organization.period.period;
        } else if (group.settings.period) {
            period = group.settings.period;
        } else {
            throw new SimpleError({
                code: 'missing_period',
                message: 'No cached period on group',
            });
        }

        if (period.locked) {
            throw new SimpleError({
                code: 'locked_period',
                message: 'Locked period',
                human:
                    type === 'register'
                        ? $t('%Bv', { group: group.settings.name, period: period.nameShort })
                        : $t('%ql', { group: group.settings.name, period: period.nameShort }),
            });
        }
    }

    validate(options?: { warnings?: boolean; forWaitingList?: boolean; final?: boolean }) {
        this.refresh(this.group, options);
        const checkout = this.member.family.checkout;
        const admin = checkout.isAdminFromSameOrganization && !options?.warnings;

        if (this.group.organizationId !== this.organization.id) {
            throw new Error('Group and organization do not match in RegisterItem.validate');
        }

        if (this.trial && !this.canHaveTrial) {
            this.trial = false;
        }

        if (!checkout.isAdminFromSameOrganization) {
            if (this.customStartDate) {
                this.customStartDate = null;
            }

            if (this.customEndDate) {
                this.customEndDate = null;
            }
        }

        if (this.customEndDate) {
            if (this.customEndDate <= this.group.settings.startDate) {
                throw new SimpleError({
                    code: 'invalid_end_date',
                    message: 'Invalid end date',
                    human: $t('%1Il'),
                    field: 'customEndDate',
                });
            }

            if (this.customEndDate > this.group.settings.endDate) {
                throw new SimpleError({
                    code: 'invalid_end_date',
                    message: 'Invalid end date',
                    human: $t('%1Im'),
                    field: 'customEndDate',
                });
            }

            if (this.customStartDate && this.customEndDate <= this.customStartDate) {
                throw new SimpleError({
                    code: 'invalid_end_date',
                    message: 'Invalid end date',
                    human: $t('%1In'),
                    field: 'customEndDate',
                });
            }
        }

        if (this.customStartDate) {
            if (this.customStartDate < this.group.settings.startDate) {
                throw new SimpleError({
                    code: 'invalid_start_date',
                    message: 'Invalid start date',
                    human: $t('%13r'),
                    field: 'customStartDate',
                });
            }

            if (this.customStartDate > this.group.settings.endDate) {
                throw new SimpleError({
                    code: 'invalid_start_date',
                    message: 'Invalid start date',
                    human: $t('%13s'),
                    field: 'customStartDate',
                });
            }
        }

        if (
            this.checkout.singleOrganization &&
            this.checkout.singleOrganization.id !== this.organization.id
        ) {
            throw new SimpleError({
                code: 'multiple_organizations',
                message: 'Cannot add items of multiple organizations to the checkout',
                human: $t('%13t', { group: this.group.settings.name }),
                meta: { recoverable: true },
            });
        }
        this.validatePeriod(this.group, 'register', admin);

        if (options?.forWaitingList && !this.group.waitingList) {
            throw new SimpleError({
                code: 'missing_waiting_list',
                message: 'No waiting list',
                human: $t('%13u'),
            });
        }

        if (
            checkout.asOrganizationId &&
            !checkout.isAdminFromSameOrganization &&
            !this.group.settings.allowRegistrationsByOrganization
        ) {
            throw new SimpleError({
                code: 'as_organization_disabled',
                message: 'allowRegistrationsByOrganization disabled',
                human: $t('%13v') + ' ' + this.group.settings.name,
            });
        }

        for (const { registration } of this.replaceRegistrations) {
            // todo: check if you are allowed to move
            if (registration.memberId !== this.member.id) {
                throw new SimpleError({
                    code: 'invalid_move',
                    message: 'Invalid member in replaceRegistration',
                    human: $t('%13w'),
                    field: 'replaceRegistrations',
                });
            }

            if (registration.group.organizationId !== this.organization.id) {
                throw new SimpleError({
                    code: 'invalid_move',
                    message: 'Invalid organization in replaceRegistration',
                    human: $t('%13x'),
                    field: 'replaceRegistrations',
                });
            }

            if (!checkout.isAdminFromSameOrganization) {
                // we don't use admins because this shouldn't raise a warning
                throw new SimpleError({
                    code: 'invalid_move',
                    message: 'Not allowed to move registrations',
                    human: $t('%13y'),
                    field: 'replaceRegistrations',
                });
            }

            this.validatePeriod(registration.group, 'move', admin);
        }

        // Already registered
        if (this.isAlreadyRegistered()) {
            throw new SimpleError({
                code: 'already_registered',
                message: 'Already registered',
                human: $t('%14L', {
                    member: this.member.member.firstName,
                    group: this.group.settings.name,
                }),
            });
        }

        const categoryMaximum = this.hasReachedCategoryMaximum();
        if (categoryMaximum) {
            // Only happens if maximum is reached in teh cart (because maximum without cart is already checked in shouldShow)
            throw new SimpleError({
                code: 'maximum_reached',
                message: 'Maximum reached',
                human:
                    (categoryMaximum.category.settings.maximumRegistrations ?? 1) === 1
                        ? $t('%1NT', {
                              otherGroup: Formatter.joinLast(
                                  categoryMaximum.groups.map((group) =>
                                      group.settings.name.toString(),
                                  ),
                                  ', ',
                                  ' ' + $t('%M1') + ' ',
                              ),
                              group: this.group.settings.name,
                              member: this.member.patchedMember.name,
                              category: categoryMaximum.category.settings.name,
                          })
                        : $t('%1NU', {
                              'group-a-and-group-b': Formatter.joinLast(
                                  categoryMaximum.groups.map((group) =>
                                      group.settings.name.toString(),
                                  ),
                                  ', ',
                                  ' ' + $t('%M1') + ' ',
                              ),
                              count: categoryMaximum.category.settings.maximumRegistrations ?? 2,
                              group: this.group.settings.name,
                              member: this.member.patchedMember.name,
                              category: categoryMaximum.category.settings.name,
                          }),
            });
        }

        // Check if we have an invite (doesn't matter if registrations are closed)
        if (this.isInvited()) {
            if (!admin) {
                // An invite doesn't give access to prices for other groups
                this.validatePriceGroups();
            }
            return;
        }

        if (!admin) {
            if (!options?.forWaitingList) {
                if (this.group.notYetOpen) {
                    throw new SimpleError({
                        code: 'not_yet_open',
                        message: 'Not yet open',
                        human: $t('%13z', { group: this.group.settings.name }),
                    });
                }

                if (this.group.closed) {
                    throw new SimpleError({
                        code: 'closed',
                        message: 'Closed',
                        human: $t('%140', { group: this.group.settings.name }),
                    });
                }
            }

            // Check if it fits
            if (this.member.member.details) {
                if (!this.member.member.details.doesMatchGroup(this.group)) {
                    const error = this.member.member.details.getMatchingError(this.group);
                    throw new SimpleError({
                        code: 'not_matching',
                        message: 'Not matching: memberDetails',
                        human:
                            error?.description ??
                            $t('%14M', {
                                member: this.member.patchedMember.name,
                            }),
                    });
                }
            }

            // Check if registrations are limited
            const requireGroupIdsError = this.getRequireGroupIdsError();
            if (requireGroupIdsError) {
                throw new SimpleError({
                    code: 'not_matching',
                    message: 'Not matching: requireGroupIds',
                    human: requireGroupIdsError,
                });
            }

            const defaultAgeGroupError = this.getRequireDefaultAgeGroupIdsError();
            if (defaultAgeGroupError) {
                throw new SimpleError({
                    code: 'not_matching',
                    message: 'Not matching: requireDefaultAgeGroupIds',
                    human: defaultAgeGroupError,
                });
            }

            if (!this.doesMeetPreventGroupIds()) {
                throw new SimpleError({
                    code: 'not_matching',
                    message: 'Not matching: preventGroupIds',
                    human: $t('%1H1', {
                        member: this.member.patchedMember.name,
                    }),
                });
            }

            if (!this.doesMeetRequireOrganizationIds()) {
                const ids = this.group.settings.requireOrganizationIds ?? [];
                const organizations = ids
                    .map((id) => this.member.family.getOrganization(id))
                    .filter((c) => !!c);
                if (organizations.length === ids.length && ids.length === 1) {
                    throw new SimpleError({
                        code: 'not_matching',
                        message: 'Not matching: requireOrganizationIds',
                        human: $t('%1Kw', {
                            member: this.member.patchedMember.firstName,
                            organization: organizations[0].name,
                        }),
                    });
                }
                throw new SimpleError({
                    code: 'not_matching',
                    message: 'Not matching: requireOrganizationIds',
                    human: $t('%141', { member: this.member.patchedMember.firstName }),
                });
            }

            if (!this.doesMeetRequireOrganizationTags()) {
                throw new SimpleError({
                    code: 'not_matching',
                    message: 'Not matching: requireOrganizationIds',
                    human: $t('%14N', {
                        member: this.member.patchedMember.name,
                    }),
                });
            }

            if (!this.doesMeetRequirePlatformMembershipOn()) {
                throw new SimpleError({
                    code: 'not_matching',
                    message: 'Not matching: requirePlatformMembershipOn',
                    human: $t('%142', { member: this.member.patchedMember.name }),
                });
            }

            if (!this.doesMeetRequirePlatformMembershipOnRegistrationDate()) {
                throw new SimpleError({
                    code: 'not_matching',
                    message: 'Not matching: requirePlatformMembershipOnRegistrationDate',
                    human: $t('%143', { member: this.member.patchedMember.name }),
                });
            }

            this.validatePriceGroups();

            const existingMember = this.isExistingMemberOrFamily();

            // Pre registrations?
            if (this.group.activePreRegistrationDate) {
                if (!existingMember) {
                    throw new SimpleError({
                        code: 'pre_registrations',
                        message: 'Pre registrations',
                        human:
                            $t('%14O', {
                                group: this.group.settings.name,
                            }) +
                            (this.group.settings.priorityForFamily ? ' ' + $t('%144') : '') +
                            '.',
                    });
                }
            }

            const reachedMaximum = this.hasReachedGroupMaximum();

            if (!options?.forWaitingList) {
                // More detailed error messages
                if (this.group.settings.waitingListType === WaitingListType.All) {
                    throw new SimpleError({
                        code: 'waiting_list_required',
                        message: 'Waiting list required',
                        human: $t('%145'),
                        meta: { recoverable: true },
                    });
                }

                if (
                    this.group.settings.waitingListType === WaitingListType.ExistingMembersFirst &&
                    !existingMember
                ) {
                    throw new SimpleError({
                        code: 'waiting_list_required',
                        message: 'Waiting list required',
                        human: $t('%146'),
                        meta: { recoverable: true },
                    });
                }

                if (this.group.waitingList) {
                    if (reachedMaximum) {
                        throw new SimpleError({
                            code: 'waiting_list_required',
                            message: 'Waiting list required',
                            human: $t('%14P', {
                                group: this.group.settings.name,
                            }),
                            meta: { recoverable: true },
                        });
                    }
                }
            }

            if (!this.groupPrice.isInPeriod(this.calculatedRegistrationDate)) {
                throw new SimpleError({
                    code: 'invalid_price',
                    message: 'GroupPrice is not valid for this date',
                    human: $t('%1Ct'),
                    meta: { recoverable: true },
                });
            }

            if (reachedMaximum && !this.group.waitingList) {
                // Reached maximum without waiting lists
                throw new SimpleError({
                    code: 'maximum_reached',
                    message: 'Maximum reached',
                    human: $t('%147', { group: this.group.settings.name }),
                    meta: { recoverable: true },
                });
            }

            // Only check individual stock if we haven't reached the maximum - otherwise it won't suggest to use the waiting list
            if (!reachedMaximum) {
                // Check individual stock
                if (this.groupPrice.getRemainingStock(this) === 0) {
                    throw new SimpleError({
                        code: 'stock_empty',
                        message: 'Stock empty',
                        human: $t('%148', { name: this.groupPrice.name }),
                        meta: { recoverable: true },
                    });
                }

                for (const option of this.options) {
                    const remaining = option.option.getRemainingStock(this);
                    if (remaining !== null && remaining < option.amount) {
                        throw new SimpleError({
                            code: 'stock_empty',
                            message: 'Stock empty',
                            human:
                                remaining === 0
                                    ? $t('%149', { name: option.option.name })
                                    : remaining > 1
                                      ? $t('%13n', {
                                            count: remaining.toString(),
                                            name: option.option.name,
                                        })
                                      : $t('%Zfz', { name: option.option.name }),
                            meta: { recoverable: true },
                        });
                    }

                    const maximumSelection = option.option.getMaximumSelection(this);
                    if (maximumSelection !== null && maximumSelection < option.amount) {
                        throw new SimpleError({
                            code: 'option_max',
                            message: 'Option maximum exceeded',
                            human: $t('%14Q', {
                                name: option.option.name,
                            }),
                        });
                    }
                }
            }

            if (options?.forWaitingList) {
                // Also check waiting list itself
                const item = RegisterItem.defaultFor(
                    this.member,
                    this.group.waitingList!,
                    this.organization,
                );
                item.validate({ warnings: options?.warnings });
            }
        }
    }

    /**
     * Returns the stock that will be taken (or freed if negative) by all the register items before this item
     * and with the removed registrations freed up, so this can be negative
     */
    getCartPendingStockReservations() {
        const deleteRegistrations = [
            ...this.checkout.cart.deleteRegistrations
                .map((r) => r.registration)
                .filter((r) => r.registration.groupId === this.group.id),
            ...this.replaceRegistrations.filter((r) => r.registration.groupId === this.group.id),
        ];

        const cartIndex = this.checkout.cart.items.findIndex((i) => i.id === this.id);
        const itemsBefore = this.checkout.cart.items.slice(
            0,
            cartIndex === -1 ? undefined : cartIndex,
        );

        return StockReservation.removed(
            itemsBefore.flatMap((i) => i.getPendingStockReservations()), // these will be removed
            deleteRegistrations.flatMap((r) => r.registration.stockReservations), // these will be freed up
        );
    }

    /**
     * Stock that will be taken or removed by this item
     */
    getPendingStockReservations() {
        const base = [
            // Global level stock reservations (stored in each group)
            StockReservation.create({
                objectId: this.group.id,
                objectType: 'Group',
                amount: 1,
                children: [
                    // Group level stock reservatiosn (stored in the group)

                    StockReservation.create({
                        objectId: this.groupPrice.id,
                        objectType: 'GroupPrice',
                        amount: 1,
                    }),
                    ...this.options.map((o) => {
                        return StockReservation.create({
                            objectId: o.option.id,
                            objectType: 'GroupOption',
                            amount: o.amount,
                        });
                    }),
                ],
            }),
        ];

        const freed = this.replaceRegistrations.flatMap((r) => r.registration.stockReservations);
        return StockReservation.removed(base, freed);
    }

    doesMatchFilter(filter: StamhoofdFilter) {
        try {
            const compiledFilter = compileToInMemoryFilter(
                filter,
                registerItemInMemoryFilterCompilers,
            );
            return compiledFilter(this);
        } catch (e) {
            reportFilterError('shared.register_item.filter', e);
        }
        return false;
    }

    isRecordEnabled(_: RecordSettings): boolean {
        return true;
    }

    getRecordAnswers(): Map<string, RecordAnswer> {
        return this.recordAnswers;
    }

    patchRecordAnswers(patch: PatchAnswers): this {
        const cloned = this.clone();
        cloned.recordAnswers = patchObject(cloned.recordAnswers, patch);
        return cloned as this;
    }

    isSameRegistration(item: RegisterItem) {
        return (
            item.memberId === this.memberId &&
            item.groupId === this.groupId &&
            item.organization.id === this.organization.id
        );
    }
}
