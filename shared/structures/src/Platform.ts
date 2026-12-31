import {
    ArrayDecoder,
    AutoEncoder,
    BooleanDecoder,
    DateDecoder,
    EnumDecoder,
    field,
    IntegerDecoder,
    MapDecoder,
    NumberDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import { v4 as uuidv4 } from 'uuid';

import { Language } from '@stamhoofd/types/Language';
import { Colors, Formatter } from '@stamhoofd/utility';
import { DefaultAgeGroup } from './DefaultAgeGroup.js';
import { Replacement } from './endpoints/EmailRequest.js';
import { EventNotificationType } from './EventNotificationType.js';
import { CustomIcon } from './files/CustomIcon.js';
import { Image } from './files/Image.js';
import { LoginMethod, LoginMethodConfig } from './LoginMethod.js';
import { MailchimpSettings } from './mailchimp/MailchimpSettings.js';
import { MemberResponsibility } from './MemberResponsibility.js';
import {
    DataPermissionsSettings,
    FinancialSupportSettings,
    OrganizationRecordsConfiguration,
} from './members/OrganizationRecordsConfiguration.js';
import { OrganizationEmail } from './OrganizationEmail.js';
import { OrganizationLevelRecordsConfiguration } from './OrganizationLevelRecordsConfiguration.js';
import { PermissionRoleDetailed } from './PermissionRole.js';
import { PlatformMembershipTypeBehaviour } from './PlatformMembershipTypeBehaviour.js';
import { ReduceablePrice } from './ReduceablePrice.js';
import { RegistrationPeriod } from './RegistrationPeriod.js';
import { RichText } from './RichText.js';
import { TranslatedRichText } from './TranslatedRichText.js';
import { upgradePriceFrom2To4DecimalPlaces } from './upgradePriceFrom2To4DecimalPlaces.js';

/**
 * Re-exported so `export * from './Platform.js'` in index.ts keeps exposing it to consumers of
 * @stamhoofd/structures. Import it from './PlatformMembershipTypeBehaviour.js' directly inside this
 * package when the importing module must not depend on Platform.ts -- Platform.ts sits in a value
 * import cycle with RegistrationPeriod, BundleDiscount and RegisterItem, so pulling it in from one
 * of those modules reintroduces the cycle.
 */
export { PlatformMembershipTypeBehaviour } from './PlatformMembershipTypeBehaviour.js';

export class PlatformPrivateConfig extends AutoEncoder {
    @field({ decoder: new ArrayDecoder(PermissionRoleDetailed) })
    roles: PermissionRoleDetailed[] = [];

    @field({ decoder: new ArrayDecoder(OrganizationEmail), version: 272 })
    emails: OrganizationEmail[] = [];

    /**
     * When enabled, users with platform permissions are required to have two-factor
     * authentication and are forced to enroll on their next password login.
     */
    @field({ decoder: BooleanDecoder, version: 408 })
    requireTwoFactor = false;

    /**
     * Null when Mailchimp is not connected
     */
    @field({ decoder: MailchimpSettings, nullable: true, version: 421 })
    mailchimp: MailchimpSettings | null = null;
}

export enum OrganizationTagType {
    Tag = 'Tag',
    Verbond = 'Verbond',
    Gewest = 'Gewest',
    Gouw = 'Gouw',
}

export function getOrganizationTagTypeName(type: OrganizationTagType): string {
    switch (type) {
        case OrganizationTagType.Tag:
            return $t('%2T');
        case OrganizationTagType.Verbond:
            return $t('%n5');
        case OrganizationTagType.Gewest:
            return $t('%n6');
        case OrganizationTagType.Gouw:
            return $t('%n7');
    }
}

export function getOrganizationTagTypePluralName(type: OrganizationTagType): string {
    switch (type) {
        case OrganizationTagType.Tag:
            return $t('%2C');
        case OrganizationTagType.Verbond:
            return $t('%n8');
        case OrganizationTagType.Gewest:
            return $t('%n9');
        case OrganizationTagType.Gouw:
            return $t('%nA');
    }
}

export class OrganizationTag extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    @field({ decoder: StringDecoder })
    name = '';

    @field({ decoder: StringDecoder, version: 341 })
    description = '';

    @field({ decoder: IntegerDecoder, version: 341 })
    organizationCount = 0;

    @field({ decoder: new ArrayDecoder(StringDecoder), version: 341 })
    childTags: string[] = [];

    get type() {
        if (this.name.startsWith('Verbond ')) {
            return OrganizationTagType.Verbond;
        }

        if (this.name.startsWith('Gewest ')) {
            return OrganizationTagType.Gewest;
        }

        return OrganizationTagType.Tag;
    }

    getChildType(allTags: OrganizationTag[]) {
        if (this.childTags.length === 0) {
            return OrganizationTagType.Tag;
        }

        const childTag = allTags.find((t) => t.id === this.childTags[0]);
        if (!childTag) {
            return OrganizationTagType.Tag;
        }

        return childTag.type;
    }
}

