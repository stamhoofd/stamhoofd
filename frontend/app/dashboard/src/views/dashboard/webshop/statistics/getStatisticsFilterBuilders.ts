import { getOrderPaymentStatusFilterBuilder, getOrderProductFilterBuilder, getOrderProductPriceFilterBuilder, getWebshopOrderUIFilterBuilders } from '@stamhoofd/components/filters/filter-builders/orders.ts';
import { PaymentFilterBuilders } from '@stamhoofd/components/filters/filter-builders/payments.ts';
import { GroupUIFilter, GroupUIFilterMode } from '@stamhoofd/components/filters/GroupUIFilter.ts';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilter } from '@stamhoofd/components/filters/MultipleChoiceUIFilter.ts';
import type { RelationFilterBuilder } from '@stamhoofd/components/filters/RelationUIFilter.ts';
import { RelationUIFilter } from '@stamhoofd/components/filters/RelationUIFilter.ts';
import type { UIFilter } from '@stamhoofd/components/filters/UIFilter.ts';
import type { PrivateWebshop, Product, StamhoofdFilter, WebshopPreview } from '@stamhoofd/structures';
import { FilterWrapperMarker, isEmptyFilter, mergeFilters, OrderStatus } from '@stamhoofd/structures';
import { markRaw } from 'vue';
import { getStatisticsQuestions } from './statisticsQuestions';
import type { ItemScope } from './webshopStatistics';

/** The filters that choose which articles in the orders count. */
type ItemFilterBuilders = { article: RelationFilterBuilder<string>; price: RelationFilterBuilder<string> | null };

/**
 * The filters of the orders table, and one on prices. Those on articles and prices do not only choose the orders here: the
 * statistics then also only count those articles, and not the other articles in the same orders.
 */
export function getStatisticsFilterBuilders(webshop: PrivateWebshop | WebshopPreview) {
    // Raw, so the builder of a filter in a ref is still this one and not a reactive copy
    const article = markRaw(getOrderProductFilterBuilder(webshop));
    const priceBuilder = getOrderProductPriceFilterBuilder(webshop);
    const price = priceBuilder && markRaw(priceBuilder);
    const paymentStatus = markRaw(getOrderPaymentStatusFilterBuilder());
    const paymentMethod = markRaw(getPaymentMethodFilterBuilder());
    // Only added by choosing an answer: the filters of the orders table already have one for each question
    const questions = getStatisticsQuestions(webshop);
    // The same: there it is a filter on the text of the code
    const discountCode = markRaw(getDiscountCodeFilterBuilder());
    return { items: { article, price }, paymentStatus, paymentMethod, questions, discountCode, builders: getWebshopOrderUIFilterBuilders(webshop, { items: price ? [article, price] : [article], paymentStatus, paymentMethod, hiddenStatuses: [OrderStatus.Deleted, OrderStatus.Canceled] }) };
}

/** Orders with a payment with one of the chosen methods. */
function getPaymentMethodFilterBuilder() {
    const { name, icon, multipleChoiceOptions } = PaymentFilterBuilders.method;
    return new MultipleChoiceFilterBuilder({
        name,
        icon,
        options: multipleChoiceOptions,
        wrapper: { payments: { $elemMatch: { method: { $in: FilterWrapperMarker } } } },
    });
}

/** Orders with one of the chosen discount codes. The options are the codes in the orders. */
function getDiscountCodeFilterBuilder() {
    return new MultipleChoiceFilterBuilder({
        name: $t('%1MX'),
        icon: 'gift',
        options: [],
        wrapper: { discountCodes: { code: { $in: FilterWrapperMarker } } },
    });
}

type StatisticsFilterBuilders = ReturnType<typeof getStatisticsFilterBuilders>;

function isItemFilter(filter: UIFilter, { article, price }: ItemFilterBuilders): filter is RelationUIFilter<string> {
    return filter instanceof RelationUIFilter && (filter.builder === article || filter.builder === price);
}

