import type { PartialWithoutMethods } from '@stamhoofd/common-encoding';
import {
    ArrayDecoder,
    AutoEncoder,
    field,
    IntegerDecoder,
    MapDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import { isSimpleError, isSimpleErrors, SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import { DataValidator, Formatter } from '@stamhoofd/utility';
import { v4 as uuidv4 } from 'uuid';

import type { StamhoofdFilter } from '@stamhoofd/common-filters/StamhoofdFilter';
import type { ObjectWithRecords, PatchAnswers } from '../members/ObjectWithRecords.js';
import type { RecordAnswer } from '../members/records/RecordAnswer.js';
import { RecordAnswerMapDecoder } from '../members/records/RecordAnswer.js';
import { RecordCategory } from '../members/records/RecordCategory.js';
import type { RecordSettings } from '../members/records/RecordSettings.js';
import { CartReservedSeat, ReservedSeat } from '../SeatingPlan.js';
import type { Cart } from './Cart.js';
import { Customer } from './Customer.js';
import { CustomerFieldRequirement } from './CustomerFieldRequirement.js';
import type { CustomerFieldKey } from './CustomerSettings.js';
import { customerFieldKeys } from './CustomerSettings.js';
import type { StockDefinition } from './CartStockHelper.js';
import { CartStockHelper } from './CartStockHelper.js';
import { ProductDiscountSettings } from './Discount.js';
import { Option, OptionMenu, Product, ProductPrice, ProductType } from './Product.js';
import type { Webshop, WebshopPreview } from './Webshop.js';
import { WebshopFieldAnswer } from './WebshopField.js';
import { UitpasNumberAndPrice } from './UitpasNumberAndPrice.js';
import { upgradePriceFrom2To4DecimalPlaces } from '../upgradePriceFrom2To4DecimalPlaces.js';

export class CartItemPrice extends AutoEncoder {
    @field({ decoder: IntegerDecoder })
    @field({ ...upgradePriceFrom2To4DecimalPlaces })
    price = 0;

    @field({ decoder: IntegerDecoder })
    @field({ ...upgradePriceFrom2To4DecimalPlaces })
    fixedDiscount = 0;

    @field({ decoder: IntegerDecoder })
    percentageDiscount = 0;

    get discountedPrice() {
        let price = this.price;
        price = Math.min(
            price,
            Math.max(
                0,
                100 * Math.round((price * (10000 - this.percentageDiscount)) / 10000_00), // Round up to 1 cent, not smaller
            ),
        ); // Min is required to support negative prices: prices should never increase after applyign discounts
        price = Math.min(price, Math.max(0, price - this.fixedDiscount)); // Min is required to support negative prices: prices should never increase after applyign discounts
        return price;
    }
}

export class CartItemOption extends AutoEncoder {
    @field({ decoder: Option })
    option: Option;

    @field({ decoder: OptionMenu })
    optionMenu: OptionMenu;
}

export class CartItem extends AutoEncoder implements ObjectWithRecords {
    @field({
        decoder: StringDecoder,
        defaultValue: () => uuidv4(),
        version: 106,
        upgrade: function (this: CartItem) {
            // Warning: this id will always be too long for storage in a normal database record.
            // But that is not a problem, since only new orders will use tickets that need this field
            return this.code;
        },
    })
    id: string;

    @field({ decoder: Product })
    product: Product;

    @field({ decoder: ProductPrice })
    productPrice: ProductPrice;

    @field({ decoder: new ArrayDecoder(CartItemOption) })
    options: CartItemOption[] = [];

    @field({ decoder: new ArrayDecoder(WebshopFieldAnswer), version: 94 })
    fieldAnswers: WebshopFieldAnswer[] = [];

    @field({ decoder: new ArrayDecoder(CartReservedSeat), version: 212 })
    seats: CartReservedSeat[] = [];

    @field({ decoder: IntegerDecoder })
    amount = 1;

    /**
     * Discounts that are actually applied
     */
    @field({ decoder: new ArrayDecoder(ProductDiscountSettings), version: 237, optional: true })
    discounts: ProductDiscountSettings[] = [];

    /**
     * When an order is correctly placed, we store the reserved amount in the stock here.
     * We need this to check the stock changes when an order is edited after placement.
     */
    @field({ decoder: IntegerDecoder, version: 115 })
    reservedAmount = 0;

    /**
     * Holds a list of what we reserved a stock for (which produce prices and which options specifically so we don't reserve the same thing multiple times or revert when it wasn't reserved earlier)
     */
    @field({ decoder: new MapDecoder(StringDecoder, IntegerDecoder), version: 224 })
    reservedOptions = new Map<string, number>();

    /**
     * Holds a list of what we reserved a stock for (which produce prices and which options specifically so we don't reserve the same thing multiple times or revert when it wasn't reserved earlier)
     */
    @field({ decoder: new MapDecoder(StringDecoder, IntegerDecoder), version: 224 })
    reservedPrices = new Map<string, number>();

    /**
     * When the seats are successfully reserved, we store them here
     * This makes editing seats possible because we know we can still use these seats even if they are blocked normally
     */
    @field({ decoder: new ArrayDecoder(CartReservedSeat), version: 213 })
    reservedSeats: CartReservedSeat[] = [];

    /**
     * @deprecated
     * Saved unitPrice (migration needed)
     */
    @field({ decoder: IntegerDecoder, nullable: true, version: 107 })
    @field({ ...upgradePriceFrom2To4DecimalPlaces, nullable: true })
    unitPrice: number | null = null;

    /**
     * Detailed list of prices
     */
    @field({
        decoder: new ArrayDecoder(CartItemPrice),
        version: 236,
        upgrade: function (this: CartItem) {
            const prices: CartItemPrice[] = [];

            const unitPrice = this.unitPrice ?? 0;
            for (const seat of this.seats) {
                const seatPrice = unitPrice + seat.price;

                prices.push(
                    CartItemPrice.create({
                        price: seatPrice * 100,
                    }),
                );
            }

            // Others (non seats)
            const remaining = this.amount - this.seats.length;
            if (remaining > 0) {
                for (let index = 0; index < remaining; index++) {
                    prices.push(
                        CartItemPrice.create({
                            price: unitPrice * 100,
                        }),
                    );
                }
            }
            return prices;
        },
    })
    calculatedPrices: CartItemPrice[] = [];

    /**
     * In case this product is a UiTPAS social tarrif,
     * we hold a list of UiTPAS numbers (length is equal to amount)
     * and the price of the social tarrif for this uitpas number.
     *
     * In case this is not a UiTPAS social tarrif, this will be an empty array.
     */
    @field({ decoder: new ArrayDecoder(UitpasNumberAndPrice), version: 377 })
    uitpasNumbers: UitpasNumberAndPrice[] = [];

    /**
     * Only set when `product.enableCustomer`. Such items always have amount 1.
     */
    @field({ decoder: Customer, nullable: true, version: 425 })
    customer: Customer | null = null;

    /**
     * Answers for `product.customerSettings.recordCategory`
     */
    @field({ decoder: RecordAnswerMapDecoder, version: 425 })
    recordAnswers: Map<string, RecordAnswer> = new Map();

    /**
     * Show an error in the cart for recovery
     */
    cartError: SimpleError | SimpleErrors | null = null;

    isRecordEnabled(_record: RecordSettings): boolean {
        return true;
    }

    getRecordAnswers(): Map<string, RecordAnswer> {
        return this.recordAnswers;
    }

    patchRecordAnswers(patch: PatchAnswers): this {
        return (this as CartItem).patch({
            recordAnswers: patch,
        }) as this;
    }

    /**
     * Product record categories have no filters
     */
    doesMatchFilter(_filter: StamhoofdFilter): boolean {
        return true;
    }

    /**
     * @deprecated
     */
    get price() {
        return this.unitPrice ? this.unitPrice * this.amount : null;
    }

    getReservedAmountPrice(priceId: string) {
        return this.reservedPrices.get(priceId) || 0;
    }

    getReservedAmountOption(optionId: string) {
        return this.reservedOptions.get(optionId) || 0;
    }

    static createDefault(
        product: Product,
        cart: Cart,
        webshop: Webshop,
        data: { admin: boolean },
    ): CartItem {
        // Return the first that still has stock or the first if none has stock
        const options: CartItemOption[] = [];

        // Fill in all default options here
        for (const optionMenu of product.optionMenus) {
            if (optionMenu.multipleChoice) {
                continue;
            }
            if (!optionMenu.autoSelectFirst) {
                continue;
            }

            let cartItemOption: CartItemOption | null = null;

            // Add first option with remaining stock
            for (const option of optionMenu.options) {
                const stock = CartStockHelper.getOptionStock({
                    product,
                    option,
                    oldItem: null,
                    cart,
                    webshop,
                    admin: data.admin,
                });
                if (!stock || stock.remaining === null || stock.remaining > 0) {
                    cartItemOption = CartItemOption.create({
                        option,
                        optionMenu,
                    });
                    break;
                }
            }

            // Add (default if no stock for all)
            options.push(
                cartItemOption ??
                    CartItemOption.create({
                        option: optionMenu.options[0],
                        optionMenu,
                    }),
            );
        }

        const prices = product.filteredPrices(data);
        let chosenPrice: ProductPrice | null = null;

        for (const productPrice of prices) {
            const stock = CartStockHelper.getPriceStock({
                product,
                productPrice,
                oldItem: null,
                cart,
                webshop,
                admin: data.admin,
            });

            if (!stock || stock.remaining === null || stock.remaining > 0) {
                chosenPrice = productPrice;
                break;
            }
        }

        // Default
        // Clone the price: the cart item owns its own instance, so a custom price never mutates the webshop structure
        return CartItem.create({
            product: CartItem.getProductSnapshot(product, webshop),
            productPrice: (chosenPrice ?? product.filteredPrices(data)[0]).clone(),
            options,
        });
    }

    /**
     * The product as the cart item stores it. A null allowMultiple follows the order mode of the webshop, but cart
     * items and orders are shown without the webshop (e.g. in the order email), so the snapshot stores the result.
     */
    static getProductSnapshot(product: Product, webshop: Webshop): Product {
        if (product.allowMultiple !== null) {
            return product;
        }
        return product.patch({ allowMultiple: webshop.allowsMultiple(product) });
    }

    static create<T extends typeof AutoEncoder>(
        this: T,
        object: PartialWithoutMethods<CartItem>,
    ): InstanceType<T> {
        const c = super.create(object) as CartItem;

        // Fill in all default options here
        for (const optionMenu of c.product.optionMenus) {
            if (optionMenu.multipleChoice) {
                continue;
            }

            if (!optionMenu.autoSelectFirst) {
                continue;
            }

            if (c.options.find((o) => o.optionMenu.id === optionMenu.id)) {
                continue;
            }

            c.options.push(
                CartItemOption.create({
                    option: optionMenu.options[0],
                    optionMenu: optionMenu,
                }),
            );
        }

        return c as InstanceType<T>;
    }

    /**
     * Unique identifier to check if two cart items are the same
     */
    get code(): string {
        return (
            this.codeWithoutFields +
            '.' +
            this.fieldAnswers.map((a) => a.field.id + '-' + Formatter.slug(a.answer)).join('.')
        );
    }

    get codeWithoutFields(): string {
        // A chosen custom price is part of the identity: only items with the same price may merge in the cart
        const customPrice = this.productPrice.allowCustomPrice ? '.' + this.productPrice.price : '';
        return (
            this.product.id +
            '.' +
            this.productPrice.id +
            customPrice +
            '.' +
            this.options.map((o) => o.option.id).join('.')
        );
    }

    /**
     * Return total amount of same product in the given cart. Always includes the current item, even when it isn't in the cart. Doesn't count it twice
     */
    getTotalAmount(cart: Cart) {
        return (
            cart.items.reduce((c, item) => {
                if (item.product.id !== this.product.id) {
                    return c;
                }

                if (item.id === this.id) {
                    return c;
                }
                return c + item.amount;
            }, 0) + this.amount
        );
    }

    /**
     * Note: this resets any discounts that are applied to the cart item
     */
    calculatePrices(cart: Cart) {
        const prices: CartItemPrice[] = [];
        const unitPrice = this.calculateUnitPrice(cart);
        for (let i = 0; i < this.amount; i++) {
            if (this.product.uitpasEvent && this.productPrice.reducesExtraCosts) {
                // Already includes the options and seat
                prices.push(CartItemPrice.create({ price: this.getExpectedUitpasTariff(i) }));
                continue;
            }

            const uitpasTariff = this.getUitpasTariff(i);
            let p: number;
            if (uitpasTariff !== null) {
                p = this.calculateOptionsPrice(cart, uitpasTariff);
            } else {
                p = unitPrice;
            }
            if (this.productPrice.includesExtraCosts) {
                prices.push(
                    CartItemPrice.create({
                        price: p,
                    }),
                );
            } else if (this.product.seatingPlanId && i < this.seats.length) {
                // Seat data on a cart item only affects pricing when the product has a seating plan.
                const seatPrice = p + this.getExtraCost(this.seats[i].price);

                prices.push(
                    CartItemPrice.create({
                        price: seatPrice,
                    }),
                );
            } else {
                // Others (non seats)
                prices.push(
                    CartItemPrice.create({
                        price: p,
                    }),
                );
            }
        }
        this.calculatedPrices = prices;
    }

    /**
     * What this item pays for an option or seat with the given extra price.
     *
     * With a UiTPAS event this is an estimate, until UiTPAS calculated the tariff of the full price.
     */
    getExtraCost(price: number): number {
        if (this.productPrice.includesExtraCosts) {
            return 0;
        }
        if (!this.productPrice.reducesExtraCosts) {
            return price;
        }
        if (!this.product.uitpasEvent) {
            const percentage = 100_00 - this.productPrice.uitpasExtraCostsDiscount;
            return 100 * Math.round((price * percentage) / 100_00_00);
        }
        const getCost = (index: number | null) =>
            100 * Math.round((price * this.getUitpasShare(index)) / 100);
        const costs = Formatter.uniqueArray(this.uitpasNumbers.map((_, index) => getCost(index)));
        return costs.length === 1 ? costs[0] : getCost(null);
    }

    /**
     * The part of the regular price that is paid with the social tariff: of the UiTPAS number at this index if UiTPAS
     * already calculated a tariff for it, otherwise of the social tariff in general.
     */
    private getUitpasShare(index: number | null): number {
        const uitpasNumber = index === null ? undefined : this.uitpasNumbers[index];
        if (uitpasNumber?.regularPrice) {
            return uitpasNumber.price / uitpasNumber.regularPrice;
        }
        const basePrice = this.uitpasBaseProductPrice?.price;
        return basePrice ? this.productPrice.price / basePrice : 1;
    }

    get uitpasBaseProductPrice(): ProductPrice | null {
        return (
            this.product.prices.find((p) => p.id === this.productPrice.uitpasBaseProductPriceId) ??
            null
        );
    }

    /**
     * The price without social tariff that the UiTPAS number at this index gets a reduction on.
     */
    getUitpasRegularPrice(index: number): number | null {
        const basePrice = this.uitpasBaseProductPrice;
        if (!basePrice) {
            return null;
        }
        if (!this.productPrice.reducesExtraCosts) {
            return basePrice.price;
        }

        let price = basePrice.price;
        for (const option of this.options) {
            price += option.option.price;
        }
        if (this.product.seatingPlanId && index < this.seats.length) {
            price += this.seats[index].price;
        }
        return Math.max(0, price);
    }

    /**
     * The tariff UiTPAS calculated for the number at this index. Null without a UiTPAS event, or when it was calculated
     * for a different price: the options, seat or settings of the product can change afterwards.
     */
    getUitpasTariff(index: number): number | null {
        if (!this.product.uitpasEvent || index >= this.uitpasNumbers.length) {
            return null;
        }
        const { uitpasNumber, price, regularPrice } = this.uitpasNumbers[index];
        if (uitpasNumber === '') {
            return null;
        }
        const calculatedFor = regularPrice ?? this.uitpasBaseProductPrice?.price ?? null;
        return calculatedFor === this.getUitpasRegularPrice(index) ? price : null;
    }

    /**
     * The part of the tariff that is for the ticket itself, without options and seat. Null as long as UiTPAS didn't
     * calculate a tariff for the number at this index.
     */
    getUitpasBaseTariff(index: number): number | null {
        const basePrice = this.uitpasBaseProductPrice?.price;
        if (!this.productPrice.reducesExtraCosts || !basePrice) {
            return this.getUitpasTariff(index);
        }
        if (!this.product.uitpasEvent || !this.uitpasNumbers[index]?.regularPrice) {
            return null;
        }
        return 100 * Math.round((basePrice * this.getUitpasShare(index)) / 100);
    }

    /**
     * Change a UiTPAS number. The tariff of the previous number doesn't count for the new one.
     */
    setUitpasNumber(index: number, uitpasNumber: string) {
        const current = this.uitpasNumbers[index];
        if (current.uitpasNumber === uitpasNumber) {
            return;
        }
        current.uitpasNumber = uitpasNumber;
        current.price = this.productPrice.price;
        current.regularPrice = null;
        current.uitpasTariffId = null;
    }

    /**
     * The tariff UiTPAS calculated for the number at this index, or an estimate as long as that is not known.
     */
    getExpectedUitpasTariff(index: number): number {
        const tariff = this.getUitpasTariff(index);
        if (tariff !== null) {
            return tariff;
        }
        const regularPrice = this.getUitpasRegularPrice(index);
        if (!this.productPrice.reducesExtraCosts || regularPrice === null) {
            return this.productPrice.price;
        }
        return 100 * Math.round((regularPrice * this.getUitpasShare(index)) / 100);
    }

    private calculateUnitPrice(cart: Cart): number {
        const amount = this.getTotalAmount(cart);
        let price = this.productPrice.price;
        if (
            this.product.uitpasEvent &&
            this.productPrice.reducesExtraCosts &&
            this.uitpasBaseProductPrice
        ) {
            price = this.getExtraCost(this.uitpasBaseProductPrice.price);
        }

        if (
            this.productPrice.discountPrice !== null &&
            this.productPrice.uitpasBaseProductPriceId === null &&
            amount >= this.productPrice.discountAmount
        ) {
            price = this.productPrice.discountPrice;
        }
        this.unitPrice = this.calculateOptionsPrice(cart, price);
        return this.unitPrice;
    }

    calculateOptionsPrice(cart: Cart, priceBeforeOptions: number): number {
        if (this.productPrice.includesExtraCosts) {
            return priceBeforeOptions;
        }

        let price = priceBeforeOptions;
        for (const option of this.options) {
            price += this.getExtraCost(option.option.price);
        }
        if (this.productPrice.price >= 0) {
            price = Math.max(0, price);
        } // Allow negative
        return price;
    }

    /**
     * @deprecated
     * Use this method if you need temporary prices in case it is not yet calculated
     */
    getUnitPrice(cart: Cart): number {
        if (this.unitPrice) {
            return this.unitPrice;
        }
        return this.calculateUnitPrice(cart);
    }

    getPriceWithDiscounts(): number {
        return this.calculatedPrices.reduce((a, b) => a + b.discountedPrice, 0);
    }

    getPriceWithoutDiscounts() {
        return this.calculatedPrices.reduce((a, b) => a + b.price, 0);
    }

    /**
     * @deprecated: use other systems
     * Prices that are only applicable to some amount, but not all (e.g. seat extra prices)
     */
    getPartialExtraPrice(cart: Cart) {
        const unitPrice = this.getUnitPrice(cart);
        const expectedPrice = unitPrice * this.amount;
        const actualPrice = this.getPriceWithoutDiscounts();
        return actualPrice - expectedPrice;
    }

    /**
     * @deprecated use getPriceWithDiscounts instead for clarity
     */
    getPrice(): number {
        return this.getPriceWithDiscounts();
    }

    private getUnitPriceCombinationsWithoutDiscount() {
        const priceCombinations = new Map<number, number>();
        for (const calculatedPrice of this.calculatedPrices) {
            const price = calculatedPrice.price;
            priceCombinations.set(price, (priceCombinations.get(price) || 0) + 1);
        }

        return priceCombinations;
    }

    private getUnitPriceCombinationsWithDiscount() {
        const priceCombinations = new Map<number, number>();
        for (const calculatedPrice of this.calculatedPrices) {
            const price = calculatedPrice.discountedPrice;
            priceCombinations.set(price, (priceCombinations.get(price) || 0) + 1);
        }

        return priceCombinations;
    }

    get formattedAmount(): string | null {
        if (this.product.allowMultiple === false) {
            return '';
        }
        return Formatter.integer(this.amount);
    }

    /**
     * Without discounts
     */
    getFormattedPriceWithoutDiscount() {
        // Group by seats
        const priceCombinations = this.getUnitPriceCombinationsWithoutDiscount();
        return this.priceCombinationToString(priceCombinations);
    }

    getFormattedPriceWithDiscount(): string | null {
        const price = this.getPriceWithDiscounts();
        if (price === this.getPriceWithoutDiscounts()) {
            return null;
        }

        const priceCombinations = this.getUnitPriceCombinationsWithDiscount();
        return this.priceCombinationToString(priceCombinations);
    }

    getDiffName() {
        return this.product.name;
    }

    getDiffValue() {
        return this.formattedAmount + 'x ' + this.getDescription({ maskUitpasNumbers: true });
    }

    private priceCombinationToString(priceCombinations: Map<number, number>) {
        // Sort by price
        const sorted = [...priceCombinations.entries()]
            .map(([price, amount]) => ({ price, amount }))
            .sort((a, b) => b.price - a.price);

        // Format
        const parts: string[] = [];
        for (const { price, amount } of sorted) {
            if (parts.length > 0 || price < 0) {
                if (price >= 0) {
                    parts.push('+');
                } else {
                    parts.push('-');
                }
            }

            if (this.product.allowMultiple === false && amount === 1) {
                parts.push(Formatter.price(Math.abs(price)));
                continue;
            }

            if (price === 0) {
                if (sorted.length === 1) {
                    parts.push($t('%1Mn'));
                } else {
                    parts.push(amount + ' ' + $t('%s8'));
                }
            } else {
                if (sorted.length === 1 || amount === 1) {
                    if (amount > 1) {
                        parts.push(Formatter.price(Math.abs(price)) + ' ' + $t('%s9'));
                    } else {
                        parts.push(Formatter.price(Math.abs(price)));
                    }
                } else {
                    parts.push(amount + ' × ' + Formatter.price(Math.abs(price)));
                }
            }
        }

        return parts.join(' ');
    }

    /**
     * Used for statistics
     */
    get descriptionWithoutFields(): string {
        const descriptions: string[] = [];

        if (this.product.prices.length > 1) {
            descriptions.push(this.productPrice.name);
        }
        for (const option of this.options) {
            descriptions.push(option.option.name);
        }

        if (
            (this.product.type === ProductType.Ticket ||
                this.product.type === ProductType.Voucher) &&
            this.product.dateRange
        ) {
            descriptions.unshift(
                Formatter.capitalizeFirstLetter(this.product.dateRange.toString()),
            );
        }

        return descriptions.filter((d) => !!d).join('\n');
    }

    /**
     * The answers of the participant to show on the ticket, e.g. to check them at the entrance without scanning. Follows the
     * current questions of the webshop, so an answer also disappears from sold tickets when its question becomes sensitive.
     * Without the products of the webshop (null or a preview), it uses the questions from when the ticket was ordered.
     */
    getTicketAnswers(
        webshop: Webshop | WebshopPreview | null,
    ): { id: string; name: string; value: string }[] {
        const products = webshop && 'products' in webshop ? webshop.products : [];
        const product = products.find((p) => p.id === this.product.id) ?? this.product;
        return product.ticketRecords.flatMap((record) => {
            const answer = this.recordAnswers.get(record.id);
            // Also not when the question was only sensitive at the time it was answered
            if (!answer || answer.isEmpty || answer.settings.sensitive) {
                return [];
            }
            return [{ id: record.id, name: record.name.toString(), value: answer.stringValue }];
        });
    }

    get descriptionWithoutDate(): string {
        const descriptions: string[] = [];

        if (this.customer) {
            descriptions.push(this.customer.name);
        }

        if (this.product.prices.length > 1) {
            descriptions.push(this.productPrice.name);
        }
        for (const option of this.options) {
            descriptions.push(option.option.name);
        }

        for (const a of this.fieldAnswers) {
            if (!a.answer) {
                continue;
            }
            descriptions.push(a.field.name + ': ' + a.answer);
        }
        return descriptions.filter((d) => !!d).join('\n');
    }

    get description(): string {
        return this.getDescription();
    }

    /**
     * @param options.maskUitpasNumbers Only keep the last digits of the UiTPAS numbers, for texts that are kept longer than
     * the order itself, such as audit logs
     */
    private getDescription({ maskUitpasNumbers = false } = {}): string {
        const descriptions: string[] = [this.descriptionWithoutDate];
        const formatUitpasNumber = ({ uitpasNumber }: UitpasNumberAndPrice) =>
            maskUitpasNumbers
                ? '•••' + uitpasNumber.slice(-3)
                : DataValidator.formatUitpasNumber(uitpasNumber);

        if (
            (this.product.type === ProductType.Ticket ||
                this.product.type === ProductType.Voucher) &&
            this.product.dateRange
        ) {
            descriptions.unshift(
                Formatter.capitalizeFirstLetter(this.product.dateRange.toString()),
            );
        }

        if (this.seats.length) {
            descriptions.push(
                (this.seats.length === 1 ? $t('%sA') : $t('%sB')) +
                    ': ' +
                    this.seats
                        .slice()
                        .sort(ReservedSeat.sort)
                        .map((s) => s.getShortName(this.product))
                        .join(', '),
            );
        }

        if (this.uitpasNumbers.length) {
            if (this.uitpasNumbers.length === 1) {
                descriptions.push($t('%wF') + ': ' + formatUitpasNumber(this.uitpasNumbers[0]));
            } else {
                descriptions.push(
                    $t('%1B4') + ': ' + this.uitpasNumbers.map(formatUitpasNumber).join(', '),
                );
            }
        }
        return descriptions.filter((d) => !!d).join('\n');
    }

    /**
     * validate = false only syncs the answers with the product fields, without requiring them
     */
    validateAnswers(validate = true) {
        const newAnswers: WebshopFieldAnswer[] = [];
        for (const field of this.product.customFields) {
            const answer = this.fieldAnswers.find((a) => a.field.id === field.id);

            try {
                if (!answer) {
                    const a = WebshopFieldAnswer.create({ field, answer: '' });
                    if (validate) {
                        a.validate();
                    }
                    newAnswers.push(a);
                } else {
                    answer.field = field;
                    if (validate) {
                        answer.validate();
                    }
                    newAnswers.push(answer);
                }
            } catch (e) {
                if (isSimpleError(e) || isSimpleErrors(e)) {
                    e.addNamespace('fieldAnswers.' + field.id);
                }
                throw e;
            }
        }
        this.fieldAnswers = newAnswers;
    }

    /**
     * Update self to the newest available data, and throw error if something failed (only after refreshing other ones)
     * requireDetails = false: don't require option menus and custom fields yet (bulk checkout before the details step)
     */
    refresh(webshop: Webshop, { requireDetails = true }: { requireDetails?: boolean } = {}) {
        const errors = new SimpleErrors();
        const product = webshop.products.find((p) => p.id === this.product.id);
        if (!product) {
            errors.addError(
                new SimpleError({
                    code: 'product_unavailable',
                    message: 'Product unavailable',
                    human: $t('%sC', { product: this.product.name }),
                }),
            );
        } else {
            this.product = CartItem.getProductSnapshot(product, webshop);
            const productPrice = product.prices.find((p) => p.id === this.productPrice.id);
            if (!productPrice) {
                if (
                    (this.productPrice.name.length === 0 || this.product.prices.length <= 1) &&
                    product.prices.length > 1
                ) {
                    errors.addError(
                        new SimpleError({
                            code: 'product_price_unavailable',
                            message: 'Product price unavailable',
                            human: $t('%sD', { product: this.product.name }),
                        }),
                    );
                } else {
                    errors.addError(
                        new SimpleError({
                            code: 'product_price_unavailable',
                            message: 'Product price unavailable',
                            human: $t('%sE', {
                                price: this.productPrice.name,
                                product: this.product.name,
                            }),
                        }),
                    );
                }
            } else {
                // Only set product if we did find our product price
                const savedPrice = this.productPrice.price;
                this.productPrice = productPrice.clone();

                if (productPrice.allowCustomPrice) {
                    // Keep the price the customer chose: rounded to whole cents and clamped to the allowed bounds
                    const customPrice = Math.round(savedPrice / 100) * 100;
                    this.productPrice.price = Math.min(
                        Math.max(customPrice, ProductPrice.customPriceMinimum),
                        ProductPrice.customPriceMaximum,
                    );
                }
            }

            // Check all options
            const remainingMenus = this.product.optionMenus.slice();
            // By menu: a copied menu has options with the same ids
            const usedOptions = new Map<string, Set<string>>();

            for (const o of this.options) {
                const index = remainingMenus.findIndex((m) => m.id === o.optionMenu.id);
                if (index === -1) {
                    // Check if it has a multiple choice one
                    errors.addError(
                        new SimpleError({
                            code: 'option_menu_unavailable',
                            message: 'Option menu unavailable',
                            human: $t('%sF', { product: this.product.name }),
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
                const usedInMenu = usedOptions.get(menu.id) ?? new Set();
                usedOptions.set(menu.id, usedInMenu);

                // An option can be chosen only once, also in a multiple choice menu
                if (!option || usedInMenu.has(option.id)) {
                    errors.addError(
                        new SimpleError({
                            code: 'option_unavailable',
                            message: 'Option unavailable',
                            human: $t('%sF', { product: this.product.name }),
                        }),
                    );
                    continue;
                }

                usedInMenu.add(option.id);

                // Update to latest data
                o.optionMenu = menu;
                o.option = option;
            }

            if (requireDetails && remainingMenus.filter((m) => !m.multipleChoice).length > 0) {
                for (const remaining of remainingMenus) {
                    errors.addError(
                        new SimpleError({
                            code: 'missing_menu',
                            message: 'Missing menu',
                            human: $t('%1B8', { option_menu_name: remaining.name }),
                            field: 'optionMenus.' + remaining.id,
                            meta: { recoverable: true },
                        }),
                    );
                }
            }
        }

        try {
            this.validateAnswers(requireDetails);
        } catch (e) {
            if (isSimpleError(e) || isSimpleErrors(e)) {
                errors.addError(e);
            } else {
                throw e;
            }
        }

        errors.throwIfNotEmpty();
    }

    getFixedStockDefinitions(
        oldItem: CartItem | null | undefined,
        cart: Cart,
        webshop: Webshop,
        admin: boolean,
    ): StockDefinition[] {
        return CartStockHelper.getFixedStockDefinitions({
            oldItem,
            cart,
            product: this.product,
            webshop,
            admin,
            amount: this.amount,
        });
    }

    /**
     * Return all the stock definitions for this cart item with the currently selected options
     * = calculate how much you can order with these options
     */
    getAvailableStock(
        oldItem: CartItem | null | undefined,
        cart: Cart,
        webshop: Webshop,
        admin: boolean,
    ): StockDefinition[] {
        return CartStockHelper.getAvailableStock({
            oldItem,
            cart,
            product: this.product,
            webshop,
            admin,
            amount: this.amount,
            productPrice: this.productPrice,
            options: this.options,
        });
    }

    getMaximumRemaining(
        oldItem: CartItem | null | undefined,
        cart: Cart,
        webshop: Webshop,
        admin: boolean,
    ) {
        return CartStockHelper.getRemaining(this.getAvailableStock(oldItem, cart, webshop, admin));
    }

    validateUitpasNumbers() {
        if (!this.productPrice.uitpasBaseProductPriceId) {
            if (this.uitpasNumbers.length > 0) {
                throw new SimpleError({
                    code: 'uitpas_numbers_not_allowed',
                    message: 'UiTPAS numbers not allowed for this product',
                    human: $t('%1DV'),
                    field: 'cart.items.uitpasNumbers',
                });
            }
            return;
        }
        const uitpasNumbers = this.uitpasNumbers.map((p) => p.uitpasNumber);

        uitpasNumbers.forEach((num, i) => {
            if (num === '') {
                throw new SimpleError({
                    code: 'empty_uitpas_number',
                    message: 'Empty uitpas number',
                    human: $t('%1DW'),
                    field: 'uitpasNumbers.' + i.toString(),
                });
            }
        });

        const errors = uitpasNumbers
            .map((num, i) => ({ num, i }))
            .filter(({ num }) => !DataValidator.isUitpasNumberValid(num))
            .map(
                ({ i }) =>
                    new SimpleError({
                        code: 'invalid_uitpas_number',
                        message: 'Invalid uitpas number',
                        human: $t('%1DX'),
                        field: 'uitpasNumbers.' + i.toString(),
                    }),
            );
        if (errors.length > 0) {
            throw new SimpleErrors(...errors);
        }

        // verify the amount of UiTPAS numbers
        if (uitpasNumbers.length !== this.amount) {
            throw new SimpleError({
                code: 'amount_of_uitpas_numbers_mismatch',
                message:
                    'The number of UiTPAS numbers and items with UiTPAS social tariff does not match',
                human: $t('%186'),
                field: 'cart.items.uitpasNumbers',
            });
        }

        // verify the UiTPAS numbers are unique (within the item)
        if (uitpasNumbers.length !== Formatter.uniqueArray(uitpasNumbers).length) {
            throw new SimpleError({
                code: 'duplicate_uitpas_numbers',
                message: 'Duplicate uitpas numbers used',
                human: $t('%187'),
                field: 'cart.items.uitpasNumbers',
            });
        }
    }

    /**
     * Customer fields that were collected for this item's participant. An optional field that was left empty doesn't count.
     */
    get collectedCustomerFields(): CustomerFieldKey[] {
        const customer = this.customer;
        if (!customer || !this.product.enableCustomer) {
            return [];
        }
        const settings = this.product.resolvedCustomerSettings;
        return customerFieldKeys.filter(
            (key) =>
                settings[key] === CustomerFieldRequirement.Required ||
                (settings[key] === CustomerFieldRequirement.Optional && customer.hasValue(key)),
        );
    }

    /**
     * One person per cart item: forces amount 1 and validates the customer and the product's record category (admins can keep older items as they are)
     */
    validateCustomer(admin: boolean) {
        if (!this.product.enableCustomer) {
            this.customer = null;
            this.recordAnswers = new Map();
            return;
        }

        // Orders from before details were collected per item can hold several pieces without a participant: an admin keeps those as they are
        if (!admin) {
            this.amount = 1;
        }

        if (!this.customer) {
            if (admin) {
                return;
            }
            throw new SimpleError({
                code: 'missing_customer',
                message: 'Missing customer for cart item',
                human: $t('%Zyn'),
                field: 'customer',
            });
        }

        const settings = this.product.resolvedCustomerSettings;
        this.customer.validate(settings, { asAdmin: admin });

        if (settings.recordCategory) {
            // Admins may edit orders placed before the questions changed
            if (!admin) {
                RecordCategory.validate([settings.recordCategory], this);
            }
            this.recordAnswers = new Map(
                RecordCategory.sortAnswers(this.recordAnswers, [settings.recordCategory]).map(
                    (a) => [a.settings.id, a],
                ),
            );
        } else {
            this.recordAnswers = new Map();
        }
    }

    /**
     * Update self to the newest available data and throw if it was not able to recover
     * validateDetails = false: skip everything the bulk details step collects (option menus, custom fields, customer, UiTPAS numbers)
     */
    /**
     * @param stockCart The items that count against the stock, when that is not the whole cart (see Cart.validate)
     */
    validate(
        webshop: Webshop,
        cart: Cart,
        {
            refresh,
            admin,
            validateSeats,
            validateDetails,
            stockCart,
        }: {
            refresh?: boolean;
            admin?: boolean;
            validateSeats?: boolean;
            validateDetails?: boolean;
            stockCart?: Cart;
        } = { refresh: true, admin: false, validateSeats: true, validateDetails: true },
    ) {
        this.cartError = null;

        if (admin === undefined) {
            admin = false;
        }
        if (refresh === undefined) {
            refresh = true;
        }
        if (validateSeats === undefined) {
            validateSeats = true;
        }
        if (validateDetails === undefined) {
            validateDetails = true;
        }

        if (refresh) {
            this.refresh(webshop, { requireDetails: validateDetails });
        }
        const product = this.product;

        if (!webshop.allowsMultiple(product)) {
            this.amount = 1;
        }

        if (validateDetails) {
            this.validateCustomer(admin);
        } else if (product.enableCustomer) {
            this.amount = 1;
        }

        // A zero or negative amount would lower the stock counted for the other items in the cart
        if (this.amount < 1) {
            throw new SimpleError({
                code: 'invalid_amount',
                message: 'The amount of a cart item should be at least 1',
                human: $t('%a2F', {
                    product: this.product.name,
                }),
                field: 'amount',
            });
        }

        // Check stock
        if (!admin) {
            if (!product.isEnabled && this.amount > this.reservedAmount) {
                throw new SimpleError({
                    code: 'product_unavailable',
                    message: 'Product unavailable',
                    human: $t('%sC', { product: this.product.name }),
                });
            }

            if (this.productPrice.hidden) {
                throw new SimpleError({
                    code: 'product_price_unavailable',
                    message: 'Product price unavailable',
                    human: $t('%sG', { price: this.productPrice.name }),
                });
            }

            if (product.isSoldOut && this.amount > this.reservedAmount) {
                throw new SimpleError({
                    code: 'product_unavailable',
                    message: 'Product unavailable',
                    human: $t('%sH', { product: this.product.name }),
                });
            }

            const remaining = this.getAvailableStock(this, stockCart ?? cart, webshop, admin);
            const minimumRemaining = CartStockHelper.getRemaining(remaining);
            if (minimumRemaining !== null && minimumRemaining < this.amount) {
                // Search for appropriate message in stock definitions
                const stockDefinition = remaining.find((r) => r.remaining === minimumRemaining);
                throw new SimpleError({
                    code: 'product_unavailable',
                    message: 'Product unavailable',
                    human:
                        stockDefinition?.text ||
                        $t('%sI', {
                            count: minimumRemaining.toString(),
                            product: this.product.name,
                        }),
                    meta: {
                        recoverable: minimumRemaining > 0 || !!stockDefinition?.recoverable,
                    },
                });
            }
        }

        // A seating plan is required even for admins or when seat availability
        // validation is skipped; client-supplied seats cannot belong to an ordinary item.
        if (!this.product.seatingPlanId && this.seats.length > 0) {
            throw new SimpleError({
                code: 'invalid_seats',
                message: 'Seats require a seating plan',
                human: $t('%Zzq'),
            });
        }

        if (this.product.seatingPlanId && validateSeats) {
            const seatingPlan = webshop.meta.seatingPlans.find(
                (s) => s.id === this.product.seatingPlanId,
            );
            if (!seatingPlan) {
                throw new SimpleError({
                    code: 'seating_plan_unavailable',
                    message: 'Invalid seating plan',
                    human: $t('%sJ', { product: this.product.name }),
                });
            }

            // Check seats taken already?
            const reservedSeats = this.product.reservedSeats;

            // Remove invalid seats
            const invalidSeats = this.seats.filter((s) => {
                const valid = seatingPlan.isValidSeat(s, reservedSeats, this.reservedSeats);

                if (valid) {
                    return false;
                } else {
                    if (!admin && seatingPlan.isAdminSeat(s)) {
                        return false;
                    }
                    return true;
                }
            });

            if (invalidSeats.length) {
                throw new SimpleError({
                    code: 'seats_unavailable',
                    message: 'Seats unavailable',
                    human:
                        $t('%sK') +
                        ' ' +
                        invalidSeats.map((s) => s.getNameString(webshop, this.product)).join(', '),
                    meta: { recoverable: true },
                });
            }

            // Seating validation
            if (this.seats.length !== this.amount) {
                if (this.seats.length > this.amount) {
                    // We need to handle this, because this can be caused by a stock limit
                    throw new SimpleError({
                        code: 'invalid_seats',
                        message: 'Invalid seats',
                        human: $t('%sL', {
                            seats: Formatter.pluralText(this.amount, $t('%12Y'), $t('%UL')),
                        }),
                        meta: { recoverable: true },
                    });
                }
                throw new SimpleError({
                    code: 'invalid_seats',
                    message: 'Invalid seats',
                    human: $t('%sM', {
                        seats: Formatter.pluralText(
                            this.amount - this.seats.length,
                            $t('%12Y'),
                            $t('%UL'),
                        ),
                    }),
                    meta: { recoverable: true },
                });
            }

            // Check other cart items have same seats
            const otherItems = cart.items.filter(
                (i) => i.product.id === this.product.id && i.id !== this.id,
            );
            for (const item of otherItems) {
                for (const seat of item.seats) {
                    if (this.seats.find((s) => s.equals(seat))) {
                        throw new SimpleError({
                            code: 'seats_unavailable',
                            message: 'Seats unavailable',
                            human: $t('%sN') + ' ' + seat.getNameString(webshop, this.product),
                        });
                    }
                }
            }

            // Adjust seats automatically if enabled
            if (seatingPlan.requireOptimalReservation && !admin) {
                const otherSeats = cart.items
                    .filter((i) => i.product.id === this.product.id && i.id !== this.id)
                    .flatMap((i) => i.seats);
                const adjusted = seatingPlan.adjustSeatsForBetterFit(
                    this.seats,
                    [...reservedSeats, ...otherSeats],
                    this.reservedSeats,
                );
                if (adjusted) {
                    this.seats = adjusted.map((a) => CartReservedSeat.create(a));
                }

                // Edge case: if seats are not optimal across multiple items, we can't fix it
                const adjusted2 = seatingPlan.adjustSeatsForBetterFit(
                    [...this.seats, ...otherSeats],
                    reservedSeats,
                    this.reservedSeats,
                );
                if (adjusted2) {
                    // Not able to correct this across multiple items
                    throw new SimpleError({
                        code: 'select_connected_seats',
                        message: 'Select connected seats',
                        human: $t('%sO'),
                        meta: { recoverable: true },
                    });
                }
            }

            // Update prices
            for (const seat of this.seats) {
                seat.calculatePrice(seatingPlan);
            }
        }

        if (validateDetails) {
            this.validateUitpasNumbers();
        }

        // Update prices
        // should now happen in the checkout so discounts are in sync
        // this.calculateUnitPrice(cart)
    }
}