export class PlatformPremiseType extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    @field({ decoder: StringDecoder })
    name = '';

    @field({ decoder: StringDecoder, version: 319 })
    description = '';

    /**
     * Maximum number of premises allowed for this premise type
     */
    @field({ decoder: IntegerDecoder, nullable: true, version: 319 })
    max: null | number = null;

    /**
     * Minimum number of premises allowed for this premise type
     */
    @field({ decoder: IntegerDecoder, nullable: true, version: 319 })
    min: null | number = null;
}

export class PlatformMembershipTypeConfigPrice extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    @field({ decoder: DateDecoder, nullable: true })
    startDate: Date | null = null;

    /**
     *@deprecated
     */
    @field({ decoder: IntegerDecoder, field: 'price', optional: true })
    _price = 0;

    // key = tag id or an empty string for the default reducable price
    @field({ decoder: new MapDecoder(StringDecoder, ReduceablePrice), version: 329 })
    prices: Map<string, ReduceablePrice> = new Map([['', ReduceablePrice.create({ price: 0 })]]);

    /**
     * If you set this, it will be possible to choose a custom start and end date within the startDate - endDate period
     */
    @field({ decoder: IntegerDecoder })
    @field({ ...upgradePriceFrom2To4DecimalPlaces })
    pricePerDay = 0;

    getBasePrice(tagIds: string[], shouldApplyReducedPrice: boolean) {
        let result: number | null = null;

        for (const tagId of tagIds.concat([''])) {
            const price = this.prices.get(tagId);
            if (!price) continue;

            const priceForMember = price.getPrice(shouldApplyReducedPrice);

            if (result === null || priceForMember < result) {
                result = priceForMember;
            }
        }

        return result ?? 0;
    }

    calculatePrice(tagIds: string[], shouldApplyReducedPrice: boolean, days: number) {
        const basePrice = this.getBasePrice(tagIds, shouldApplyReducedPrice);
        return this.pricePerDay * days + basePrice;
    }

    get name() {
        if (this.startDate) {
            return $t('%nB') + ' ' + Formatter.date(this.startDate);
        }
        return $t('%nC');
    }
}

export class PlatformMembershipTypeConfig extends AutoEncoder {
    @field({ decoder: DateDecoder })
    startDate = new Date();

    @field({ decoder: DateDecoder })
    endDate = new Date();

    @field({ decoder: DateDecoder, nullable: true })
    expireDate: Date | null = null;

    @field({ decoder: IntegerDecoder })
    amountFree = 0;

    @field({ decoder: IntegerDecoder, version: 354 })
    trialDays = 0;

    @field({ decoder: IntegerDecoder, nullable: true, version: 399 })
    maximumDays: number | null = null;

    @field({ decoder: new ArrayDecoder(PlatformMembershipTypeConfigPrice) })
    prices: PlatformMembershipTypeConfigPrice[] = [PlatformMembershipTypeConfigPrice.create({})];

    /**
     * Returns the latest allowed membership end date. Days memberships count both start and end date as included days.
     */
    getMaximumEndDate(startDate: Date, behaviour: PlatformMembershipTypeBehaviour): Date {
        if (behaviour === PlatformMembershipTypeBehaviour.Period || this.maximumDays === null) {
            return Formatter.luxon(this.endDate)
                .set({ hour: 23, minute: 59, second: 59, millisecond: 0 })
                .toJSDate();
        }

        const maxEndDate = Formatter.luxon(startDate)
            .plus({ days: this.maximumDays - 1 })
            .set({ hour: 23, minute: 59, second: 59, millisecond: 0 })
            .toJSDate();

        return maxEndDate < this.endDate ? maxEndDate : this.endDate;
    }

    getPriceConfigForDate(date: Date): PlatformMembershipTypeConfigPrice {
        if (date === undefined) {
            throw new Error('Date is required');
        }
        const sorted = this.prices
            .slice()
            .sort(
                (a, b) =>
                    (a.startDate ?? new Date(0)).getTime() - (b.startDate ?? new Date(0)).getTime(),
            );
        let result = sorted[0];

        for (const priceConfig of sorted) {
            if (priceConfig.startDate === null || date >= priceConfig.startDate) {
                result = priceConfig;
            }
        }

        return result;
    }

