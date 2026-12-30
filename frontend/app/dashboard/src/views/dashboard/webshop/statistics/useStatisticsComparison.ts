import { reportBrowserException } from '@stamhoofd/components/errors/reportCaughtException';
import { formDisplayError } from '@stamhoofd/components/errors/useErrors';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { DropdownOption } from '@stamhoofd/ui/inputs/DropdownOption.ts';
import type { PrivateOrderWithTickets } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, ref, watch } from 'vue';
import type { WebshopManager } from '../WebshopManager';
import type { StatisticsChoice } from './StatisticsChoice';
import { useComparableWebshops, useComparedWebshop } from './useComparedWebshop';
import { useSimilarWebshop } from './useSimilarWebshop';
import type { useStatisticsFilters } from './useStatisticsFilters';
import type { useStatisticsPeriod } from './useStatisticsPeriod';
import { isInRange } from './useStatisticsPeriod';
import type { useStatisticsPreferences } from './useStatisticsPreferences';
import type { ItemScope, StatisticsTotals } from './webshopStatistics';
import { getDaysBetween, getOrderRange, getTotals, shiftDate, StatisticsPeriod } from './webshopStatistics';

export type ComparedOrders = {
    name: string;
    orders: PrivateOrderWithTickets[];
    scope: ItemScope;
    /** By how many days the orders move to be at the same moment as the orders of this webshop. */
    shiftDays: number;
};

