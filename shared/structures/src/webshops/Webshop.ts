import {
    ArrayDecoder,
    AutoEncoder,
    DateDecoder,
    field,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import { logs } from '@opentelemetry/api';
import { reportException } from '@stamhoofd/common-errors';
import { Formatter } from '@stamhoofd/utility';
import { v4 as uuidv4 } from 'uuid';

import type { DNSRecord } from '../DNSRecord.js';

import { appToUri } from '../AppType.js';
import type { Organization } from '../Organization.js';
import { Category } from './Category.js';
import type { DiscountCode } from './DiscountCode.js';
import { OrderedAmount } from './OrderLimit.js';
import type { SeatingPlan, SeatingPlanCategory } from '../SeatingPlan.js';
import { Product } from './Product.js';
import {
    WebshopMetaData,
    WebshopOrderMode,
    WebshopPrivateMetaData,
    WebshopStatus,
} from './WebshopMetaData.js';

const logger = logs.getLogger('@stamhoofd/structures');

function defaultWebshopDomain(country: string): string {
    const domains = STAMHOOFD.domains.webshop;
    if (!domains) {
        const error = new Error('No webshop domains configured');
        void reportException({
            error,
            boundary: 'shared.webshop.domain',
            logger,
            body: error.message,
        });
        return '';
    }
    return domains[country] ?? domains[''];
}

export class WebshopPreview extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    @field({ decoder: StringDecoder, version: 378 })
    organizationId = '';

    /**
     * Not writeable
     */
    @field({ decoder: StringDecoder, version: 134 })
    uri = '';

    /**
     * Not writeable
     */
    @field({ decoder: StringDecoder, version: 89, field: 'uri' })
    @field({
        decoder: StringDecoder,
        nullable: true,
        version: 134,
        downgrade: function (this: Webshop) {
            return this.legacyUri ?? this.uri;
        },
    })
    legacyUri: string | null = null;

    @field({ decoder: StringDecoder, nullable: true, version: 89 })
    domain: string | null = null;

    @field({ decoder: StringDecoder, nullable: true, version: 89 })
    domainUri: string | null = null;

    @field({ decoder: WebshopMetaData })
    meta = WebshopMetaData.create({});

    @field({ decoder: WebshopPrivateMetaData, version: 62 })
    privateMeta = WebshopPrivateMetaData.create({});

    @field({ decoder: DateDecoder, version: 366 })
    createdAt: Date = new Date();

    get hasSingleTickets() {
        return this.meta.hasSingleTickets;
    }

    get hasTickets() {
        return this.meta.hasTickets;
    }

    getDefaultDomain(organization: { address: { country: string } }): string {
        return defaultWebshopDomain(organization.address.country);
    }

    getDefaultUrl(organization: { address: { country: string } }): string {
        return this.getDefaultDomain(organization) + this.getDefaultSuffix();
    }

    getDomainUrl(): string {
        return this.domain + this.getDomainSuffix();
    }

    getUrl(organization: { address: { country: string } }): string {
        if (this.domain && this.meta.domainActive) {
            return this.getDomainUrl();
        }

        return this.getDefaultUrl(organization);
    }

    getLegacyUrl(organization: Organization): string | null {
        if (!STAMHOOFD.domains.legacyWebshop || this.legacyUri === null) {
            return null;
        }
        return (
            organization.uri +
            '.' +
            STAMHOOFD.domains.legacyWebshop +
            (this.legacyUri ? '/' + this.legacyUri : '')
        );
    }

    getDomainSuffix(): string {
        if (!this.domainUri) {
            return '';
        }
        return '/' + this.domainUri;
    }

    getDefaultSuffix(): string {
        if (!this.uri) {
            return '';
        }
        return '/' + this.uri;
    }

    getUrlSuffix(): string {
        if (this.domain) {
            return this.getDomainSuffix();
        }
        return this.getDefaultSuffix();
    }

    isClosed(margin = 0) {
        if (
            this.meta.status !== WebshopStatus.Open ||
            (this.meta.availableUntil &&
                this.meta.availableUntil.getTime() < new Date().getTime() + margin)
        ) {
            return true;
        }
        return false;
    }

    /**
     * Returns the URL to the webshop management page in the dashboard.
     * For archived webshops, this links to the archive route with the specific webshop slug.
     * For non-archived webshops, this links directly to the webshop detail page.
     */
    getDashboardUrl(organization: { uri: string }): string {
        const base = '/' + appToUri('dashboard') + '/' + organization.uri + '/webshops';
        if (this.meta.status === WebshopStatus.Archived) {
            return base + '/archief/' + Formatter.slug(this.id);
        }
        return base + '/' + Formatter.slug(this.id);
    }
}