    getPrice(date: Date, tagIds: string[], shouldApplyReducedPrice: boolean): number {
        return this.getPriceConfigForDate(date).getBasePrice(tagIds, shouldApplyReducedPrice);
    }

    get name() {
        return Formatter.dateRange(this.startDate, this.endDate);
    }
}

export class PlatformMembershipType extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    @field({ decoder: StringDecoder })
    name = '';

    @field({ decoder: StringDecoder })
    description = '';

    @field({ decoder: new EnumDecoder(PlatformMembershipTypeBehaviour) })
    behaviour = PlatformMembershipTypeBehaviour.Period;

    /**
     * Settings per period
     */
    @field({ decoder: new MapDecoder(StringDecoder, PlatformMembershipTypeConfig) })
    periods: Map<string, PlatformMembershipTypeConfig> = new Map();

    /**
     * Only allow organizations with these tags to use this membership type
     */
    @field({ decoder: new ArrayDecoder(StringDecoder), nullable: true })
    requiredTagIds: string[] | null = null;

    /**
     * Only allow groups with these default age groups to use this membership type
     */
    @field({ decoder: new ArrayDecoder(StringDecoder), nullable: true })
    requiredDefaultAgeGroupIds: string[] | null = null;

    /**
     * Membership types that cannot be combined with this type in the same period.
     * When manually adding a membership of this type, the member may not already
     * have a membership of one of these types in the same period.
     */
    @field({ decoder: new ArrayDecoder(StringDecoder), version: 403 })
    incompatibleMembershipTypeIds: string[] = [];

    getPrice(periodId: string, date: Date, tagIds: string[], isReduced: boolean) {
        const period = this.periods.get(periodId);
        if (!period) {
            return null;
        }
        return period.getPrice(date, tagIds, isReduced);
    }

    isEnabled(tagIds: string[], defaultAgeGroupIds: string[]): boolean {
        return (
            this.isEnabledForDefaultAgeGroup(defaultAgeGroupIds) && this.isEnabledForTags(tagIds)
        );
    }

    private isEnabledForDefaultAgeGroup(defaultAgeGroupIds: string[]): boolean {
        const requiredDefaultAgeGroupIds = this.requiredDefaultAgeGroupIds;
        if (requiredDefaultAgeGroupIds === null) {
            return true;
        }

        return (
            defaultAgeGroupIds.find((id) => requiredDefaultAgeGroupIds.includes(id)) !== undefined
        );
    }

    private isEnabledForTags(tags: string[]): boolean {
        const requiredTags = this.requiredTagIds;
        if (requiredTags === null) {
            return true;
        }

        return tags.find((tagId) => requiredTags.includes(tagId)) !== undefined;
    }
}

export class PlatformEventType extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    @field({ decoder: StringDecoder })
    name = '';

    @field({ decoder: StringDecoder })
    description = '';

    /**
     * Maximum amount that each organization can have this type
     */
    @field({ decoder: IntegerDecoder, nullable: true })
    maximum: null | number = null;

    /**
     * Maximum number of days allowed for this event type
     */
    @field({ decoder: IntegerDecoder, nullable: true, version: 288 })
    maximumDays: null | number = null;

    /**
     * Minimum number of days allowed for this event type
     */
    @field({ decoder: IntegerDecoder, nullable: true, version: 288 })
    minimumDays: null | number = null;

    @field({ decoder: BooleanDecoder, version: 334 })
    isLocationRequired: boolean = false;

    @field({ decoder: CustomIcon, nullable: true, ...NextVersion })
    icon: CustomIcon | null = null;

    /** Hex color of the icon */
    @field({ decoder: StringDecoder, nullable: true, ...NextVersion })
    color: string | null = null;
}

export class PlatformPolicy extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    @field({ decoder: StringDecoder })
    name = '';

    @field({ decoder: StringDecoder })
    url = '';

    @field({ decoder: BooleanDecoder, version: 327 })
    enableAtSignup = true;

    @field({ decoder: BooleanDecoder, version: 327 })
    checkbox = true;

    @field({ decoder: RichText, version: 327 })
    @field(TranslatedRichText.field({ ...NextVersion }))
    richText = TranslatedRichText.create();
}

export class PrivacySettings extends AutoEncoder {
    @field({ decoder: new ArrayDecoder(PlatformPolicy) })
    policies: PlatformPolicy[] = [];
}

export class PlatformConfig extends AutoEncoder {
    @field({ decoder: StringDecoder, version: 326 })
    name = 'Stamhoofd';

