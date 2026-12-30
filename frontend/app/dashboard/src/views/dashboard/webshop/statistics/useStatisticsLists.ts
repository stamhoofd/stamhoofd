import type { PrivateOrderWithTickets, PrivateWebshop, WebshopPreview } from '@stamhoofd/structures';
import { PaymentMethodHelper } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed } from 'vue';
import { formatItems, formatTickets } from './formatStatistics';
import type { StatisticsQuestion } from './statisticsQuestions';
import { getAnswerRows } from './statisticsQuestions';
import type { useStatisticsComparison } from './useStatisticsComparison';
import type { DateRange, ItemScope, StatisticsTotals } from './webshopStatistics';
import type { StatisticsCategory } from './statisticsProducts';
import { getCheckoutMoments, getDiscountCodes, getPaymentMethods, getPaymentStatuses } from './statisticsOrderRows';
import { getOptionMenus, getProductsByCategory, getScansByCategory, hasSeveralCategories } from './statisticsProducts';
import { StatisticsMetric } from './webshopStatistics';

/** The lists below the chart, such as the articles per category, the answers to questions and the payments. */
export function useStatisticsLists({ preview, webshop, orders, filtered, selected, scope, questions, periodRange, metric, ticketsLoaded, totals, onlyTickets, showsStock, comparison: { comparedOrders, comparedTotals, isWithWebshop, isWithLater, isOutdated } }: {
    preview: WebshopPreview;
    webshop: Readonly<Ref<PrivateWebshop | null>>;
    /** All orders, those that match the filters, and those that are also in the period. */
    orders: Readonly<Ref<PrivateOrderWithTickets[] | null>>;
    filtered: Readonly<Ref<PrivateOrderWithTickets[]>>;
    selected: Readonly<Ref<PrivateOrderWithTickets[]>>;
    scope: Readonly<Ref<ItemScope>>;
    questions: Readonly<Ref<StatisticsQuestion[]>>;
    periodRange: Readonly<Ref<DateRange | null>>;
    metric: Readonly<Ref<StatisticsMetric>>;
    ticketsLoaded: Readonly<Ref<boolean>>;
    totals: Readonly<Ref<StatisticsTotals>>;
    onlyTickets: Readonly<Ref<boolean>>;
    showsStock: Readonly<Ref<boolean>>;
    comparison: Pick<ReturnType<typeof useStatisticsComparison>, 'comparedOrders' | 'comparedTotals' | 'isWithWebshop' | 'isWithLater' | 'isOutdated'>;
}) {
    const formatMissingScans = (amount: number) => periodRange.value ? $t('{count} niet gescand in deze periode', { count: Formatter.integer(amount) }) : $t('{count} niet gescand', { count: Formatter.integer(amount) });

    const rowType = computed(() => metric.value === StatisticsMetric.Revenue || metric.value === StatisticsMetric.Average ? 'price' : 'amount');
    const scanCategories = computed(() => metric.value === StatisticsMetric.Scans ? getScansByCategory(filtered.value, scope.value, webshop.value, periodRange.value) : []);
    const showsScans = computed(() => metric.value === StatisticsMetric.Scans && ticketsLoaded.value && !!scanCategories.value.length);
    /** The articles that are sold, or how many of their tickets are scanned. */
    const categories = computed(() => {
        if (showsScans.value) {
            return scanCategories.value;
        }
        const categories = getProductsByCategory(selected.value, scope.value, webshop.value, { showStock: showsStock.value });
        if (rowType.value === 'price') {
            for (const category of categories) {
                category.rows.sort((a, b) => b.price! - a.price!);
            }
        }
        return categories;
    });
    // Also when the filter only leaves one of them
    const hasCategories = computed(() => hasSeveralCategories(orders.value ?? [], webshop.value));
    // With several categories left, the title of each still chooses that category
    const canClearItems = computed(() => !!scope.value && categories.value.length === 1);
    const highestProduct = computed(() => Math.max(0, ...categories.value.flatMap(category => category.rows.map(row => rowType.value === 'price' ? row.price! : row.amount))));

    /** The sum of the articles in a category, such as all tickets for one day, and what is left of them. */
    function getCategoryTotal({ rows, total }: StatisticsCategory) {
        const format = (amount: number) => total.onlyTickets ? formatTickets(amount) : formatItems(amount);
        // The total of a single category or article is already above the chart or in the row itself
        const isRepeated = categories.value.length === 1 || rows.length === 1;
        if (total.maximum !== undefined) {
            return isRepeated ? '' : $t('{scanned} van {total}', { scanned: Formatter.integer(total.amount), total: format(total.maximum) });
        }
        const showsRemaining = total.occupancy && (categories.value.length > 1 || comparedTotals.value || (!onlyTickets.value && totals.value.ticketItems > 0));
        return [
            isRepeated ? '' : format(total.amount),
            showsRemaining ? $t('{remaining} van {total} beschikbaar', { remaining: Formatter.integer(total.occupancy!.remaining), total: Formatter.integer(total.occupancy!.total) }) : '',
            isRepeated ? '' : Formatter.price(total.price),
        ].filter(Boolean).join(' · ');
    }

    const optionMenus = computed(() => getOptionMenus(selected.value, scope.value, webshop.value));
    const moments = computed(() => getCheckoutMoments(selected.value, scope.value));
    const answers = computed(() => questions.value.map(question => ({ question, rows: getAnswerRows(selected.value, question, scope.value, rowType.value) })).filter(({ rows }) => rows.length));
    // With only online payments, every order is paid right away
    const isAlwaysPaid = computed(() => {
        const { paymentMethods } = (webshop.value ?? preview).meta.paymentConfiguration;
        return paymentMethods.length > 0 && paymentMethods.every(method => PaymentMethodHelper.isOnline(method)) && !orders.value?.some(order => order.openBalance !== 0);
    });
    // A payment is for a whole order, so it cannot be split over the chosen articles
    const paymentStatuses = computed(() => scope.value || isAlwaysPaid.value ? [] : getPaymentStatuses(selected.value));
    const paymentMethods = computed(() => scope.value ? [] : getPaymentMethods(selected.value));
    const discountCodes = computed(() => getDiscountCodes(selected.value, scope.value));
    // What the numbers are about
    const footnote = computed(() => {
        const data = scope.value || showsScans.value ? [] : selected.value.map(order => order.data);
        return [
            $t('Bestellingen die nog niet betaald zijn, tellen ook mee. Geannuleerde en verwijderde bestellingen niet.'),
            // Why the payments disappear with such a filter
            scope.value ? $t('Een betaling is voor de hele bestelling. Betaalstatus en betaalmethode zijn daarom niet zichtbaar als je op artikels filtert.') : '',
            showsScans.value ? $t('Bij gescande tickets tellen enkel tickets die al gemaakt zijn. Bij een overschrijving is dat pas na de betaling.') : '',
            isWithLater.value ? $t('{webshop} begon later met verkopen en had dus minder dagen. Daarom zie je geen verschil in procent.', { webshop: comparedOrders.value!.name }) : '',
            isWithWebshop.value && comparedOrders.value && !isWithLater.value ? $t('Van {webshop} tellen de bestellingen tot evenveel dagen na de eerste bestelling.', { webshop: comparedOrders.value.name }) : '',
            comparedOrders.value && isOutdated.value ? $t('De nieuwste bestellingen van {webshop} konden niet geladen worden.', { webshop: comparedOrders.value.name }) : '',
            // Why the articles do not add up to the revenue
            data.some(order => order.deliveryPrice || order.administrationFee) ? $t('De omzet bevat ook leverings- en administratiekosten, de bedragen per artikel niet.') : '',
            data.some(order => order.appliedPercentageDiscount || order.fixedDiscount) ? $t('Een korting op de hele bestelling is afgetrokken van de omzet, maar niet van de bedragen per artikel.') : '',
        ].filter(Boolean).join(' ');
    });

    return { rowType, showsScans, categories, hasCategories, canClearItems, highestProduct, getCategoryTotal, formatMissingScans, optionMenus, moments, answers, paymentStatuses, paymentMethods, discountCodes, footnote };
}
