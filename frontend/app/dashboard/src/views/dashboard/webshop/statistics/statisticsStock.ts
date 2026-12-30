import type { PrivateOrderWithTickets, PrivateWebshop, Product } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { formatProgress } from '@stamhoofd/ui/feedback/formatProgress.ts';
import type { ItemScope } from './webshopStatistics';

/** How much of the stock or the seats is taken. */
export type Occupancy = {
    /** From 0 to 1. */
    share: number;
    text: string;
    total: number;
    remaining: number;
};

type Capacity = { total: number; remaining: number };

/**
 * How many of an article can be sold in total: the stock of the article, its prices or its options, or the seats of its
 * seating plan.
 * Of the prices, only those in the scope count.
 */
function getCapacity(product: Product, webshop: PrivateWebshop, scope: ItemScope): Capacity | null {
    const limits: Capacity[] = [];
    const prices = product.prices.filter(price => !scope || scope(product, price.id));
    // The stock and the seats of the article are also for its other prices
    const hasAllPrices = prices.length === product.prices.length;
    if (hasAllPrices && product.stock !== null) {
        limits.push({ total: product.stock, remaining: product.remainingStock ?? 0 });
    }
    // One price without a limit can still be sold
    if (prices.length && prices.every(price => price.stock !== null)) {
        limits.push({
            total: prices.reduce((total, price) => total + (price.stock ?? 0), 0),
            remaining: prices.reduce((total, price) => total + (price.remainingStock ?? 0), 0),
        });
    }
    for (const menu of hasAllPrices ? product.optionMenus : []) {
        // Customers have to choose one of these options, so together they are the limit
        if (!menu.multipleChoice && menu.options.length && menu.options.every(option => option.stock !== null)) {
            limits.push({
                total: menu.options.reduce((total, option) => total + (option.stock ?? 0), 0),
                remaining: menu.options.reduce((total, option) => total + (option.remainingStock ?? 0), 0),
            });
        }
    }
    const seats = webshop.meta.seatingPlans.find(({ id }) => id === product.seatingPlanId)?.seatCount;
    if (hasAllPrices && seats) {
        limits.push({ total: seats, remaining: Math.max(0, product.getRemainingSeats(webshop, true) ?? 0) });
    }
    return limits.sort((a, b) => a.remaining - b.remaining)[0] ?? null;
}

/** Null when one of the articles can be sold without a limit. */
export function getTotalCapacity(products: Product[], webshop: PrivateWebshop | null, scope: ItemScope): Capacity | null {
    if (!webshop || !products.length) {
        return null;
    }
    const total: Capacity = { total: 0, remaining: 0 };
    for (const product of products) {
        const capacity = getCapacity(product, webshop, scope);
        if (!capacity) {
            return null;
        }
        total.total += capacity.total;
        total.remaining += capacity.remaining;
    }
    return total;
}

export function getOccupancy(capacity: Capacity | null, onlyTickets: boolean): Occupancy | undefined {
    if (!capacity?.total) {
        return undefined;
    }
    const share = Math.min(1, Math.max(0, 1 - capacity.remaining / capacity.total));
    const replacements = { percentage: formatProgress(share), remaining: Formatter.integer(capacity.remaining), stock: Formatter.integer(capacity.total) };
    return {
        ...capacity,
        share,
        text: onlyTickets
            ? $t('{percentage} bezet, nog {remaining} van {stock} beschikbaar', replacements)
            : $t('{percentage} verkocht, nog {remaining} van {stock} beschikbaar', replacements),
    };
}

/** Whether customers can see an article, also when it is sold out or the sale is over. */
export function isListed(product: Product) {
    return product.enabled && !product.hidden;
}

/** The articles whose stock counts: not those that customers cannot see, unless they were sold before. */
export function getCountedProducts(webshop: PrivateWebshop | null, orders: PrivateOrderWithTickets[]) {
    const sold = new Set(orders.flatMap(order => order.data.cart.items.map(item => item.product.id)));
    return (webshop?.products ?? []).filter(product => isListed(product) || sold.has(product.id));
}
