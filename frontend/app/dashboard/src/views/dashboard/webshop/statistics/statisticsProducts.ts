import { getProductDate, getProductIcon } from '@stamhoofd/components/webshops/productDisplay.ts';
import { ProductType } from '@stamhoofd/structures';
import type { CartItem, CartItemOption, OptionMenu, PrivateOrderWithTickets, PrivateWebshop, Product } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { getNameWords } from './getNameWords';
import { group, groupBy } from './statisticsRows';
import type { StatisticsRow } from './statisticsRows';
import { getCountedProducts, getOccupancy, getTotalCapacity, isListed } from './statisticsStock';
import type { Occupancy } from './statisticsStock';
import { getItems, getTickets, isScanned } from './webshopStatistics';
import type { DateRange, ItemScope } from './webshopStatistics';

/** The photo of an article, or an icon without a photo. */
function getProductThumbnail(product: Product): StatisticsRow['thumbnail'] {
    return {
        src: product.images[0]?.getPathForSize(36, 36),
        icon: getProductIcon(product),
    };
}

/**
 * The chosen options together. The order of the choices does not matter in menus that only differ in their number: first
 * a sausage and then ribs is the same plate as first ribs and then a sausage.
 */
function getCombination(chosen: CartItemOption[], findOption: ReturnType<typeof createOptionFinder>) {
    const options = chosen.map(findOption);
    const menus = options.map(({ optionMenu }) => getMenuKey(optionMenu));
    const choices = options
        .map(({ option, optionMenu }, index) => ({
            id: `${menus[index]}\n${normalizeName(option.name.toString())}`,
            name: option.name.toString(),
            menu: menus.indexOf(menus[index]),
            // An option that was removed from the webshop comes first
            index: optionMenu.options.findIndex(({ id }) => id === option.id),
        }))
        .sort((a, b) => a.menu - b.menu || a.index - b.index);
    return { id: choices.map(({ id }) => id).sort().join('\n\n'), name: choices.map(({ name }) => name).join(' + ') };
}

/** The prices of an article with the options below them, or only the options of an article with one price. */
function getVariants(items: CartItem[], getPriceName: (item: CartItem) => string, findOption: ReturnType<typeof createOptionFinder>): StatisticsRow[] {
    const getOptions = (items: CartItem[]) => group(items.filter(item => item.options.length), item => ({
        ...getCombination(item.options, findOption),
        amount: item.amount,
        price: item.getPriceWithDiscounts(),
    }));
    if (!items.some(item => item.product.prices.length > 1)) {
        const options = getOptions(items);
        return options.length > 1 ? options : [];
    }
    const prices = group(items, item => ({
        id: item.productPrice.id,
        name: getPriceName(item),
        amount: item.amount,
        price: item.getPriceWithDiscounts(),
    }));
    for (const price of prices) {
        price.parts = getOptions(items.filter(item => item.productPrice.id === price.id));
    }
    return prices;
}

export type StatisticsCategory = {
    id: string;
    name: string;
    /** The articles in the webshop and the ones that were sold before they were removed. */
    articles: { id: string; name: string }[];
    rows: StatisticsRow[];
    /** Whether all rows are articles. A ticket for a whole order is not for one article, so it cannot be chosen. */
    selectable: boolean;
    /** `maximum` is only for the scanned tickets. */
    total: { amount: number; price: number; maximum?: number; onlyTickets: boolean; occupancy?: Occupancy };
};

/** Splits the rows of articles into the categories of the webshop, with the articles in no category at the end. */
function splitCategories(rows: StatisticsRow[], webshop: PrivateWebshop | null, getTotal: (rows: StatisticsRow[], includes: (productId: string) => boolean) => StatisticsCategory['total']): StatisticsCategory[] {
    const names = new Map((webshop?.products ?? []).map(product => [product.id, product.name.toString()]));
    const getCategory = (id: string, name: string, includes: (productId: string) => boolean): StatisticsCategory => {
        const included = rows.filter(row => includes(row.id));
        return {
            id,
            name,
            rows: included,
            selectable: included.every(row => row.id),
            articles: Formatter.uniqueArray([...[...names.keys()].filter(includes), ...included.map(row => row.id).filter(Boolean)]).map(id => ({ id, name: names.get(id) ?? included.find(row => row.id === id)?.name ?? '' })),
            total: getTotal(included, includes),
        };
    };
    const used = new Set((webshop?.categories ?? []).flatMap(category => category.productIds));
    return [
        ...(webshop?.categories ?? []).map(category => getCategory(category.id, category.name.toString(), id => category.productIds.includes(id))),
        getCategory('other', $t('%mV'), id => !used.has(id)),
    ].filter(category => category.rows.length > 0);
}

/**
 * An order keeps the article as it was. This finds the article as it is now in the webshop, such as with its new name or
 * date, or the one of the order when it was removed.
 */
function createProductFinder(webshop: PrivateWebshop | null) {
    const products = new Map((webshop?.products ?? []).map(product => [product.id, product]));
    return (product: Product) => products.get(product.id) ?? product;
}

