import { ArrayDecoder, AutoEncoder, field } from '@stamhoofd/common-encoding';
import { isSimpleError, isSimpleErrors, SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import { v4 as uuidv4 } from 'uuid';

import { ProductType } from './Product.js';
import type { Webshop } from './Webshop.js';
import { CartItem } from './CartItem.js';
import { Formatter } from '@stamhoofd/utility';
import { WebshopOrderMode } from './WebshopMetaData.js';

export class Cart extends AutoEncoder {
    @field({ decoder: new ArrayDecoder(CartItem) })
    items: CartItem[] = [];

    clear() {
        this.items = [];
    }

    /**
     * Validates one item of this cart like validate does: only the items before it count against the stock
     */
    validateItem(webshop: Webshop, item: CartItem, options: { validateSeats?: boolean } = {}) {
        const index = this.items.indexOf(item);
        item.validate(webshop, this, {
            refresh: true,
            validateSeats: options.validateSeats ?? true,
            validateDetails: true,
            stockCart: Cart.create({ items: this.items.slice(0, index + 1) }),
        });
    }

    /**
     * The bulk order mode has one item per unit. Splits items with a larger amount, e.g. from a cart that was saved
     * before the webshop switched to bulk mode. Every unit keeps its own seat.
     */
    splitIntoUnits() {
        this.items = this.items.flatMap((item) => {
            if (item.amount <= 1) {
                return [item];
            }
            return Array.from({ length: item.amount }, (_, index) => {
                const unit = item.clone();
                if (index > 0) {
                    unit.id = uuidv4();
                }
                unit.amount = 1;
                unit.seats = item.seats.slice(index, index + 1);
                unit.uitpasNumbers = item.uitpasNumbers.slice(index, index + 1);
                return unit;
            });
        });
    }

    /**
     * A copy in which the items with the same code are combined like addItem does, e.g. the units of the bulk order
     * mode with the same choices, for the overview and the order
     */
    grouped(): Cart {
        const cart = Cart.create({});
        for (const item of this.items) {
            cart.addItem(item.clone());
        }
        return cart;
    }

    addItem(item: CartItem, allowMerge = true) {
        if (item.amount === 0) {
            return;
        }
        const c = item.code;
        // One person per item: never merge items with a customer, even with identical data
        const merge = allowMerge && !item.product.enableCustomer;
        for (const i of this.items) {
            if (i.code === c && merge) {
                i.amount += item.amount;
                i.seats.push(...item.seats);
                i.uitpasNumbers.push(...item.uitpasNumbers);
                return;
            }
        }
        this.items.push(item);
    }

    /**
     * Finds the item by its id: items with a participant of their own share the same code. Pass an item of this
     * cart or a clone of it.
     */
    removeItem(item: CartItem) {
        const index = this.items.findIndex((i) => i.id === item.id);
        if (index !== -1) {
            this.items.splice(index, 1);
        }
    }

    /**
     * Replaces the item with the id of old, or merges item into another item with the same code like addItem
     */
    replaceItem(old: CartItem, item: CartItem) {
        // First check if code is already used
        const c = item.code;
        const oldCode = old.code;

        for (const i of this.items) {
            if (i.code === c && i.code !== oldCode && !item.product.enableCustomer) {
                i.amount += item.amount;
                i.seats.push(...item.seats);
                i.uitpasNumbers.push(...item.uitpasNumbers);
                this.removeItem(old);
                return;
            }
        }

        const index = this.items.findIndex((i) => i.id === old.id);
        if (index !== -1) {
            this.items.splice(index, 1, item);
            return;
        }

        if (item.amount === 0) {
            return;
        }
        this.removeItem(old);
        this.addItem(item);
    }

    /**
     * @deprecated
     * Be careful when to use the price with and without discounts
     */
    get price() {
        return this.priceWithDiscounts;
    }

    get priceWithDiscounts() {
        return Math.max(
            0,
            this.items.reduce((c, item) => c + item.getPriceWithDiscounts(), 0),
        );
    }

    get priceWithoutDiscounts() {
        return Math.max(
            0,
            this.items.reduce((c, item) => c + item.getPriceWithoutDiscounts(), 0),
        );
    }

    get count() {
        return this.items.reduce((c, item) => c + item.amount, 0);
    }

    get persons() {
        return this.items.reduce(
            (sum, item) => sum + (item.product.type === ProductType.Person ? item.amount : 0),
            0,
        );
    }

    /**
     * Refresh all items with the newest data, throw if something failed (at the end)
     */
    refresh(webshop: Webshop) {
        const errors = new SimpleErrors();
        for (const item of this.items) {
            try {
                item.refresh(webshop);
            } catch (e) {
                if (isSimpleError(e) || isSimpleErrors(e)) {
                    errors.addError(e);
                } else {
                    throw e;
                }
            }
        }

        errors.throwIfNotEmpty();
    }

    /**
     * @param options.allowDuplicatesWithoutEvent Accept a number in several items of a product without a UiTPAS event.
     * Used for administrators, who should be able to edit older orders that have those.
     */
    validateUitpasNumbers({
        allowDuplicatesWithoutEvent = false,
    }: { allowDuplicatesWithoutEvent?: boolean } = {}) {
        // The units of the bulk order mode are combined in the order, which then checks its items again
        for (const item of this.grouped().items) {
            item.validateUitpasNumbers();
        }

        // A UiTPAS number can be used once for every UiTPAS event, or for every product without a UiTPAS event
        const usedNumbers = new Map<string, Set<string>>();
        for (const item of this.items) {
            if (!item.product.uitpasEvent && allowDuplicatesWithoutEvent) {
                continue;
            }
            const key = item.product.uitpasEvent?.url ?? item.product.id;
            const used = usedNumbers.get(key) ?? new Set();
            usedNumbers.set(key, used);

            for (const { uitpasNumber } of item.uitpasNumbers) {
                if (used.has(uitpasNumber)) {
                    throw new SimpleError({
                        code: 'duplicate_uitpas_numbers',
                        message: 'Duplicate uitpas numbers used',
                        human: item.product.uitpasEvent ? $t('%1DU') : $t('%187'),
                        field: 'cart.items.uitpasNumbers',
                    });
                }
                used.add(uitpasNumber);
            }
        }
    }

    /**
     * In bulk order mode the seats and the item details are entered in separate checkout steps after the items
     * are chosen. Pass validateSeats or validateDetails = false while that step hasn't been reached yet, so items
     * aren't rejected for data the customer still has to enter. See CartItem.validate for what validateDetails covers.
     * In single order mode the form edits the item in the cart, so it can miss its details and seats too.
     */
    validate(
        webshop: Webshop,
        asAdmin = false,
        {
            validateSeats = true,
            validateDetails = true,
        }: { validateSeats?: boolean; validateDetails?: boolean } = {},
    ) {
        const newItems: CartItem[] = [];
        const newItemIds = new Set<string>();
        const errors = new SimpleErrors();
        const singleItem = webshop.orderMode === WebshopOrderMode.Single;

        for (const [index, item] of this.items.entries()) {
            try {
                // The stock and seat checks recognise the item that is being validated by its id, so items that
                // share an id would not count against each other
                if (newItemIds.has(item.id)) {
                    throw new SimpleError({
                        code: 'duplicate_cart_item',
                        message: 'Duplicate cart item id',
                        human: $t('%a3V'),
                    });
                }

                item.validate(
                    webshop,
                    Cart.create({ items: [...newItems, ...this.items.slice(index)] }),
                    {
                        refresh: true,
                        admin: asAdmin,
                        validateSeats,
                        validateDetails,
                        // Only the items kept so far count against the stock, so the first units within stock stay. Otherwise
                        // every unit of a product with one item per unit (bulk, per-item customers) sees all the others.
                        // Seats are still checked against every other item.
                        stockCart: Cart.create({ items: [...newItems, item] }),
                    },
                );
                newItems.push(item);
                newItemIds.add(item.id);

                if (singleItem) {
                    break;
                }
            } catch (e) {
                if (isSimpleError(e) || isSimpleErrors(e)) {
                    e.addNamespace('cart');
                    errors.addError(e);
                } else {
                    throw e;
                }

                if (isSimpleError(e) && (e.meta as any)?.recoverable) {
                    item.cartError = e;
                    newItems.push(item);
                    newItemIds.add(item.id);

                    if (singleItem) {
                        break;
                    }
                }
            }
        }

        this.items = newItems;

        if (errors.errors.length === 0 && validateDetails) {
            // Only validate uitpas usage across items when all items are valid
            try {
                this.validateUitpasNumbers({ allowDuplicatesWithoutEvent: asAdmin });
            } catch (e) {
                if (isSimpleError(e) || isSimpleErrors(e)) {
                    errors.addError(e);
                } else {
                    throw e;
                }
            }
        }

        errors.throwIfNotEmpty();
    }
}
