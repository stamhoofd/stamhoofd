import type { CartItem, Checkout, Webshop } from '@stamhoofd/structures';

/**
 * Calculates what an item that is being edited costs in the checkout, including discounts and the extra costs of its
 * seats. Works on copies: returns the copy of the item and of the checkout that contains it.
 */
export function priceCartItem({ cartItem, oldItem, checkout, webshop }: { cartItem: CartItem; oldItem: CartItem | null; checkout: Checkout; webshop: Webshop }) {
    const pricedCheckout = checkout.clone();
    const pricedItem = cartItem.clone();

    const seatingPlan = webshop.meta.seatingPlans.find(p => p.id === pricedItem.product.seatingPlanId);
    if (seatingPlan) {
        for (const seat of pricedItem.seats) {
            seat.calculatePrice(seatingPlan);
        }
    }

    if (!webshop.shouldEnableCart) {
        pricedCheckout.cart.clear();
    }

    // Keep the position of the old item: it decides which of two equally expensive items gets a discount
    const index = oldItem ? pricedCheckout.cart.items.findIndex(i => i.id === oldItem.id) : -1;
    if (index !== -1) {
        pricedCheckout.cart.items.splice(index, 1, pricedItem);
    } else {
        pricedCheckout.cart.addItem(pricedItem, false); // No merging (otherwise prices are not updated)
    }

    pricedCheckout.update(webshop);
    return { item: pricedItem, checkout: pricedCheckout };
}

/**
 * The price for the button that adds the item to the cart or orders it, from the result of `priceCartItem`. Without a
 * cart this is null when there are other costs, such as administration fees: then these need to be listed separately.
 */
export function getCartItemButtonPrice({ item, checkout, webshop }: { item: CartItem; checkout: Checkout; webshop: Webshop }) {
    if (webshop.shouldEnableCart) {
        return item.getPriceWithDiscounts();
    }
    return checkout.priceBreakown.length > 1 ? null : checkout.totalPrice;
}
