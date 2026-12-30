<template>
    <STView :title="$t('%Pa')" class="background webshop-statistics-view" data-testid="webshop-statistics-view">
        <template #navigation-right>
            <STTag v-if="isReady" v-tooltip="updatedText" icon="dot" :variant="isLive ? 'success' : undefined" :label="isLive ? $t('Live') : updatedText || $t('Offline')" :icon-label="isLive ? updatedText : $t('Offline')" data-testid="statistics-live" />
        </template>
        <template #title>
            <div class="statistics-header">
                <STTitle class="style-navigation-title">
                    {{ $t('%Pa') }}
                </STTitle>
                <div v-if="orders || !failed" ref="controls" class="statistics-controls" :data-loading="isReady ? undefined : ''">
                    <STFilterButton v-if="canFilter" ref="filterButton" @click="openFilter" />
                    <StatisticsDropdownButton v-model="period" :options="periodOptions" icon="calendar" :label="$t('%Ah')" :text="customRangeText" :range="customRange" :next="comparisonOptions.length > 1 ? comparisonChoice : undefined" />
                    <StatisticsDropdownButton v-if="display" v-model="display" :options="displayOptions" icon="stats" :label="$t('Weergave')" />
                    <span v-if="canCompare" v-tooltip="comparisonOptions.length === 1 ? blockedComparisonText : comparisonName ? undefined : $t('Vergelijken met')" class="comparison">
                        <StatisticsDropdownButton v-model="comparison" :options="comparisonOptions" :icon="comparisonName ? undefined : 'sync'" :icon-only="!comparisonName" :label="$t('Vergelijken met')" :text="$t('vs {name}', { name: comparisonName ?? '' })" :searchable="comparisonOptions.length > 10" :disabled="comparisonOptions.length === 1" :loading="loadingComparison" :toggle="futureToggle" />
                    </span>
                </div>
            </div>
        </template>

        <ListFilterPills class="active-filters" :filter="activeFilters" @add="editFilter" />

        <STEmptyState v-if="failed && !orders" icon="stats" :title="$t('De statistieken konden niet geladen worden')" :description="errorText" data-testid="statistics-failed">
            <template #actions>
                <STButton variant="outline" size="small" @click="retry">
                    {{ $t('%1EU') }}
                </STButton>
            </template>
        </STEmptyState>

        <template v-else>
            <div class="statistics-section">
                <STMessageBox v-if="isReady && isComparisonBlocked">
                    {{ blockedComparisonText }}
                </STMessageBox>
                <STMessageBox v-else-if="isReady && compared && isMissingArticles && !isAutomaticComparison">
                    {{ $t('{webshop} heeft de artikels uit je filter niet, dus je kan niet vergelijken. Enkel een gedupliceerde webshop heeft dezelfde artikels.', { webshop: compared.name }) }}
                </STMessageBox>

                <StatisticsMetrics v-model="metric" :metrics="metrics" :loading="!isReady">
                    <template v-if="isSlow" #loading>
                        <StatisticsLoading :progress="progress" :has-tickets="webshopManager.preview.meta.ticketType !== WebshopTicketType.None" />
                    </template>

                    <STEmptyState v-if="!chart || (!selected.length && metric !== StatisticsMetric.Scans)" icon="stats" :title="emptyText">
                        <template v-if="activeFilterCount || period !== StatisticsPeriod.All" #actions>
                            <STButton v-if="activeFilterCount" variant="outline" size="small" @click="clearFilter">
                                {{ $t('%aFY') }}
                            </STButton>
                            <STButton v-else variant="outline" size="small" @click="period = StatisticsPeriod.All">
                                {{ $t('Toon alles') }}
                            </STButton>
                        </template>
                    </STEmptyState>

                    <IntervalChart v-else v-bind="chart" :animated="animated" />
                </StatisticsMetrics>
            </div>

            <template v-if="!isReady">
                <template v-for="index of 2" :key="index">
                    <STSeparator />
                    <StatisticsRowsSkeleton />
                </template>
            </template>

            <template v-else>
                <template v-for="category of categories" :key="category.id">
                    <STSeparator />
                    <StatisticsTitle :title="hasCategories ? category.name : showsScans ? $t('%V1') : $t('%Rv')" :filtered="canClearItems" :selectable="hasCategories && !canClearItems" data-testid="statistics-items-title" @clear="clearItemFilter" @select="selectArticles(category.articles)">
                        <template v-if="getCategoryTotal(category)">
                            <StatisticsRing v-if="category.total.maximum" :progress="category.total.amount / category.total.maximum" :label="$t('%V1')" />
                            <StatisticsOccupancy v-else-if="category.total.occupancy" :occupancy="category.total.occupancy" />
                        </template>
                    </StatisticsTitle>
                    <STSecondaryText v-if="getCategoryTotal(category)" :label="getCategoryTotal(category)" class="subtitle" data-testid="statistics-category-total" />
                    <StatisticsRows :rows="category.rows" :format-amount="formatItems" :type="showsScans ? 'progress' : rowType" :highest="highestProduct" :total="showsScans ? undefined : { ...category.total, name: hasCategories ? category.name : undefined }" :selectable="category.rows.every(row => row.id)" :selectable-prices="!hasPriceFilter" :format-missing="formatMissingScans" @select="row => selectArticles([row])" @select-price="selectPrice" />
                </template>

                <template v-for="menu of optionMenus" :key="menu.id">
                    <STSeparator />
                    <STTitle :level="2">
                        {{ menu.name }}
                    </STTitle>
                    <StatisticsRows :rows="menu.rows" :format-amount="formatItems" data-testid="statistics-option-menu" />
                </template>

                <template v-if="moments.rows.length > 1">
                    <STSeparator />
                    <STTitle :level="2">
                        {{ $t('Afhalen en leveren') }}
                    </STTitle>
                    <STSecondaryText v-if="moments.day" :label="moments.day" class="subtitle" />
                    <StatisticsRows :rows="moments.rows" :format-amount="formatItems" :type="rowType" />
                </template>

                <template v-for="{ question, rows } of answers" :key="question.record.id">
                    <STSeparator />
                    <StatisticsTitle :title="question.record.name.toString()" :filtered="hasFilter(selectedUIFilter, question.builder)" @clear="selectOption(question.builder, null)" />
                    <StatisticsRows :rows="rows" :format-amount="formatOrders" :type="rowType" :limit="6" selectable data-testid="statistics-answers" @select="row => selectOption(question.builder, row.id)" />
                </template>

                <template v-if="paymentStatuses.length">
                    <STSeparator />
                    <StatisticsTitle :title="$t('%M6')" :filtered="hasFilter(selectedUIFilter, filters.paymentStatus)" @clear="selectOption(filters.paymentStatus, null)" />
                    <StatisticsRows :rows="paymentStatuses" :format-amount="formatOrders" type="price" selectable @select="row => selectOption(filters.paymentStatus, row.id)" data-testid="statistics-payment-status" />
                </template>

                <template v-if="paymentMethods.length">
                    <STSeparator />
                    <StatisticsTitle :title="$t('%M7')" :filtered="hasFilter(selectedUIFilter, filters.paymentMethod)" @clear="selectOption(filters.paymentMethod, null)" />
                    <StatisticsRows :rows="paymentMethods" :format-amount="formatOrders" type="price" selectable data-testid="statistics-payment-methods" @select="row => selectOption(filters.paymentMethod, row.id)" />
                </template>

                <template v-if="discountCodes.length">
                    <STSeparator />
                    <StatisticsTitle :title="$t('%QM')" :filtered="hasFilter(selectedUIFilter, filters.discountCode)" @clear="selectOption(filters.discountCode, null)" />
                    <STSecondaryText :label="$t('Alle bestellingen met deze code, niet enkel de korting')" class="subtitle" />
                    <StatisticsRows :rows="discountCodes" :format-amount="formatOrders" :type="rowType" selectable data-testid="statistics-discount-codes" @select="row => selectOption(filters.discountCode, row.id)" />
                </template>

                <STSeparator />
                <STSecondaryText :label="footnote" data-testid="statistics-footnote" />
            </template>
        </template>
    </STView>