    @field({ decoder: new ArrayDecoder(StringDecoder), version: 348 })
    featureFlags: string[] = [];

    /**
     * Platform responsibilities (not organization based) only resolve to platform permissions for users
     * whose email domain exactly matches one of these domains (subdomains need to be added separately).
     * The responsibilities are still linked to the user, they are only ignored when calculating permissions.
     * When empty, there are no restrictions. Public, so the frontend can calculate permissions without the private config.
     */
    @field({ decoder: new ArrayDecoder(StringDecoder), version: 423 })
    responsibilityEmailDomains: string[] = [];

    static normalizeEmailDomain(domain: string) {
        return domain.trim().toLowerCase().replace(/^@/, '');
    }

    canInheritPlatformResponsibilityPermissions(email: string | null) {
        if (this.responsibilityEmailDomains.length === 0) {
            return true;
        }
        if (!email) {
            return false;
        }
        const at = email.lastIndexOf('@');
        if (at === -1) {
            return false;
        }
        const emailDomain = email
            .slice(at + 1)
            .trim()
            .toLowerCase();
        return this.responsibilityEmailDomains.some((d) => {
            const domain = PlatformConfig.normalizeEmailDomain(d);
            return domain.length > 0 && emailDomain === domain;
        });
    }

    /**
     * Contains the text and settings for when financial support is enabled - not whether it is enabled
     */
    @field({ decoder: FinancialSupportSettings, nullable: true, version: 320 })
    financialSupport: FinancialSupportSettings | null = null;

    /**
     * Contains the text and settings for when data permissions are enabled - not whether it is enabled
     */
    @field({ decoder: DataPermissionsSettings, nullable: true, version: 320 })
    dataPermission: DataPermissionsSettings | null = null;

    @field({ decoder: OrganizationRecordsConfiguration, version: 253 })
    recordsConfiguration = OrganizationRecordsConfiguration.create({});

    @field({ decoder: OrganizationLevelRecordsConfiguration, version: 358 })
    organizationLevelRecordsConfiguration = OrganizationLevelRecordsConfiguration.create({});

    @field({ decoder: new ArrayDecoder(OrganizationTag), version: 260 })
    tags: OrganizationTag[] = [];

    @field({ decoder: new ArrayDecoder(PlatformPremiseType), version: 319 })
    premiseTypes: PlatformPremiseType[] = [];

    @field({ decoder: new ArrayDecoder(DefaultAgeGroup), version: 261 })
    defaultAgeGroups: DefaultAgeGroup[] = [];

    @field({ decoder: new ArrayDecoder(MemberResponsibility), version: 262 })
    responsibilities: MemberResponsibility[] = [];

    @field({ decoder: new ArrayDecoder(PlatformMembershipType), version: 268 })
    membershipTypes: PlatformMembershipType[] = [];

    @field({ decoder: new ArrayDecoder(PlatformEventType), version: 287 })
    eventTypes: PlatformEventType[] = [];

    @field({ decoder: new ArrayDecoder(EventNotificationType), version: 362 })
    eventNotificationTypes: EventNotificationType[] = [];

    @field({ decoder: Image, nullable: true, version: 310 })
    coverPhoto: Image | null = null;

    @field({ decoder: Image, nullable: true, version: 332 })
    coverBottomLeftOverlayImage: Image | null = null;

    @field({ decoder: NumberDecoder, version: 332 })
    coverBottomLeftOverlayWidth = 150;

    @field({ decoder: RichText, version: 332 })
    @field(TranslatedRichText.field({ ...NextVersion }))
    footerText = TranslatedRichText.create();

    @field({ decoder: RichText, version: 342 })
    @field(TranslatedRichText.field({ ...NextVersion }))
    shopFooterText = TranslatedRichText.create();

    @field({ decoder: StringDecoder, nullable: true, version: 310 })
    color: string | null = null;

    @field({ decoder: Image, nullable: true, version: 310 })
    horizontalLogoDark: Image | null = null;

    @field({ decoder: Image, nullable: true, version: 310 })
    squareLogoDark: Image | null = null;

    @field({ decoder: Image, nullable: true, version: 310 })
    horizontalLogo: Image | null = null;

    @field({ decoder: Image, nullable: true, version: 310 })
    squareLogo: Image | null = null;

    /**
     * This is not the logo of the platform, but of the corresponding organization (e.g. KSA)
     * Optional. When not set, it will use the squareLogo
     */
    @field({ decoder: Image, nullable: true, version: 384 })
    organizationLogo: Image | null = null;

    @field({ decoder: Image, nullable: true, version: 384 })
    organizationLogoDark: Image | null = null;