export class Webshop extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    @field({ decoder: StringDecoder, version: 378 })
    organizationId = '';

    /**
     * Not writeable
     */
    @field({ decoder: StringDecoder, version: 134 })
    uri = '';

    /**
     * Not writeable
     */
    @field({ decoder: StringDecoder, field: 'uri' })
    @field({
        decoder: StringDecoder,
        nullable: true,
        version: 134,
        downgrade: function (this: Webshop) {
            return this.legacyUri ?? this.uri;
        },
    })
    legacyUri: string | null = null;

    @field({ decoder: StringDecoder, nullable: true })
    domain: string | null = null;

    @field({ decoder: StringDecoder, nullable: true })
    domainUri: string | null = null;

    @field({ decoder: WebshopMetaData })
    meta = WebshopMetaData.create({});

    @field({ decoder: new ArrayDecoder(Product) })
    @field({
        decoder: new ArrayDecoder(Product),
        version: 424,
        // Older clients don't know that a null allowMultiple follows the order mode: send them the result
        downgrade: function (this: Webshop, products: Product[]) {
            return products.map((product) =>
                product.allowMultiple === null
                    ? product.patch({ allowMultiple: this.allowsMultiple(product) })
                    : product,
            );
        },
    })
    products: Product[] = [];

    @field({ decoder: new ArrayDecoder(Category) })
    categories: Category[] = [];

    /**
     * Not writeable, and not returned with the webshop. What the signed in customer already ordered in earlier orders, which
     * counts towards meta.orderLimits.
     */
    @field({ decoder: new ArrayDecoder(OrderedAmount), ...NextVersion })
    orderedAmounts: OrderedAmount[] = [];

    get hasSingleTickets() {
        return this.meta.hasSingleTickets;
    }

    get hasTickets() {
        return this.meta.hasTickets;
    }

    get productsInOrder() {
        if (this.categories.length > 0) {
            return this.categories.flatMap((category) =>
                category.productIds.flatMap((id) => {
                    const product = this.products.find((product) => product.id === id);
                    if (product) {
                        return [product];
                    }
                    return [];
                }),
            );
        }
        return this.products;
    }

    /**
     * Whether we need to show the text 'Free' in webshops (only if we have at least one non-free product)
     */
    get isAllFree() {
        for (const product of this.products) {
            for (const price of product.prices) {
                if (price.price) {
                    return false;
                }
            }

            for (const menu of product.optionMenus) {
                for (const option of menu.options) {
                    if (option.price) {
                        return false;
                    }
                }
            }
        }

        for (const plan of this.meta.seatingPlans) {
            for (const category of plan.categories) {
                if (category.price) {
                    return false;
                }
            }
        }

        if (this.meta.paymentConfiguration.administrationFee.fixed) {
            return false;
        }

        return true;
    }

    get canEnableCart() {
        if (this.products.length === 1 && !this.meta.allowDiscountCodeEntry) {
            const product = this.products[0];
            if (product.isUnique) {
                return false;
            }
        }
        return true;
    }

    get orderMode(): WebshopOrderMode {
        return this.meta.orderMode;
    }

    /**
     * Whether visitors can order several pieces of the same product combination: unless the product has its own (older)
     * setting, not when ordering one at a time
     */
    allowsMultiple(product: Product) {
        return product.allowMultiple ?? this.orderMode !== WebshopOrderMode.Single;
    }

    /**
     * Whether the form of a product asks for an amount
     */
    asksAmount(product: Product, { admin }: { admin: boolean }) {
        return (
            product.maxPerOrder !== 1 &&
            (admin ||
                !this.meta.orderLimits.some(
                    (l) => l.maximum === 1 && l.includes(product.id, this),
                )) &&
            this.allowsMultiple(product)
        );
    }

    /**
     * The other products that can't be in the same order as this product, whichever of both has the setting
     */
    getIncompatibleProducts(product: Product): Product[] {
        return this.products.filter(
            (other) => other.id !== product.id && this.areIncompatible(product, other),
        );
    }

    areIncompatible(product: Product, other: Product) {
        return (
            product.incompatibleProductIds.includes(other.id) ||
            other.incompatibleProductIds.includes(product.id)
        );
    }

    /**
     * The webshop as someone with these codes can use it: the hidden products and the seats they unlock can be ordered.
     * Returns a copy, because the products of this webshop can be the ones of the model that gets saved.
     */
    withUnlocked(discountCodes: DiscountCode[]): this {
        const unlocksProduct = (p: Product) =>
            p.hidden && discountCodes.some((c) => c.unlockedProductIds.includes(p.id));
        const unlocksCategory = (plan: SeatingPlan, category: SeatingPlanCategory) =>
            category.adminOnly &&
            discountCodes.some((c) => c.unlocksSeatCategory(plan.id, category.id));
        const unlocksSeats = (plan: SeatingPlan) =>
            plan.categories.some((c) => unlocksCategory(plan, c));

        const { seatingPlans } = this.meta;
        if (!this.products.some(unlocksProduct) && !seatingPlans.some(unlocksSeats)) {
            return this;
        }

        const webshop = (this as Webshop).patch({}) as this;
        webshop.products = this.products.map((p) =>
            unlocksProduct(p) ? p.patch({ hidden: false }) : p,
        );
        webshop.meta = this.meta.patch({});
        webshop.meta.seatingPlans = seatingPlans.map((plan) => {
            if (!unlocksSeats(plan)) {
                return plan;
            }
            const unlocked = plan.patch({});
            unlocked.categories = plan.categories.map((c) =>
                unlocksCategory(plan, c) ? c.patch({ adminOnly: false }) : c,
            );
            return unlocked;
        });
        return webshop;
    }

    get shouldEnableCart() {
        return this.orderMode === WebshopOrderMode.Cart;
    }

    get hasCustomDomain(): boolean {
        return !!this.domain && this.meta.domainActive;
    }

    getDefaultDomain(organization: { address: { country: string } }): string {
        return defaultWebshopDomain(organization.address.country);
    }

    getDefaultUrl(organization: { address: { country: string } }): string {
        return this.getDefaultDomain(organization) + this.getDefaultSuffix();
    }

    getDomainUrl(): string {
        return this.domain + this.getDomainSuffix();
    }

    getUrl(organization: { address: { country: string } }): string {
        if (this.hasCustomDomain) {
            return this.getDomainUrl();
        }

        return this.getDefaultUrl(organization);
    }

    getLegacyUrl(organization: Organization): string | null {
        if (!STAMHOOFD.domains.legacyWebshop || this.legacyUri === null) {
            return null;
        }
        return (
            organization.uri +
            '.' +
            STAMHOOFD.domains.legacyWebshop +
            (this.legacyUri ? '/' + this.legacyUri : '')
        );
    }

    getDomainSuffix(): string {
        if (!this.domainUri) {
            return '';
        }
        return '/' + this.domainUri;
    }

    getDefaultSuffix(): string {
        if (!this.uri) {
            return '';
        }
        return '/' + this.uri;
    }

    getUrlSuffix(): string {
        if (this.domain) {
            return this.getDomainSuffix();
        }
        return this.getDefaultSuffix();
    }

    buildDNSRecords(): DNSRecord[] {
        if (!this.domain) {
            return [];
        }
        return WebshopPrivateMetaData.buildDNSRecords(this.domain);
    }

    isClosed(margin = 0) {
        if (
            this.meta.status !== WebshopStatus.Open ||
            (this.meta.availableUntil &&
                this.meta.availableUntil.getTime() < new Date().getTime() + margin) ||
            this.opensInTheFuture()
        ) {
            return true;
        }
        return false;
    }

    opensInTheFuture() {
        if (this.meta.status !== WebshopStatus.Open) {
            return false;
        }
        if (this.meta.openAt && this.meta.openAt.getTime() > new Date().getTime()) {
            return true;
        }
        return false;
    }

    clearStock() {
        for (const product of this.products) {
            product.clearStock();
        }

        for (const method of this.meta.checkoutMethods) {
            method.clearStock();
        }
    }
}

export class PrivateWebshop extends Webshop {
    @field({ decoder: WebshopPrivateMetaData })
    privateMeta = WebshopPrivateMetaData.create({});
}
