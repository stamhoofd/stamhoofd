import type { ObjectFetcher } from '#tables/classes/ObjectFetcher.ts';
import type { Product, ProductPrice } from '@stamhoofd/structures';
import { getProductDate, getProductIcon } from '../../webshops/productDisplay';
import { Formatter } from '@stamhoofd/utility';
import { RelationFetcher } from '../RelationFetcher';

/** A fetcher for objects that are already loaded. It returns everything at once, so its limit has to be above the number of objects. */
function createLocalFetcher<T extends { id: string }>(objects: T[], getText: (object: T) => string): ObjectFetcher<T> {
    const search = (query: string | null | undefined) => {
        const text = query?.trim().toLocaleLowerCase() ?? '';
        return objects.filter(object => getText(object).toLocaleLowerCase().includes(text));
    };
    return {
        fetch: request => Promise.resolve({ results: search(request.search) }),
        fetchCount: request => Promise.resolve(search(request.search).length),
    };
}

/** The date of an article with the same name as another one, such as a ticket for each day of a play. */
function createDuplicateDate(products: Product[]) {
    const ids = new Map<string, Set<string>>();
    for (const { id, name } of products) {
        ids.set(name, (ids.get(name) ?? new Set()).add(id));
    }
    return (product: Product) => (ids.get(product.name)?.size ?? 0) > 1 ? getProductDate(product) : undefined;
}

/** Finds an article on its date, such as “za 13”, “zaterdag” or “maart”. */
function getSearchText(name: string, product: Product) {
    return [name, getProductDate(product), product.dateRange && Formatter.dateWithDay(product.dateRange.startDate)].filter(Boolean).join(' ');
}

/** The articles of a webshop. The webshop already contains them, so this does not send requests. */
export function createProductsRelationFetcher(products: Product[]) {
    const getDuplicateDate = createDuplicateDate(products);
    return new RelationFetcher<Product, string>({
        fetcher: createLocalFetcher(products, product => getSearchText(product.name, product)),
        limit: products.length + 1,
        getName: (product) => {
            const date = getDuplicateDate(product);
            return date ? `${product.name} (${date})` : product.name;
        },
        getDescription: product => getDuplicateDate(product) ? '' : getProductDate(product) ?? '',
        getValue: product => product.id,
        getImage: product => product.images[0] ?? null,
        getIcon: getProductIcon,
    });
}

export type ProductPriceOption = { id: string; product: Product; price: ProductPrice };

/** The price with its article, because every article has its own prices. */
export function getProductPriceName(productName: string, priceName: string) {
    return `${productName} (${priceName})`;
}

/** The prices of the articles that have several prices. */
export function createProductPricesRelationFetcher(options: ProductPriceOption[]) {
    const getDuplicateDate = createDuplicateDate(options.map(({ product }) => product));
    const getName = ({ product, price }: ProductPriceOption) => getProductPriceName(product.name, [getDuplicateDate(product), price.name].filter(Boolean).join(', '));

    return new RelationFetcher<ProductPriceOption, string>({
        fetcher: createLocalFetcher(options, option => getSearchText(getName(option), option.product)),
        limit: options.length + 1,
        getName,
        getDescription: ({ product }) => getDuplicateDate(product) ? '' : getProductDate(product) ?? '',
        getValue: ({ id }) => id,
        getImage: ({ product }) => product.images[0] ?? null,
        getIcon: ({ product }) => getProductIcon(product),
    });
}