/**
 * Splits the filter in the orders that count and the articles in those orders that count. `isGeneral`: the filter on the
 * orders also works in another webshop. Pick-up methods, questions and dates are different there, and older orders are
 * paid by now.
 */
export function splitStatisticsFilter(filter: UIFilter | null, { items, paymentMethod }: StatisticsFilterBuilders): { orders: StamhoofdFilter | null; scope: ItemScope; isGeneral: boolean } {
    if (!(filter instanceof GroupUIFilter) || filter.mode !== GroupUIFilterMode.And) {
        const orders = filter?.build() ?? null;
        return { orders, scope: null, isGeneral: isEmptyFilter(orders) };
    }
    const others = filter.filters.filter(child => !isItemFilter(child, items));
    const conditions = filter.filters.filter(child => isItemFilter(child, items)).filter(child => child.values.length).map((child) => {
        const ids = new Set(child.values.map(option => option.value));
        const matches = (id: string) => ids.has(id) !== child.isInverted;
        return child.builder === items.article
            ? (product: Product) => matches(product.id)
            : (product: Product, priceId?: string) => priceId === undefined ? product.prices.some(price => matches(price.id)) : matches(priceId);
    });
    return {
        orders: mergeFilters(others.map(child => child.build())),
        isGeneral: others.every(child => child.builder === paymentMethod || isEmptyFilter(child.build())),
        scope: conditions.length ? (product, priceId) => conditions.every(condition => condition(product, priceId)) : null,
    };
}

/** Shows only these articles, or only this price. Choosing the same again shows everything. */
export function toggleItems(filter: GroupUIFilter, items: ItemFilterBuilders, builder: RelationFilterBuilder<string>, options: { id: string; name: string }[]) {
    const existing = filter.filters.filter(child => isItemFilter(child, items));
    filter.filters = filter.filters.filter(child => !isItemFilter(child, items));
    if (existing.length === 1 && isSelection(existing[0], builder, options.map(({ id }) => id))) {
        return;
    }
    const created = builder.create();
    // An article that was sold but is no longer in the webshop only has its name
    created.values = options.map(({ id, name }) => builder.getLoadedOption?.(id) ?? { name, value: id });
    filter.filters = [created, ...filter.filters];
}

/** Shows all articles again. */
export function clearItems(filter: GroupUIFilter, items: ItemFilterBuilders) {
    filter.filters = filter.filters.filter(child => !isItemFilter(child, items));
}

export function hasFilter(filter: UIFilter | null, builder: UIFilter['builder']) {
    return filter instanceof GroupUIFilter && filter.filters.some(child => child.builder === builder);
}

/** Also finds the filter inside a filter group. */
export function containsFilter(filter: UIFilter | null, builder: UIFilter['builder']): boolean {
    return filter instanceof GroupUIFilter && filter.filters.some(child => child.builder === builder || containsFilter(child, builder));
}

/** Shows only the orders with this value, such as a payment method, or all orders without one. Choosing the same again shows all orders. */
export function toggleOption(filter: GroupUIFilter, builder: MultipleChoiceFilterBuilder, value: string | null) {
    const existing = filter.filters.filter(child => child instanceof MultipleChoiceUIFilter && child.builder === builder) as MultipleChoiceUIFilter[];
    filter.filters = filter.filters.filter(child => child.builder !== builder);
    const isSame = existing.length === 1 && !existing[0].isInverted && existing[0].selectedOptions.length === 1 && existing[0].selectedOptions[0].value === value;
    if (value === null || isSame) {
        return;
    }
    const created = builder.create();
    created.selectedOptions = builder.multipleChoiceOptions.filter(option => option.value === value);
    filter.filters = [...filter.filters, created];
}

function isSelection(filter: RelationUIFilter<string>, builder: RelationFilterBuilder<string>, ids: string[]) {
    return filter.builder === builder && !filter.isInverted && filter.values.length === ids.length && filter.values.every(({ value }) => ids.includes(value));
}