</template>

<script lang="ts" setup>
import { reportBrowserException, reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { formDisplayError } from '@stamhoofd/components/errors/useErrors';
import ListFilterPills from '@stamhoofd/components/filters/components/ListFilterPills.vue';
import { useListFilter } from '@stamhoofd/components/filters/components/useListFilter.ts';
import { GroupUIFilter } from '@stamhoofd/components/filters/GroupUIFilter.ts';
import type { MultipleChoiceFilterBuilder } from '@stamhoofd/components/filters/MultipleChoiceUIFilter.ts';
import { MultipleChoiceUIFilterOption } from '@stamhoofd/components/filters/MultipleChoiceUIFilter.ts';
import type { RelationFilterBuilder } from '@stamhoofd/components/filters/RelationUIFilter.ts';
import type { UIFilter } from '@stamhoofd/components/filters/UIFilter.ts';
import IntervalChart from '@stamhoofd/components/views/IntervalChart.vue';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import { markReviewMoment } from '@stamhoofd/frontend-application/markReviewMoment';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { PrivateOrderWithTickets } from '@stamhoofd/structures';
import { compileToInMemoryFilter, isEmptyFilter, PaymentMethodHelper, ProductType, Version, WebshopTicketType } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STFilterButton from '@stamhoofd/ui/actions/STFilterButton.vue';
import STEmptyState from '@stamhoofd/ui/feedback/STEmptyState.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import type { DropdownOption } from '@stamhoofd/ui/inputs/DropdownOption.ts';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STView from '@stamhoofd/ui/layout/STView.vue';
import STTag from '@stamhoofd/ui/typography/STTag.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { Formatter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, triggerRef, useTemplateRef, watch } from 'vue';
import { isSyncAccessDenied, isSyncCancelled, syncFailureKind } from '../repositories/syncProgress';
import type { WebshopManager } from '../WebshopManager';
import { clearItems, getStatisticsFilterBuilders, hasFilter, splitStatisticsFilter, toggleItems, toggleOption } from './getStatisticsFilterBuilders';
import type { StatisticsProgress } from './loadStatisticsOrders';
import { getFingerprint, getStatisticsVersion, loadStatisticsOrders } from './loadStatisticsOrders';

import type { StatisticsChoice } from './StatisticsChoice';
import StatisticsDropdownButton from './StatisticsDropdownButton.vue';
import StatisticsLoading from './StatisticsLoading.vue';
import StatisticsMetrics from './StatisticsMetrics.vue';
import StatisticsOccupancy from './StatisticsOccupancy.vue';
import StatisticsRing from './StatisticsRing.vue';
import StatisticsTitle from './StatisticsTitle.vue';
import StatisticsRows from './StatisticsRows.vue';
import StatisticsRowsSkeleton from './StatisticsRowsSkeleton.vue';
import { getAnswerFilterOptions, getAnswerOptions, getAnswerRows, getStatisticsFilterCompilers } from './statisticsQuestions';
import { useLiveUpdates } from './useLiveUpdates';
import { useSimilarWebshop } from './useSimilarWebshop';
import { useComparableWebshops, useStatisticsComparison } from './useStatisticsComparison';
import { useStatisticsPreferences } from './useStatisticsPreferences';
import type { DateRange, ItemScope, StatisticsCategory, StatisticsTotals } from './webshopStatistics';
import { getAvailableIntervals, getChange, getCheckoutMoments, getCountedProducts, getDaysBetween, getDefaultInterval, getDiscountCodes, getMetricValue, getOccupancy, getOptionMenus, getOrderRange, getPaymentMethods, getPaymentStatuses, getProductsByCategory, getScanRange, getScansByCategory, getSeries, getTotalCapacity, getTotalMoments, getTotals, formatShare, hasSeveralCategories, shiftDate, StatisticsInterval, StatisticsMetric, StatisticsPeriod } from './webshopStatistics';

const props = defineProps<{ webshopManager: WebshopManager }>();

const context = useContext();

/** All orders that count, before the period and the filters. */
const orders = shallowRef<PrivateOrderWithTickets[] | null>(null);
const webshop = shallowRef(props.webshopManager.webshop);
const ticketsLoaded = ref(false);
const failed = ref(false);
const errorText = ref('');

const { preferences, loadPreferences, savePreferences } = useStatisticsPreferences(props.webshopManager.preview.id);

// Filters

const filters = shallowRef(getStatisticsFilterBuilders(webshop.value ?? props.webshopManager.preview));
const selectedUIFilter = ref(null) as Ref<UIFilter | null>;
let filteredWebshop = getFilteredWebshop();

/** Everything of the webshop that the filters are about: not the stock, seats and time slots that are taken, which change with every order. */
function getFilteredWebshop() {
    return JSON.stringify((webshop.value ?? props.webshopManager.preview).encode({ version: Version }), (key, value) => /stock|updatedAt|reservedSeats|usedOrders|usedPersons/i.test(key) ? undefined : value);
}

/** A filter in use belongs to its builders, so those are only replaced when there is none. */
function refreshFilters() {
    const latest = getFilteredWebshop();
    if (latest !== filteredWebshop && isEmptyFilter(selectedUIFilter.value?.build() ?? null)) {
        filteredWebshop = latest;
        selectedUIFilter.value = null;
        filters.value = getStatisticsFilterBuilders(webshop.value ?? props.webshopManager.preview);
    }
}
watch(webshop, refreshFilters);

/** The webshop can have new articles since the last filter was cleared. */
function openFilter(event: MouseEvent) {
    refreshFilters();
    return editFilter(event);
}

const { canFilter, activeFilterCount, editFilter, clearFilter } = useListFilter({ filterBuilders: () => filters.value.builders, selectedUIFilter });
/** Also shown on a phone, unlike above a table: a tap on a row sets a filter, and every number is then about something else. */
const activeFilters = computed(() => selectedUIFilter.value instanceof GroupUIFilter && selectedUIFilter.value.filters.length ? selectedUIFilter.value : null);

const activeFilter = computed(() => splitStatisticsFilter(selectedUIFilter.value, filters.value));
const scope = computed(() => activeFilter.value.scope);

function applyFilter(orders: PrivateOrderWithTickets[], itemScope: ItemScope) {
    const { orders: filter } = activeFilter.value;
    const matches = isEmptyFilter(filter) ? null : compileToInMemoryFilter(filter, getStatisticsFilterCompilers(filters.value.questions));
    return orders.filter(order => (!matches || matches(order)) && (!itemScope || order.data.cart.items.some(item => itemScope(item.product, item.productPrice.id))));
}

const controls = useTemplateRef<HTMLElement>('controls');
const filtered = computed(() => applyFilter(orders.value ?? [], scope.value));

function selectArticles(articles: { id: string; name: string }[]) {
    selectItems(filters.value.items.article, articles);
}

function selectPrice(price: { id: string; name: string }) {
    if (filters.value.items.price) {
        selectItems(filters.value.items.price, [price]);
    }
}

function selectItems(builder: RelationFilterBuilder<string>, options: { id: string; name: string }[]) {
    changeFilter(filter => toggleItems(filter, filters.value.items, builder, options));
}

function clearItemFilter() {
    changeFilter(filter => clearItems(filter, filters.value.items));
}

function selectOption(builder: MultipleChoiceFilterBuilder, value: string | null) {
    changeFilter(filter => toggleOption(filter, builder, value));
}

function changeFilter(change: (filter: GroupUIFilter) => void) {
    selectedUIFilter.value ??= filters.value.builders[0].create();
    change(selectedUIFilter.value as GroupUIFilter);
    // The row is below the numbers and the chart that change
    controls.value?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

// Period

const period = computed({
    get: () => {
        const period = preferences.value.period ?? StatisticsPeriod.All;
        // The dates are only for the webshop they were chosen in
        return period === StatisticsPeriod.Custom && !preferences.value.range ? StatisticsPeriod.All : period;
    },
    set: period => savePreferences({ period }),
});
const periodOptions: DropdownOption<StatisticsPeriod>[] = [
    { value: StatisticsPeriod.All, label: $t('%bW') },
    { value: StatisticsPeriod.Today, label: $t('%gd') },
    { value: StatisticsPeriod.Week, label: $t('7 dagen') },
    { value: StatisticsPeriod.Month, label: $t('1 maand') },
    { value: StatisticsPeriod.Quarter, label: $t('3 maanden') },
    { value: StatisticsPeriod.HalfYear, label: $t('6 maanden') },
    { value: StatisticsPeriod.Year, label: $t('1 jaar') },
];

/** The start of the day, for a page that stays open after midnight. */
const today = ref(getToday());

function getToday() {
    return Formatter.luxon().startOf('day').toMillis();
}

/** The moment up to which the numbers count, for a page that stays open. */
const now = ref(new Date());

function getPeriodRange(period: StatisticsPeriod): DateRange | null {
    const { range } = preferences.value;
    const start = Formatter.luxon(new Date(today.value));
    const end = start.endOf('day').toJSDate();
    switch (period) {
        case StatisticsPeriod.All: return null;
        case StatisticsPeriod.Custom: return range ? { start: Formatter.luxon(range.start).startOf('day').toJSDate(), end: Formatter.luxon(range.end).endOf('day').toJSDate() } : null;
        case StatisticsPeriod.Today: return { start: start.toJSDate(), end };
        case StatisticsPeriod.Week: return { start: start.minus({ days: 6 }).toJSDate(), end };
        case StatisticsPeriod.Month: return { start: start.minus({ months: 1 }).toJSDate(), end };
        case StatisticsPeriod.Quarter: return { start: start.minus({ months: 3 }).toJSDate(), end };
        case StatisticsPeriod.HalfYear: return { start: start.minus({ months: 6 }).toJSDate(), end };
        case StatisticsPeriod.Year: return { start: start.minus({ years: 1 }).toJSDate(), end };
    }
}

const periodRange = computed(() => getPeriodRange(period.value));

const customRangeText = computed(() => period.value === StatisticsPeriod.Custom && periodRange.value ? Formatter.dateRangeShort(periodRange.value.start, periodRange.value.end) : undefined);
const customRange = computed((): StatisticsChoice['range'] => {
    const end = Formatter.luxon(new Date(today.value)).endOf('day').toJSDate();
    return {
        label: $t('%1cz'),
        description: customRangeText.value,
        // Starts with what is shown now
        initial: periodRange.value ?? { start: getOrderRange(orders.value ?? [])?.start ?? end, end },
        max: end,
        choose: range => savePreferences({ period: StatisticsPeriod.Custom, range }),
    };
});

function isInRange(date: Date, range: DateRange | null) {
    return !range || (date >= range.start && date <= range.end);
}

/** The orders all numbers on this page are about. */
const selected = computed(() => filtered.value.filter(order => isInRange(order.createdAt, periodRange.value)));

const emptyText = computed(() => {
    if (metric.value === StatisticsMetric.Scans) {
        return period.value === StatisticsPeriod.All ? $t('Er is niets gescand') : $t('Er is niets gescand in deze periode');
    }
    if (!orders.value?.length) {
        return $t('Er zijn nog geen bestellingen');
    }
    if (activeFilterCount.value) {
        return period.value === StatisticsPeriod.All ? $t('Er zijn geen bestellingen met deze filters') : $t('Er zijn geen bestellingen in deze periode met deze filters');
    }
    return $t('Er zijn geen bestellingen in deze periode');
});

// Comparison

const webshops = useComparableWebshops(props.webshopManager.preview.id);
// Compared with until the user makes a choice, so nobody has to discover that comparing is possible
const { similarWebshopId, findSimilarWebshop } = useSimilarWebshop(webshops);

/**
 * Another webshop has other pick-up methods, questions and dates, so many filters would give wrong numbers there. The
 * article filter also works there: a duplicated webshop keeps the ids of its articles.
 */
const canCompareWebshops = computed(() => activeFilter.value.isGeneral && !hasPaymentStatusFilter.value);
/** Older orders are paid by now. Comparing would look as if more has to be paid than back then. */
const hasPaymentStatusFilter = computed(() => hasFilter(selectedUIFilter.value, filters.value.paymentStatus));
const blockedComparisonText = computed(() => {
    if (hasPaymentStatusFilter.value) {
        return $t('Vergelijken kan niet met een filter op betaalstatus: vroegere bestellingen zijn intussen vaker betaald.');
    }
    return canCompareWebshops.value ? undefined : $t('Vergelijken met een andere webshop kan niet met deze filter.');
});
/** The user chose to compare, but that does not work with the filter. */
const isComparisonBlocked = computed(() => {
    const { comparison } = preferences.value;
    return comparison?.startsWith('webshop:')
        ? !canCompareWebshops.value && webshops.value.some(webshop => `webshop:${webshop.id}` === comparison)
        : hasPaymentStatusFilter.value && period.value !== StatisticsPeriod.All && !!comparison && comparison !== 'none';
});
const canCompare = computed(() => period.value !== StatisticsPeriod.All || webshops.value.length > 0);

const comparisonOptions = computed((): DropdownOption<string>[] => [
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
        return comparisonOptions.value.find(option => option.value === chosen)?.value ?? 'none';
    },
    set: comparison => savePreferences({ comparison }),
});
const isAutomaticComparison = computed(() => comparison.value !== 'none' && !preferences.value.comparison);
const comparisonChoice = computed((): StatisticsChoice => ({
    label: $t('Vergelijken met'),
    options: comparisonOptions.value,
    selected: comparison.value,
    choose: value => comparison.value = value,
    icon: 'sync',
    searchable: comparisonOptions.value.length > 10,
    toggle: futureToggle.value,
}));
// Nothing is compared when the webshop that was chosen automatically does not have the articles, or before the first order
const comparisonName = computed(() => comparison.value === 'none' || (isAutomaticComparison.value && (isMissingArticles.value || !orders.value?.length)) ? null : comparisonOptions.value.find(option => option.value === comparison.value)?.label);
const comparedWebshopId = computed(() => comparison.value.startsWith('webshop:') ? comparison.value.substring('webshop:'.length) : null);
const { compared, loading: loadingComparison } = useStatisticsComparison(webshops, comparedWebshopId, (error) => {
    if (isAutomaticComparison.value) {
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
const isComparedWithWebshop = computed(() => activeComparison.value.startsWith('webshop:'));
watch([comparison, compared], () => {
    if (!comparedWebshopId.value || compared.value?.id === comparedWebshopId.value) {
        activeComparison.value = comparison.value;
    }
});

watch(compared, (compared) => {
    // Such as a webshop that was only made to try something
    if (compared && !compared.orders.length && isAutomaticComparison.value) {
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

/**
 * The orders to compare with, and by how many days they move to be at the same moment as the orders of this webshop. Two
 * webshops are compared by the number of days since their first order.
 */
const comparedOrders = computed((): { name: string; orders: PrivateOrderWithTickets[]; scope: ItemScope; shiftDays: number } | null => {
    if (isComparedWithWebshop.value) {
        if (!compared.value || isMissingArticles.value) {
            return null;
        }
        const others = applyFilter(compared.value.orders, scope.value);
        const start = getOrderRange(orders.value ?? [])?.start;
        if (!start) {
            // Without a first order it is not known up to which day the other webshop counts
            return null;
        }
        const otherStart = getOrderRange(compared.value.orders)?.start;
        const shiftDays = otherStart ? getDaysBetween(otherStart, start) : 0;
        return { name: compared.value.name, orders: others, scope: scope.value, shiftDays };
    }
    const range = periodRange.value;
    if (activeComparison.value === 'none' || !range) {
        return null;
    }
    const previousStart = activeComparison.value === 'year'
        ? Formatter.luxon(range.start).minus({ years: 1 }).toJSDate()
        : Formatter.luxon(range.start).minus({ days: getDaysBetween(range.start, range.end) + 1 }).toJSDate();
    return {
        name: activeComparison.value === 'year' ? $t('Vorig jaar') : $t('Vorige periode'),
        orders: filtered.value,
        scope: scope.value,
        shiftDays: getDaysBetween(previousStart, range.start),
    };
});

/** The last day after today that the comparison has orders for. A period looks as far ahead as it looks back. */
const comparedFutureEnd = computed((): Date | null => {
    if (!comparedOrders.value) {
        return null;
    }
    const { orders, shiftDays } = comparedOrders.value;
    const today = Formatter.luxon(now.value).endOf('day').toJSDate();
    if (periodRange.value && periodRange.value.end < now.value) {
        return null;
    }
    // After the previous period comes this period, which is already in the chart
    const ahead = activeComparison.value === 'previous' ? 0 : periodRange.value ? getDaysBetween(periodRange.value.start, periodRange.value.end) + 1 : Infinity;
    const limit = ahead === Infinity ? null : shiftDate(today, ahead);
    const future = orders.map(order => shiftDate(order.createdAt, shiftDays)).filter(date => date > now.value && (!limit || date <= limit));
    return future.length ? Formatter.luxon(new Date(future.reduce((last, date) => Math.max(last, date.getTime()), 0))).endOf('day').toJSDate() : null;
});
const showsFuture = computed(() => preferences.value.future ?? true);
const futureToggle = computed((): StatisticsChoice['toggle'] => comparedFutureEnd.value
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

/** The other webshop started later, so it had fewer days to sell something. */
const isComparedWithLater = computed(() => isComparedWithWebshop.value && !!comparedOrders.value && comparedOrders.value.shiftDays < 0);

// Totals

const metric = computed({
    get: () => {
        const metric = preferences.value.metric ?? StatisticsMetric.Revenue;
        // Without scans, their total is gone
        return metric === StatisticsMetric.Scans && !hasScannedTickets.value ? StatisticsMetric.Revenue : metric;
    },
    set: metric => savePreferences({ metric }),
});
const totals = computed(() => getTotals(selected.value, scope.value));
const ordersToday = computed(() => {
    const range = getPeriodRange(StatisticsPeriod.Today);
    return selected.value.filter(order => isInRange(order.createdAt, range)).length;
});
// The tickets of all orders that were scanned in this period: who came does not depend on when the ticket was ordered
const scanTotals = computed(() => getTotals(filtered.value, scope.value, periodRange.value));
const showsScans = computed(() => metric.value === StatisticsMetric.Scans && ticketsLoaded.value && !!scanCategories.value.length);
// Before the event starts, a zero for the scanned tickets says nothing. After it, the total stays with every filter.
const hasScannedTickets = computed(() => !!orders.value?.some(order => order.tickets.some(ticket => ticket.scannedAt)));

function formatMetric(value: number, metric: StatisticsMetric) {
    return metric === StatisticsMetric.Revenue || metric === StatisticsMetric.Average ? Formatter.price(value) : Formatter.integer(value);
}

/** Shortens thousands on the axis, such as € 1,5k. Written in full when the short text would not be exact. */
function formatAxis(value: number, metric: StatisticsMetric) {
    const isPrice = metric === StatisticsMetric.Revenue || metric === StatisticsMetric.Average;
    const thousands = value / (isPrice ? 1000_0000 : 1000);
    if (thousands < 1 || Math.abs(thousands * 100 - Math.round(thousands * 100)) > 0.0001) {
        return formatMetric(value, metric);
    }
    return `${isPrice ? '€\u00A0' : ''}${Formatter.float(thousands, { maximumFractionDigits: 2 })}k`;
}

function getDetail(id: StatisticsMetric): { comparison?: { trend: 'up' | 'down' | 'same'; percentage: number | null }; progress?: { share: number; text: string }; detail?: string; secondDetail?: string } {
    const { openBalance, orders, items, ticketItems } = totals.value;
    const { tickets, scannedTickets, onlyVouchers } = scanTotals.value;
    const openText = openBalance > 0 && !scope.value ? $t('{price} openstaand', { price: Formatter.price(openBalance) }) : undefined;
    if (comparedTotals.value && id !== StatisticsMetric.Scans) {
        const before = getMetricValue(comparedTotals.value, id);
        const value = getMetricValue(totals.value, id);
        const percentage = getChange(value, before);
        return {
            comparison: isComparedWithLater.value ? undefined : { trend: value === before || percentage === 0 ? 'same' : value > before ? 'up' : 'down', percentage },
            detail: formatMetric(before, id),
            secondDetail: id === StatisticsMetric.Revenue ? openText : undefined,
        };
    }
    switch (id) {
        case StatisticsMetric.Revenue:
            return { detail: openText };
        case StatisticsMetric.Orders:
            return ordersToday.value && period.value !== StatisticsPeriod.Today ? { detail: $t('{count} vandaag', { count: Formatter.integer(ordersToday.value) }) } : {};
        case StatisticsMetric.Items:
            if (ticketItems && ticketItems < items) {
                return { detail: formatTickets(ticketItems) };
            }
            return capacity.value ? { progress: getOccupancy(capacity.value, onlyTickets.value), detail: $t('{count} beschikbaar', { count: Formatter.integer(capacity.value.remaining) }) } : {};
        case StatisticsMetric.Average:
            return orders ? { detail: items === orders ? $t('1 artikel') : $t('{count} artikels', { count: Formatter.float(Math.round(items / orders * 10) / 10) }) } : {};
        case StatisticsMetric.Scans:
            return {
                progress: tickets ? { share: scannedTickets / tickets, text: $t('{percentage} gescand', { percentage: formatShare(scannedTickets / tickets) }) } : undefined,
                detail: tickets ? $t('van {total}', { total: (onlyVouchers ? formatItems : formatTickets)(tickets) }) : undefined,
            };
    }
}

const formatTickets = (amount: number) => Formatter.pluralText(amount, $t('ticket'), $t('tickets'));
// Before there are orders, the articles of the webshop tell it
const onlyTickets = computed(() => totals.value.items > 0 ? totals.value.ticketItems === totals.value.items : !!webshop.value?.products.length && webshop.value.products.every(product => product.type === ProductType.Ticket));
// The stock is about all orders, so it says nothing next to the numbers of a period or a part of the orders
const showsStock = computed(() => period.value === StatisticsPeriod.All && isEmptyFilter(activeFilter.value.orders));
const capacity = computed(() => showsStock.value ? getTotalCapacity(getCountedProducts(webshop.value, orders.value ?? []).filter(product => (!scope.value || scope.value(product)) && (!onlyTickets.value || product.type === ProductType.Ticket)), webshop.value, scope.value) : null);

const metrics = computed(() => [
    { id: StatisticsMetric.Revenue, name: $t('%a2i'), testId: 'graph-value' },
    { id: StatisticsMetric.Orders, name: $t('%1JX'), testId: 'statistics-orders-count' },
    { id: StatisticsMetric.Items, name: onlyTickets.value ? $t('Verkochte tickets') : $t('Verkochte artikels'), testId: 'statistics-items-count' },
    { id: StatisticsMetric.Average, name: $t('Per bestelling'), testId: 'statistics-orders-average' },
    ...(hasScannedTickets.value ? [{ id: StatisticsMetric.Scans, name: $t('%V1'), testId: 'statistics-tickets-scanned', detailTestId: 'statistics-tickets-count' }] : []),
].map(item => ({
    ...item,
    value: formatMetric(getMetricValue(item.id === StatisticsMetric.Scans ? scanTotals.value : totals.value, item.id), item.id),
    ...getDetail(item.id),
})));

// Chart

const chartRange = computed((): DateRange | null => {
    if (metric.value === StatisticsMetric.Scans) {
        return getScanRange(filtered.value, scope.value, periodRange.value);
    }
    const futureEnd = showsFuture.value ? comparedFutureEnd.value : null;
    if (periodRange.value) {
        const { start, end } = periodRange.value;
        return { start, end: futureEnd && futureEnd > end ? futureEnd : end };
    }
    const range = getOrderRange(selected.value);
    // Up to the last order without the filters, so it shows when an article was not sold anymore
    const last = getOrderRange(orders.value ?? []);
    if (range && last) {
        range.end = last.end;
    }
    const other = isComparedWithWebshop.value && comparedOrders.value ? getOrderRange(comparedOrders.value.orders) : null;
    if (!range || !other) {
        return range;
    }
    const shiftDays = comparedOrders.value!.shiftDays;
    return {
        start: new Date(Math.min(range.start.getTime(), shiftDate(other.start, shiftDays).getTime())),
        end: new Date(Math.max(range.end.getTime(), futureEnd?.getTime() ?? Math.min(shiftDate(other.end, shiftDays).getTime(), Formatter.luxon().endOf('day').toMillis()))),
    };
});

const canAddUp = computed(() => metric.value !== StatisticsMetric.Average);
const intervals = computed(() => chartRange.value ? getAvailableIntervals(chartRange.value) : []);

/** A running total or an interval. An interval that does not fit the period is replaced by one that does. */
const display = computed({
    get: () => {
        // Two webshops are easiest to compare by what was sold up to each day
        const chosen = metric.value === StatisticsMetric.Scans
            ? preferences.value.scanDisplay ?? 'total'
            : preferences.value.display ?? (isComparedWithWebshop.value ? 'total' : null);
        if (chosen === 'total' ? canAddUp.value : chosen && intervals.value.includes(chosen)) {
            return chosen;
        }
        return chartRange.value ? getDefaultInterval(chartRange.value) : null;
    },
    set: display => savePreferences({ [metric.value === StatisticsMetric.Scans ? 'scanDisplay' : 'display']: display ?? undefined }),
});

const intervalNames: Record<StatisticsInterval, string> = {
    [StatisticsInterval.Quarter]: $t('Per kwartier'),
    [StatisticsInterval.Hour]: $t('Per uur'),
    [StatisticsInterval.Day]: $t('Per dag'),
    [StatisticsInterval.Week]: $t('Per week'),
    [StatisticsInterval.Month]: $t('Per maand'),
    [StatisticsInterval.Year]: $t('%1aT'),
};

const displayOptions = computed((): DropdownOption[] => {
    const options = Formatter.uniqueArray([...intervals.value, ...(display.value && display.value !== 'total' ? [display.value] : [])]);
    return [
        ...Object.values(StatisticsInterval).filter(interval => options.includes(interval)).map(interval => ({ value: interval, label: intervalNames[interval] })),
        ...(canAddUp.value ? [{ value: 'total', label: $t('Opgeteld') }] : []),
    ];
});

function getLabel(date: Date, interval: StatisticsInterval, days: number) {
    const luxon = Formatter.luxon(date);
    switch (interval) {
        case StatisticsInterval.Quarter:
        case StatisticsInterval.Hour:
            return days > 0 ? `${Formatter.weekDayShort(date)} ${Formatter.time(date)}` : Formatter.time(date);
        case StatisticsInterval.Month:
            return `${Formatter.monthShort(luxon.month)} ${luxon.year}`;
        case StatisticsInterval.Year:
            return Formatter.year(date).toString();
        default:
            return `${luxon.day} ${Formatter.monthShort(luxon.month)}${days > 365 ? ` ${luxon.year}` : ''}`;
    }
}

function getTitle(date: Date, interval: StatisticsInterval) {
    switch (interval) {
        case StatisticsInterval.Quarter:
        case StatisticsInterval.Hour:
            return `${Formatter.dateWithDay(date)}, ${Formatter.time(date)}`;
        case StatisticsInterval.Day:
            return Formatter.capitalizeFirstLetter(Formatter.dateWithDay(date));
        case StatisticsInterval.Week:
            return $t('%ZjI', { date: Formatter.date(date, true) });
        case StatisticsInterval.Month:
            return `${Formatter.capitalizeFirstLetter(Formatter.month(date))} ${Formatter.year(date)}`;
        case StatisticsInterval.Year:
            return Formatter.year(date).toString();
    }
}

/** The end of the line that is compared with. It also stops at today for the other webshop, when that is still open. */
function getComparedUntil(shiftDays: number, now: Date) {
    const otherToday = shiftDate(now, shiftDays);
    return showsFuture.value || otherToday < now ? otherToday : now;
}

const chart = computed(() => {
    const range = chartRange.value;
    if (!range || !display.value) {
        return null;
    }
    const cumulative = display.value === 'total';
    const days = getDaysBetween(range.start, range.end);
    // People arrive within a few hours, also when there are several days
    const isScanTotal = cumulative && metric.value === StatisticsMetric.Scans;
    const totalInterval = isScanTotal && days > 0 && days <= 14
        ? StatisticsInterval.Hour
        // A running total of a few months keeps a point per day
        : days > 2 && days <= 400 ? StatisticsInterval.Day : getDefaultInterval(range);
    const interval = display.value !== 'total' ? display.value : totalInterval;
    const { tickets, onlyVouchers } = scanTotals.value;
    // Starts before the first scan, so the line starts at zero
    const lead = interval === StatisticsInterval.Quarter ? { minutes: 15 } : interval === StatisticsInterval.Hour ? { hours: 1 } : { days: 1 };
    const start = isScanTotal ? Formatter.luxon(range.start).minus(lead).toJSDate() : range.start;
    // The rest of today is only shown when the comparison has something there
    const end = (showsFuture.value && comparedFutureEnd.value) || range.end < now.value ? range.end : now.value;
    const options = { metric: metric.value, range: { start, end }, interval, cumulative };
    const { dates: starts, values } = getSeries(metric.value === StatisticsMetric.Scans ? filtered.value : selected.value, { ...options, scope: scope.value, until: now.value, scanPeriod: periodRange.value });
    const dates = cumulative ? getTotalMoments(starts, interval, end, now.value) : starts;
    const other = metric.value === StatisticsMetric.Scans ? null : comparedOrders.value;
    const scanShares = isScanTotal ? values.map(value => value === null ? null : value / tickets * 100) : [];
    return {
        label: !other ? metrics.value.find(m => m.id === metric.value)?.name ?? '' : isComparedWithWebshop.value ? props.webshopManager.preview.meta.name : $t('Deze periode'),
        labels: dates.map(date => getLabel(date, interval, days)),
        titles: dates.map(date => getTitle(date, interval)),
        // The scanned tickets fill up to all tickets. The first scans get more height.
        values: isScanTotal ? scanShares : values,
        maximum: isScanTotal ? [50, 75].find(maximum => scanShares.every(share => (share ?? 0) <= maximum)) ?? 100 : undefined,
        compare: other
            ? { label: other.name, values: getSeries(other.orders.filter(order => !periodRange.value || isInRange(shiftDate(order.createdAt, other.shiftDays), range)), { ...options, scope: other.scope, shiftDays: other.shiftDays, until: getComparedUntil(other.shiftDays, now.value), now: now.value }).values }
            : null,
        format: (value: number) => isScanTotal ? `${Math.round(value)}% · ${(onlyVouchers ? formatItems : formatTickets)(Math.round(value / 100 * tickets))}` : formatMetric(value, metric.value),
        formatAxis: (value: number) => isScanTotal ? `${value}%` : formatAxis(value, metric.value),
    };
});

// Lists

const formatItems = (amount: number) => Formatter.pluralText(amount, $t('%12Q'), $t('%12S'));
const formatOrders = (amount: number) => Formatter.pluralText(amount, $t('%aHi'), $t('%aRK'));

const formatMissingScans = (amount: number) => periodRange.value ? $t('{count} niet gescand in deze periode', { count: Formatter.integer(amount) }) : $t('{count} niet gescand', { count: Formatter.integer(amount) });

const rowType = computed(() => metric.value === StatisticsMetric.Revenue || metric.value === StatisticsMetric.Average ? 'price' : 'amount');
const scanCategories = computed(() => metric.value === StatisticsMetric.Scans ? getScansByCategory(filtered.value, scope.value, webshop.value, periodRange.value) : []);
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
const hasPriceFilter = computed(() => !!filters.value.items.price && hasFilter(selectedUIFilter.value, filters.value.items.price));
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

const optionMenus = computed(() => getOptionMenus(selected.value, scope.value));
const moments = computed(() => getCheckoutMoments(selected.value, scope.value));
/** The questions with answers that are worth counting. Looks at all orders, so a filter does not hide a question. */
const questions = computed(() => filters.value.questions.filter((question) => {
    question.builder.multipleChoiceOptions = getAnswerFilterOptions(getAnswerOptions(orders.value ?? [], question.record));
    return question.builder.multipleChoiceOptions.length > 0;
}));
const answers = computed(() => questions.value.map(question => ({ question, rows: getAnswerRows(selected.value, question, scope.value, rowType.value) })).filter(({ rows }) => rows.length));
// A payment is for a whole order, so it cannot be split over the chosen articles
// With only online payments, every order is paid right away
const isAlwaysPaid = computed(() => {
    const { paymentMethods } = (webshop.value ?? props.webshopManager.preview).meta.paymentConfiguration;
    return paymentMethods.length > 0 && paymentMethods.every(method => PaymentMethodHelper.isOnline(method)) && !orders.value?.some(order => order.openBalance !== 0);
});
const paymentStatuses = computed(() => scope.value || isAlwaysPaid.value ? [] : getPaymentStatuses(selected.value));
const paymentMethods = computed(() => scope.value ? [] : getPaymentMethods(selected.value));
const discountCodes = computed(() => getDiscountCodes(selected.value, scope.value));
watch([orders, filters], () => {
    filters.value.discountCode.multipleChoiceOptions = getDiscountCodes(orders.value ?? [], null).map(({ id, name }) => new MultipleChoiceUIFilterOption(name, id));
}, { immediate: true });

// What the numbers are about
const footnote = computed(() => {
    const data = scope.value || showsScans.value ? [] : selected.value.map(order => order.data);
    return [
        $t('Bestellingen die nog niet betaald zijn, tellen ook mee. Geannuleerde en verwijderde bestellingen niet.'),
        // Why the payments disappear with such a filter
        scope.value ? $t('Een betaling is voor de hele bestelling. Betaalstatus en betaalmethode zijn daarom niet zichtbaar als je op artikels filtert.') : '',
        showsScans.value ? $t('Bij gescande tickets tellen enkel tickets die al gemaakt zijn. Bij een overschrijving is dat pas na de betaling.') : '',
        isComparedWithLater.value ? $t('{webshop} begon later met verkopen en had dus minder dagen. Daarom zie je geen verschil in procent.', { webshop: comparedOrders.value!.name }) : '',
        isComparedWithWebshop.value && comparedOrders.value && !isComparedWithLater.value ? $t('Van {webshop} tellen de bestellingen tot evenveel dagen na de eerste bestelling.', { webshop: comparedOrders.value.name }) : '',
        // Why the articles do not add up to the revenue
        data.some(order => order.deliveryPrice || order.administrationFee) ? $t('De omzet bevat ook leverings- en administratiekosten, de bedragen per artikel niet.') : '',
        data.some(order => order.appliedPercentageDiscount || order.fixedDiscount) ? $t('Een korting op de hele bestelling is afgetrokken van de omzet, maar niet van de bedragen per artikel.') : '',
    ].filter(Boolean).join(' ');
});

// Loading

const updatedAt = ref<Date | null>(null);
const updatedText = computed(() => updatedAt.value ? $t('Bijgewerkt om {time}', { time: Formatter.time(updatedAt.value) }) : '');
/** What is shown now, to know when something changed. */
let version: string | null = null;

/** The stock is part of the webshop, and changes with every order. */
async function fetchWebshop() {
    try {
        await props.webshopManager.loadWebshop(false);
    } catch (error) {
        // Loading the orders already warns when something is wrong
        console.error(error);
    }
}

function showWebshop() {
    webshop.value = props.webshopManager.webshop;
    // Can be the same object with other values
    triggerRef(webshop);
}

/** Shows new orders and scans. Everything changes at once and without animation, and only when something is different. */
async function update() {
    const signal = props.webshopManager.syncSignal;
    if (today.value !== getToday()) {
        today.value = getToday();
        // Everything that is counted up to now
        triggerRef(orders);
    }
    try {
        if (orders.value && version) {
            await props.webshopManager.syncAll({ verifyOrderAccess: true });
            if (await getStatisticsVersion(props.webshopManager) === version) {
                showUpToDate();
                return;
            }
        }
        let latest: { orders: PrivateOrderWithTickets[]; withTickets: boolean } | null = null;
        const result = await loadStatisticsOrders(props.webshopManager, (loaded, { withTickets }) => {
            latest = { orders: loaded, withTickets };
        });
        if (result.syncError) {
            throw result.syncError;
        }
        // Last, because the stock on the page changes as soon as the webshop is loaded
        await fetchWebshop();
        // The access can be gone since the orders were read
        await props.webshopManager.assertCachedOrderAccess(signal);
        if (latest!.withTickets === ticketsLoaded.value && getFingerprint(latest!.orders) === getFingerprint(orders.value ?? [])) {
            // The last orders are always downloaded again, also when nothing changed
            version = result.version;
            showUpToDate();
            return;
        }
        showLatest(latest!, result.version);
    } catch (error) {
        if (!isSyncCancelled(signal, error)) {
            if (isSyncAccessDenied(error)) {
                stopLive();
                clearStatistics();
                errorText.value = getErrorToast(error).message;
            } else if (isLive.value && syncFailureKind(error) === 'permanent') {
                // Not for every next attempt
                reportBrowserException('browser.dashboard.webshop_statistics_view', error);
            }
        }
        throw error;
    }
}

function showLatest(latest: { orders: PrivateOrderWithTickets[]; withTickets: boolean }, latestVersion: string) {
    showWebshop();
    orders.value = [...latest.orders];
    ticketsLoaded.value = latest.withTickets;
    version = latestVersion;
    failed.value = false;
    showUpToDate();
}

/** The numbers count up to now again, without an animation. What is compared with can change without new orders. */
function showUpToDate() {
    const wasAnimated = animated.value;
    animated.value = false;
    now.value = new Date();
    updatedAt.value = now.value;
    nextTick(() => animated.value = wasAnimated).catch(console.error);
}

const { isLive, start: startLive, stop: stopLive } = useLiveUpdates(update);

// The orders, tickets and comparison arrive one after the other. They appear together, so the chart and lists do not change
// several times while the page opens. When something takes too long, the rest does not wait for it.
const maximumWait = 5000;
const searchingComparison = ref(true);
const stoppedWaiting = ref(false);
let waitTimer: ReturnType<typeof setTimeout> | null = null;
const isComplete = computed(() => !!orders.value
    && !searchingComparison.value
    && !loadingComparison.value
    && (ticketsLoaded.value || props.webshopManager.preview.meta.ticketType === WebshopTicketType.None));
/** Long enough to explain why there is nothing to see yet. */
const slowAfter = 1500;
const isSlow = ref(false);
let slowTimer: ReturnType<typeof setTimeout> | null = null;
const progress = ref<StatisticsProgress | null>(null);
const isReady = computed(() => !!orders.value && stoppedWaiting.value);

// Only what the user changes is animated, not what is loaded
const animated = ref(false);

watch(isComplete, async (isComplete) => {
    if (isComplete) {
        stoppedWaiting.value = true;
        await nextTick();
        animated.value = true;
    }
});
watch(orders, () => {
    waitTimer ??= setTimeout(() => stoppedWaiting.value = true, maximumWait);
});

/** Looks for a webshop to compare with, unless the user already made a choice. */
async function prepareComparison() {
    try {
        if (!preferences.value.comparison) {
            await findSimilarWebshop(await props.webshopManager.loadWebshopIfNeeded(false), props.webshopManager.preview.createdAt);
        }
    } finally {
        searchingComparison.value = false;
    }
}

/** Also has the text for a problem with the internet connection. */
function getErrorToast(error: unknown) {
    return Toast.fromError(formDisplayError(error));
}

let isClosed = false;
let reviewTimer: ReturnType<typeof setTimeout> | null = null;

function clearStatistics() {
    orders.value = null;
    ticketsLoaded.value = false;
    failed.value = true;
    if (reviewTimer) {
        clearTimeout(reviewTimer);
        reviewTimer = null;
    }
}

const unsubscribeAccess = props.webshopManager.onOrderAccessDenied(clearStatistics);

async function load() {
    const signal = props.webshopManager.syncSignal;
    let isDenied = false;
    let isUpToDate = false;
    slowTimer = setTimeout(() => isSlow.value = true, slowAfter);
    try {
        // Together, so what is left fits with what is sold
        const [{ syncError, version: loadedVersion }] = await Promise.all([loadStatisticsOrders(props.webshopManager, (loaded, { withTickets }) => {
            webshop.value = props.webshopManager.webshop;
            now.value = new Date();
            // A copy, so adding the tickets later updates the page
            orders.value = [...loaded];
            ticketsLoaded.value = withTickets;
        }, latest => progress.value = latest), fetchWebshop()]);
        // The access can be gone since the orders were read
        await props.webshopManager.assertCachedOrderAccess(signal);
        showWebshop();
        version = loadedVersion;
        failed.value = false;
        if (syncError) {
            getErrorToast(syncError).setTestId('statistics-fetch-error-toast').show();
        } else {
            updatedAt.value = new Date();
            isUpToDate = true;
        }
        if (!isClosed && !reviewTimer && orders.value && (orders.value.length > 10 || getTotals(orders.value, null).revenue > 500_0000)) {
            reviewTimer = setTimeout(() => markReviewMoment(context.value.organization), 5 * 1000);
        }
    } catch (error) {
        if (isSyncCancelled(signal, error)) {
            return;
        }
        if (isSyncAccessDenied(error)) {
            isDenied = true;
            clearStatistics();
            await props.webshopManager.rememberOrderDenial(signal, error);
            if (signal.aborted) {
                return;
            }
        }
        failed.value = true;
        const toast = getErrorToast(error);
        errorText.value = toast.message;
        if (orders.value) {
            // Only the tickets are missing, so the error does not replace the page
            toast.message = $t('De gescande tickets konden niet geladen worden.') + ' ' + toast.message;
            toast.show();
        }
        reportBrowserException('browser.dashboard.webshop_statistics_view', error);
    } finally {
        // Without tickets because of an error
        stoppedWaiting.value ||= !!orders.value && !ticketsLoaded.value && props.webshopManager.preview.meta.ticketType !== WebshopTicketType.None;
        if (!signal.aborted && !isDenied) {
            startLive(isUpToDate);
        }
    }
}

async function retry() {
    failed.value = false;
    errorText.value = '';
    await load();
}

onMounted(() => {
    loadPreferences().then(() => {
        prepareComparison().catch(reportCaughtException('browser.dashboard.webshop_statistics_view'));
        return load();
    }).catch(reportCaughtException('browser.dashboard.webshop_statistics_view'));
});

onBeforeUnmount(() => {
    isClosed = true;
    unsubscribeAccess();
    if (waitTimer) {
        clearTimeout(waitTimer);
    }
    if (slowTimer) {
        clearTimeout(slowTimer);
    }
    if (reviewTimer) {
        clearTimeout(reviewTimer);
    }
});
</script>

<style lang="scss" scoped>
.statistics-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 5px 30px;

    > :deep(h1) {
        padding-bottom: 0;
    }
}

// The line at the top of the card is right below it on a phone
.active-filters {
    @media (max-width: 600px) {
        padding-bottom: 8px;
    }
}

.comparison {
    display: flex;

    // A disabled button takes the hover away from the explanation around it
    > :deep(:disabled) {
        pointer-events: none;
    }
}

.statistics-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 25px;
    min-width: 0;

    > * {
        min-width: 0;
        max-width: 100%;
    }

    // Keeps its room while loading
    &[data-loading] {
        visibility: hidden;
    }

    // The margin between the icon and the text, which is hidden on phones
    > [data-filter-button] {
        @media (max-width: 600px) {
            margin-right: -7px;
        }
    }
}

// Belongs to the title above it, not to the first row below it
.subtitle {
    margin-top: -10px;
    padding-bottom: 10px;

    // The title has less space below it there
    @media (max-width: 600px) {
        margin-top: -5px;
        padding-bottom: 5px;
    }
}

.statistics-section {
    display: flex;
    flex-direction: column;
    gap: 20px;
    padding-top: 10px;

    @media (max-width: 600px) {
        padding-top: 5px;
    }

    // The border of the card already separates the chart from the first list. On a phone, the card has no border below it.
    @media (min-width: 601px) {
        + .st-separator {
            display: none;
        }

        // Without lists, the footnote follows right after the card
        &:has(+ .st-separator:last-of-type) {
            padding-bottom: 15px;
        }
    }
}
</style>