    @field({ decoder: Image, nullable: true, version: 348 })
    logoDocuments: Image | null = null;

    @field({ decoder: BooleanDecoder, optional: true, version: 310 })
    expandLogo = false;

    @field({ decoder: PrivacySettings, version: 327 })
    privacy = PrivacySettings.create({});

    @field({
        decoder: new MapDecoder(new EnumDecoder(LoginMethod), LoginMethodConfig),
        version: 361,
    })
    loginMethods: Map<LoginMethod, LoginMethodConfig> = new Map([
        [LoginMethod.Password, LoginMethodConfig.create({})],
    ]);

    @field({ decoder: BooleanDecoder, optional: true, version: 425 })
    onlyAdminCanChangeOrganizationName = false;

    getEmailReplacements(
        platform: { privateConfig: PlatformPrivateConfig | null },
        isPreviewing = false,
    ) {
        const base = [
            Replacement.create({
                token: 'primaryColor',
                value: this.color ? this.color : '#0053ff',
            }),
            Replacement.create({
                token: 'primaryColorContrast',
                value: this.color ? Colors.getContrastColor(this.color) : '#fff',
            }),
        ];

        const fromAddress =
            platform.privateConfig?.emails?.find((e) => e.default) ||
            platform.privateConfig?.emails[0];

        if (fromAddress) {
            base.push(
                Replacement.create({
                    token: 'fromAddress',
                    value: fromAddress.email,
                }),
            );
            base.push(
                Replacement.create({
                    token: 'fromName',
                    value: fromAddress.name ?? this.name,
                }),
            );
        } else {
            base.push(
                Replacement.create({
                    token: 'fromName',
                    value: this.name,
                }),
            );
        }

        if (!isPreviewing) {
            // Add organizationName fallback
            base.push(
                Replacement.create({
                    token: 'organizationName',
                    value: this.name,
                }),
            );
        }

        base.push(
            Replacement.create({
                token: 'platformName',
                value: this.name,
            }),
        );

        base.push(
            Replacement.create({
                token: 'registerUrl',
                value: 'https://' + STAMHOOFD.domains.dashboard,
            }),
        );

        return base;
    }

    getEnabledPlatformMembershipTypes(
        tagIds: string[],
        defaultAgeGroupIds: string[],
    ): PlatformMembershipType[] {
        return this.membershipTypes.filter((type) => type.isEnabled(tagIds, defaultAgeGroupIds));
    }
}

export class Platform extends AutoEncoder {
    /**
     * Empty when it was decoded from data stored before tenants existed.
     */
    @field({ decoder: StringDecoder, version: 413 })
    id: string = '';

    /**
     * The tenant this tenant belongs to. Null for a root tenant.
     *
     * Only the immediate parent, and only its public data: its own parentTenant and privateConfig are
     * always null. Nesting the whole chain would put every ancestor's config on every response, and a
     * child tenant's administrators have no rights on the parent.
     */
    @field({ decoder: Platform, nullable: true, version: 413 })
    parentTenant: Platform | null = null;

    /**
     * The tenant that charges this one for packages, transfer fees, service fees and invoices.
     */
    @field({ decoder: StringDecoder, nullable: true, version: 413 })
    feesTenantId: string | null = null;

    /**
     * Globally unique, shares its namespace with Organization.uri.
     */
    @field({ decoder: StringDecoder, nullable: true, version: 413 })
    uri: string | null = null;

    @field({ decoder: StringDecoder, nullable: true, version: 413 })
    domain: string | null = null;

    /**
     * Null for platforms that support multiple languages: the language of the user or organization is used instead.
     */
    @field({ decoder: new EnumDecoder(Language), nullable: true, version: 414 })
    language: Language | null = null;

    @field({ decoder: PlatformConfig })
    config: PlatformConfig = PlatformConfig.create({});

    @field({ decoder: PlatformPrivateConfig, nullable: true })
    privateConfig: PlatformPrivateConfig | null = null;

    @field({ decoder: RegistrationPeriod })
    period: RegistrationPeriod = RegistrationPeriod.create({});

    /**
     * The organization that represents the platform for collection of platform memberships payments
     */
    @field({ decoder: StringDecoder, nullable: true, version: 324 })
    membershipOrganizationId: string | null = null;

    /**
     * @deprecated
     * This way of caching is discouraged and unstable because it gets overriden easily using deepSet
     */
    periods?: RegistrationPeriod[];

    /**
     * If you don't have permissions, privateConfig will be null, so there won't be any roles either
     */
    getRoles() {
        return this.privateConfig?.roles ?? [];
    }
}