/** The current name of the price of an item. */
function createPriceNamer(webshop: PrivateWebshop | null) {
    const findProduct = createProductFinder(webshop);
    return ({ product, productPrice }: CartItem) => {
        const current = findProduct(product);
        return (current.prices.find(({ id }) => id === productPrice.id) ?? productPrice).name.fallback(current.name.toString());
    };
}

/** The chosen option and its menu as they are now in the webshop, such as with their new names. */
function createOptionFinder(webshop: PrivateWebshop | null) {
    const menus = new Map((webshop?.products ?? []).flatMap(product => product.optionMenus).map(menu => [menu.id, menu]));
    return ({ option, optionMenu }: CartItemOption) => {
        const menu = menus.get(optionMenu.id) ?? optionMenu;
        return { optionMenu: menu, option: menu.options.find(({ id }) => id === option.id) ?? option };
    };
}

/** What the row of an article always has. */
function createProductRow(webshop: PrivateWebshop | null) {
    const findProduct = createProductFinder(webshop);
    const rows = new Map<string, Pick<StatisticsRow, 'id' | 'name' | 'description' | 'thumbnail'>>();
    return (product: Product) => {
        let row = rows.get(product.id);
        if (!row) {
            const current = findProduct(product);
            row = { id: current.id, name: current.name.toString(), description: getProductDate(current), thumbnail: getProductThumbnail(current) };
            rows.set(product.id, row);
        }
        return row;
    };
}

/** Whether the articles are in several categories, also when a filter only leaves one of them. */
export function hasSeveralCategories(orders: PrivateOrderWithTickets[], webshop: PrivateWebshop | null) {
    const ids = new Set([...orders.flatMap(order => order.data.cart.items.map(item => item.product.id)), ...(webshop?.products ?? []).filter(isListed).map(({ id }) => id)]);
    const used = (webshop?.categories ?? []).filter(category => category.productIds.some(id => ids.has(id)));
    const hasOthers = [...ids].some(id => !used.some(category => category.productIds.includes(id)));
    return used.length + (hasOthers ? 1 : 0) > 1;
}

/**
 * The sold articles per category, with their prices and options below them. The stock comes from the current webshop: an
 * order keeps the article as it was at that time. With the stock, the articles that were not sold yet are at the end.
 */
export function getProductsByCategory(orders: PrivateOrderWithTickets[], scope: ItemScope, webshop: PrivateWebshop | null, { showStock = false }: { showStock?: boolean } = {}): StatisticsCategory[] {
    const items = orders.flatMap(order => getItems(order, scope));
    const current = new Map((webshop?.products ?? []).map(product => [product.id, product]));
    const getStock = (products: Product[], onlyTickets: boolean) => showStock ? getOccupancy(getTotalCapacity(products, webshop, scope), onlyTickets) : undefined;
    const getProduct = createProductRow(webshop);
    const getPriceName = createPriceNamer(webshop);
    const findOption = createOptionFinder(webshop);
    const rows = group(items, item => ({ ...getProduct(item.product), amount: item.amount, price: item.getPriceWithDiscounts() }));
    if (showStock && orders.length) {
        const sold = new Set(rows.map(({ id }) => id));
        const unsold = (webshop?.products ?? []).filter(product => isListed(product) && !sold.has(product.id) && (!scope || scope(product)));
        rows.push(...unsold.map(product => ({ ...getProduct(product), amount: 0, price: 0 })));
    }

    const itemsByProduct = groupBy(items, item => item.product.id);
    for (const row of rows) {
        const product = current.get(row.id);
        const sold = itemsByProduct.get(row.id) ?? [];
        row.occupancy = product && getStock([product], product.type === ProductType.Ticket);
        row.children = getVariants(sold, getPriceName, findOption);
        row.hasPrices = sold.some(item => item.product.prices.length > 1);
        for (const child of row.hasPrices && showStock ? row.children : []) {
            const price = product?.prices.find(({ id }) => id === child.id);
            child.soldOut = !!price?.stock && price.remainingStock === 0;
        }
    }

    const others = new Set([...items.map(({ product }) => product), ...current.values()].filter(product => product.type !== ProductType.Ticket).map(product => product.id));
    const counted = showStock ? getCountedProducts(webshop, orders).filter(product => !scope || scope(product)) : [];
    return splitCategories(rows, webshop, (rows, includes) => {
        const onlyTickets = !rows.some(({ id }) => others.has(id));
        return {
            amount: rows.reduce((total, row) => total + row.amount, 0),
            price: rows.reduce((total, row) => total + (row.price ?? 0), 0),
            onlyTickets,
            // Also counts what is left of the articles that were not sold yet
            occupancy: getStock(counted.filter(product => includes(product.id)), onlyTickets),
        };
    });
}

const ordinals = new Set(['eerste', 'tweede', 'derde', 'vierde', 'vijfde', 'zesde', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'premier', 'premiere', 'deuxieme', 'troisieme', 'quatrieme', 'cinquieme', 'sixieme']);