/** Compares the statistics with an earlier period or another webshop. */
export function useStatisticsComparison({ webshopManager, orders, now, preferences: { preferences, savePreferences }, filters, period: { period, periodRange } }: {
    webshopManager: WebshopManager;
    orders: Readonly<Ref<PrivateOrderWithTickets[] | null>>;
    now: Readonly<Ref<Date>>;
    preferences: Pick<ReturnType<typeof useStatisticsPreferences>, 'preferences' | 'savePreferences'>;
    filters: Pick<ReturnType<typeof useStatisticsFilters>, 'scope' | 'filtered' | 'applyFilter' | 'isGeneral' | 'hasPaymentStatusFilter'>;
    period: Pick<ReturnType<typeof useStatisticsPeriod>, 'period' | 'periodRange'>;
}) {
    const { scope, filtered, applyFilter, hasPaymentStatusFilter } = filters;
    const webshops = useComparableWebshops(webshopManager.preview.id);
    // Compared with until the user makes a choice, so nobody has to discover that comparing is possible
    const { similarWebshopId, findSimilarWebshop } = useSimilarWebshop(webshops);

    /**
     * Another webshop has other pick-up methods, questions and dates, so many filters would give wrong numbers there. The
     * article filter also works there: a duplicated webshop keeps the ids of its articles.
     */
    const canCompareWebshops = filters.isGeneral;
    /** Older orders are paid by now. Comparing would look as if more has to be paid than back then. */
    const blockedText = computed(() => {
        if (hasPaymentStatusFilter.value) {
            return $t('Vergelijken kan niet met een filter op betaalstatus: vroegere bestellingen zijn intussen vaker betaald.');
        }
        return canCompareWebshops.value ? undefined : $t('Vergelijken met een andere webshop kan niet met deze filter.');
    });
    /** The user chose to compare, but that does not work with the filter. */
    const isBlocked = computed(() => {
        const { comparison } = preferences.value;
        return comparison?.startsWith('webshop:')
            ? !canCompareWebshops.value && webshops.value.some(webshop => `webshop:${webshop.id}` === comparison)
            : hasPaymentStatusFilter.value && period.value !== StatisticsPeriod.All && !!comparison && comparison !== 'none';
    });
    const canCompare = computed(() => period.value !== StatisticsPeriod.All || webshops.value.length > 0);

    const options = computed((): DropdownOption<string>[] => [
        { value: 'none', label: $t('Niet vergelijken') },
        ...(period.value === StatisticsPeriod.All || hasPaymentStatusFilter.value
            ? []
            : [
                    { value: 'previous', label: $t('Vorige periode') },
                    { value: 'year', label: $t('Zelfde periode vorig jaar') },
                ]),
        ...(canCompareWebshops.value ? webshops.value : []).map(webshop => ({
            value: `webshop:${webshop.id}`,
            label: webshop.meta.name,
            description: $t('Webshop van {year}', { year: Formatter.year(webshop.createdAt) }),
        })),
    ]);

    /** A choice that is not possible with the current period or filters comes back once it is. */
    const comparison = computed({
        get: () => {
            const chosen = preferences.value.comparison ?? (similarWebshopId.value ? `webshop:${similarWebshopId.value}` : 'none');
            return options.value.find(option => option.value === chosen)?.value ?? 'none';
        },
        set: comparison => savePreferences({ comparison }),
    });
    const isAutomatic = computed(() => comparison.value !== 'none' && !preferences.value.comparison);
    const comparedWebshopId = computed(() => comparison.value.startsWith('webshop:') ? comparison.value.substring('webshop:'.length) : null);
    const { compared, loading } = useComparedWebshop(webshops, comparedWebshopId, (error) => {
        if (isAutomatic.value) {
            // The user did not ask for it
            similarWebshopId.value = null;
            reportBrowserException('browser.dashboard.webshop_statistics_view', error);
            return;
        }
        Toast.fromError(formDisplayError(error)).show();
        // Not saved, so the next visit tries again
        preferences.value = { ...preferences.value, comparison: 'none' };
    });

    /** What the numbers and the chart are compared with. Another webshop only replaces it once it is loaded, so they change once. */
    const activeComparison = ref('none');
    const isWithWebshop = computed(() => activeComparison.value.startsWith('webshop:'));
    watch([comparison, compared], () => {
        if (!comparedWebshopId.value || compared.value?.id === comparedWebshopId.value) {
            activeComparison.value = comparison.value;
        }
    });

    watch(compared, (compared) => {
        // Such as a webshop that was only made to try something
        if (compared && !compared.orders.length && isAutomatic.value) {
            similarWebshopId.value = null;
        }
    });

    /** Whether the other webshop never had the chosen articles. A zero would then look as if it sold none of them. */
    const isMissingArticles = computed(() => {
        const itemScope = scope.value;
        if (!compared.value || !itemScope) {
            return false;
        }
        const { webshop, orders } = compared.value;
        return !webshop?.products.some(product => itemScope(product)) && !orders.some(order => order.data.cart.items.some(item => itemScope(item.product, item.productPrice.id)));
    });

    // Nothing is compared when the webshop that was chosen automatically does not have the articles, or before the first order
    const name = computed(() => comparison.value === 'none' || (isAutomatic.value && (isMissingArticles.value || !orders.value?.length)) ? null : options.value.find(option => option.value === comparison.value)?.label);

    /** Two webshops are compared by the number of days since their first order. */
    const comparedOrders = computed((): ComparedOrders | null => {
        if (isWithWebshop.value) {
            if (!compared.value || isMissingArticles.value) {
                return null;
            }
            const start = getOrderRange(orders.value ?? [])?.start;
            if (!start) {
                // Without a first order it is not known up to which day the other webshop counts
                return null;
            }
            const otherStart = getOrderRange(compared.value.orders)?.start;
            return { name: compared.value.name, orders: applyFilter(compared.value.orders, scope.value), scope: scope.value, shiftDays: otherStart ? getDaysBetween(otherStart, start) : 0 };
        }
        const range = periodRange.value;
        if (activeComparison.value === 'none' || !range) {
            return null;
        }
        const previousStart = activeComparison.value === 'year'
            ? Formatter.luxon(range.start).minus({ years: 1 }).toJSDate()
            : Formatter.luxon(range.start).minus({ days: getDaysBetween(range.start, range.end) + 1 }).toJSDate();
        const shiftDays = getDaysBetween(previousStart, range.start);
        return {
            name: activeComparison.value === 'year' ? $t('Vorig jaar') : $t('Vorige periode'),
            // After today, the orders of this period would follow, which are already in the chart
            orders: filtered.value.filter(order => order.createdAt < range.start || shiftDate(order.createdAt, shiftDays) <= now.value),
            scope: scope.value,
            shiftDays,
        };
    });

    /** The last day after today that the comparison has orders for. A period looks as far ahead as it looks back. */
    const availableFutureEnd = computed((): Date | null => {
        if (!comparedOrders.value || (periodRange.value && periodRange.value.end < now.value)) {
            return null;
        }
        const { orders, shiftDays } = comparedOrders.value;
        const today = Formatter.luxon(now.value).endOf('day').toJSDate();
        const limit = periodRange.value ? shiftDate(today, getDaysBetween(periodRange.value.start, periodRange.value.end) + 1) : null;
        const future = orders.map(order => shiftDate(order.createdAt, shiftDays)).filter(date => date > now.value && (!limit || date <= limit));
        return future.length ? Formatter.luxon(new Date(future.reduce((last, date) => Math.max(last, date.getTime()), 0))).endOf('day').toJSDate() : null;
    });
    const showsFuture = computed(() => preferences.value.future ?? true);
    const futureToggle = computed((): StatisticsChoice['toggle'] => availableFutureEnd.value
        ? { label: $t('Toon ook na vandaag'), checked: showsFuture.value, change: future => savePreferences({ future }) }
        : undefined);

    /** Totals up to the same moment, so a webshop that is still open is not compared with the final result of last year. */
    const comparedTotals = computed((): StatisticsTotals | null => {
        if (!comparedOrders.value) {
            return null;
        }
        const { orders, scope, shiftDays } = comparedOrders.value;
        return getTotals(orders.filter((order) => {
            const date = shiftDate(order.createdAt, shiftDays);
            return date <= now.value && isInRange(date, periodRange.value);
        }), scope);
    });

    const isSearching = ref(true);

    /** Looks for a webshop to compare with, unless the user already made a choice. */
    async function findWebshop() {
        try {
            if (!preferences.value.comparison) {
                await findSimilarWebshop(await webshopManager.loadWebshopIfNeeded(false), webshopManager.preview.createdAt);
            }
        } finally {
            isSearching.value = false;
        }
    }

    return {
        comparison,
        options,
        canCompare,
        name,
        loading,
        isBlocked,
        blockedText,
        /** The webshop that the user chose does not have the articles of the filter. */
        webshopWithoutArticles: computed(() => compared.value && isMissingArticles.value && !isAutomatic.value ? compared.value.name : null),
        isWithWebshop,
        /** The newest orders of the other webshop could not be downloaded. */
        isOutdated: computed(() => isWithWebshop.value && !!compared.value?.isOutdated),
        comparedOrders,
        comparedTotals,
        /** The other webshop started later, so it had fewer days to sell something. */
        isWithLater: computed(() => isWithWebshop.value && !!comparedOrders.value && comparedOrders.value.shiftDays < 0),
        futureToggle,
        /** Until when the chart continues after today, or null. */
        futureEnd: computed(() => showsFuture.value ? availableFutureEnd.value : null),
        /** The same choice, in the menu of the period. */
        choice: computed((): StatisticsChoice => ({
            label: $t('Vergelijken met'),
            options: options.value,
            selected: comparison.value,
            choose: value => comparison.value = value,
            icon: 'sync',
            searchable: options.value.length > 10,
            toggle: futureToggle.value,
        })),
        findWebshop,
        isReady: computed(() => !isSearching.value && !loading.value),
    };
}