/** The name of a menu without its number: `Eerste stuk vlees` and `Stuk vlees 2` are the same. */
function getUnnumberedName(name: string) {
    return getNameWords(name).filter(word => !ordinals.has(word)).join(' ');
}

function normalizeName(name: string) {
    return name.trim().toLowerCase();
}

/** Every sold item has its own copy of the menu, which is looked at again after every change of the filters. */
const optionKeys = new WeakMap<OptionMenu, string>();

function getOptionKey(menu: OptionMenu) {
    let key = optionKeys.get(menu);
    if (key === undefined) {
        key = menu.options.map(option => normalizeName(option.name.toString())).sort().join('\n');
        optionKeys.set(menu, key);
    }
    return key;
}

/** The same for menus that only differ in their number. */
function getMenuKey(menu: OptionMenu) {
    return `${getUnnumberedName(menu.name.toString())}\n${getOptionKey(menu)}`;
}

/**
 * How many times each option was chosen, over all articles. Articles have their own menus: those with the same name are one
 * menu here, and so are those with the same options that only differ in their number, such as the first and the second
 * piece of meat of a barbecue. The same options alone are not enough: that can be yes and no for two different questions.
 */
export function getOptionMenus(orders: PrivateOrderWithTickets[], scope: ItemScope, webshop: PrivateWebshop | null): { id: string; name: string; rows: StatisticsRow[] }[] {
    const findOption = createOptionFinder(webshop);
    const menus: { id: string; ids: Set<string>; names: Set<string>; optionKeys: Set<string>; choices: { name: string; amount: number }[] }[] = [];
    for (const item of orders.flatMap(order => getItems(order, scope))) {
        for (const { option, optionMenu } of item.options.map(findOption)) {
            const name = optionMenu.name.trim();
            const optionKey = getOptionKey(optionMenu);
            let menu = menus.find(({ ids, names, optionKeys }) => ids.has(optionMenu.id) || [...names].some(other => normalizeName(other) === normalizeName(name) || (optionKeys.has(optionKey) && getUnnumberedName(other) === getUnnumberedName(name))));
            if (!menu) {
                menu = { id: optionMenu.id, ids: new Set(), names: new Set(), optionKeys: new Set(), choices: [] };
                menus.push(menu);
            }
            if (![...menu.names].some(other => normalizeName(other) === normalizeName(name))) {
                menu.names.add(name);
            }
            menu.ids.add(optionMenu.id);
            menu.optionKeys.add(optionKey);
            menu.choices.push({ name: option.name.trim(), amount: item.amount });
        }
    }
    const isOnlyCombined = menus.filter(({ names }) => names.size > 1).length === 1;
    return menus.map(({ id, names, choices }) => ({
        id,
        // Names such as “First piece, second piece” say nothing about the choices they have in common
        name: (names.size > 1 && isOnlyCombined ? '' : [...names].join(' / ')) || $t('%aaT'),
        rows: group(choices, ({ name, amount }) => ({ id: normalizeName(name), name, amount })),
    }));
}

/** How many tickets are scanned per article and category, in this period if there is one. In the order of the events. */
export function getScansByCategory(orders: PrivateOrderWithTickets[], scope: ItemScope, webshop: PrivateWebshop | null, period: DateRange | null): StatisticsCategory[] {
    const dates = new Map<string, number>();
    const tickets = orders.flatMap(order => getTickets(order, scope));
    const getProduct = createProductRow(webshop);
    const getPriceName = createPriceNamer(webshop);
    const findProduct = createProductFinder(webshop);
    const rows = group(tickets, ({ ticket, item }) => {
        dates.set(item?.product.id ?? '', (item && findProduct(item.product).dateRange?.startDate.getTime()) ?? Infinity);
        return {
            ...(item ? getProduct(item.product) : { id: '', name: $t('%1t'), thumbnail: { icon: 'ticket' } }),
            amount: isScanned(ticket, period) ? 1 : 0,
            maximum: 1,
        };
    });
    const ticketsByProduct = groupBy(tickets, ({ item }) => item?.product.id);
    for (const row of rows) {
        const prices = group((ticketsByProduct.get(row.id) ?? []).filter(({ item }) => item && item.product.prices.length > 1), ({ ticket, item }) => ({
            id: item!.productPrice.id,
            name: getPriceName(item!),
            amount: isScanned(ticket, period) ? 1 : 0,
            maximum: 1,
        }));
        row.children = prices;
        row.hasPrices = prices.length > 0;
    }
    rows.sort((a, b) => dates.get(a.id)! - dates.get(b.id)! || (b.maximum ?? 0) - (a.maximum ?? 0));
    return splitCategories(rows, webshop, (rows, includes) => ({
        amount: rows.reduce((total, row) => total + row.amount, 0),
        maximum: rows.reduce((total, row) => total + (row.maximum ?? 0), 0),
        price: 0,
        onlyTickets: tickets.every(({ item }) => !item || !includes(item.product.id) || item.product.type === ProductType.Ticket),
    }));
}
