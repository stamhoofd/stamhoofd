<template>
    <STView :title="$t('%Pa')" class="background webshop-statistics-view" data-testid="webshop-statistics-view">
        <template #navigation-right>
            <STTag v-if="isReady && isStarted" v-tooltip="updatedText" icon="dot" :variant="isLive ? 'success' : undefined" :label="isLive ? $t('Live') : updatedText || $t('Offline')" :icon-label="isLive ? updatedText : $t('Offline')" data-testid="statistics-live" />
        </template>
        <template #title>
            <div class="statistics-header">
                <STTitle in-row>
                    {{ $t('%Pa') }}
                </STTitle>
                <div v-if="orders || !failed" ref="controls" class="statistics-controls" :data-loading="isReady ? undefined : ''">
                    <span v-if="canFilter" class="filter">
                        <STFilterButton ref="filterButton" @click="openFilter" />
                    </span>
                    <StatisticsDropdownButton v-model="period" :options="periodOptions" icon="calendar" :label="$t('%Ah')" :text="customRangeText" :range="customRange" :next="comparisonOptions.length > 1 ? comparisonChoice : undefined" />
                    <StatisticsDropdownButton v-if="display" v-model="display" :options="displayOptions" icon="stats" :label="$t('Weergave')" />
                    <span v-if="canCompare" v-tooltip="comparisonOptions.length === 1 ? blockedComparisonText : comparisonName ? undefined : $t('Vergelijken met')" class="comparison">
                        <StatisticsDropdownButton v-model="chosenComparison" :options="comparisonOptions" :icon="comparisonName ? undefined : 'sync'" :icon-only="!comparisonName" :label="$t('Vergelijken met')" :text="$t('vs {name}', { name: comparisonName ?? '' })" :searchable="comparisonOptions.length > 10" :disabled="comparisonOptions.length === 1" :loading="loadingComparison" :toggle="futureToggle" />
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
                <STMessageBox v-else-if="isReady && webshopWithoutArticles">
                    {{ $t('{webshop} heeft de artikels uit je filter niet, dus je kan niet vergelijken. Enkel een gedupliceerde webshop heeft dezelfde artikels.', { webshop: webshopWithoutArticles }) }}
                </STMessageBox>

                <StatisticsMetrics v-model="metric" :metrics="metrics" :loading="!isReady">
                    <template v-if="isSlow" #loading>
                        <StatisticsLoading :progress="progress" :has-tickets="hasTickets" />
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

            <!-- On a larger screen, the border of the card already separates the chart from the first list -->
            <STSeparator smartphone-only />

            <template v-if="!isReady">
                <template v-for="index of 2" :key="index">
                    <StatisticsRowsSkeleton />
                    <STSeparator v-if="index === 1" />
                </template>
            </template>

            <template v-else>
                <template v-for="category of categories" :key="category.id">
                    <StatisticsTitle :title="hasCategories ? category.name : showsScans ? $t('%V1') : $t('%Rv')" :filtered="canClearItems" :selectable="hasCategories && !canClearItems && category.selectable" data-testid="statistics-items-title" @clear="clearItemFilter" @select="selectArticles(category.articles)">
                        <template v-if="getCategoryTotal(category)">
                            <STProgressPercentage v-if="category.total.maximum" :progress="category.total.amount / category.total.maximum" :label="$t('{percentage} gescand', { percentage: formatProgress(category.total.amount / category.total.maximum) })" />
                            <StatisticsOccupancy v-else-if="category.total.occupancy" :occupancy="category.total.occupancy" />
                        </template>
                    </StatisticsTitle>
                    <STSecondaryText v-if="getCategoryTotal(category)" :label="getCategoryTotal(category)" class="subtitle" data-testid="statistics-category-total" />
                    <StatisticsRows :rows="category.rows" :format-amount="formatItems" :type="showsScans ? 'progress' : rowType" :highest="highestProduct" :total="showsScans ? undefined : { ...category.total, name: hasCategories ? category.name : undefined }" :selectable="category.selectable" :selectable-prices="!hasPriceFilter && !!filters.items.price" :format-missing="formatMissingScans" @select="row => selectArticles([row])" @select-price="selectPrice" />
                    <STSeparator />
                </template>

                <template v-for="menu of optionMenus" :key="menu.id">
                    <STTitle :level="2">
                        {{ menu.name }}
                    </STTitle>
                    <StatisticsRows :rows="menu.rows" :format-amount="formatItems" data-testid="statistics-option-menu" />
                    <STSeparator />
                </template>

                <template v-if="moments.rows.length > 1">
                    <STTitle :level="2">
                        {{ $t('Afhalen en leveren') }}
                    </STTitle>
                    <STSecondaryText v-if="moments.day" :label="moments.day" class="subtitle" />
                    <StatisticsRows :rows="moments.rows" :format-amount="formatItems" :type="rowType" />
                    <STSeparator />
                </template>

                <template v-for="{ question, rows } of answers" :key="question.record.id">
                    <StatisticsTitle :title="question.record.name.toString()" :filtered="isFilteredOn(question.builder)" @clear="selectOption(question.builder, null)" />
                    <StatisticsRows :rows="rows" :format-amount="formatOrders" :type="rowType" :limit="6" selectable data-testid="statistics-answers" @select="row => selectOption(question.builder, row.id)" />
                    <STSeparator />
                </template>

                <template v-if="paymentStatuses.length">
                    <StatisticsTitle :title="$t('%M6')" :filtered="isFilteredOn(filters.paymentStatus)" @clear="selectOption(filters.paymentStatus, null)" />
                    <StatisticsRows :rows="paymentStatuses" :format-amount="formatOrders" type="price" selectable @select="row => selectOption(filters.paymentStatus, row.id)" data-testid="statistics-payment-status" />
                    <STSeparator />
                </template>

                <template v-if="paymentMethods.length">
                    <StatisticsTitle :title="$t('%M7')" :filtered="isFilteredOn(filters.paymentMethod)" @clear="selectOption(filters.paymentMethod, null)" />
                    <StatisticsRows :rows="paymentMethods" :format-amount="formatOrders" type="price" selectable data-testid="statistics-payment-methods" @select="row => selectOption(filters.paymentMethod, row.id)" />
                    <STSeparator />
                </template>

                <template v-if="discountCodes.length">
                    <StatisticsTitle :title="$t('%QM')" :filtered="isFilteredOn(filters.discountCode)" @clear="selectOption(filters.discountCode, null)" />
                    <STSecondaryText :label="$t('Alle bestellingen met deze code, niet enkel de korting')" class="subtitle" />
                    <StatisticsRows :rows="discountCodes" :format-amount="formatOrders" :type="rowType" selectable data-testid="statistics-discount-codes" @select="row => selectOption(filters.discountCode, row.id)" />
                    <STSeparator />
                </template>

                <STSecondaryText :label="footnote" data-testid="statistics-footnote" />
            </template>
        </template>
    </STView>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import ListFilterPills from '@stamhoofd/components/filters/components/ListFilterPills.vue';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STFilterButton from '@stamhoofd/ui/actions/STFilterButton.vue';
import STEmptyState from '@stamhoofd/ui/feedback/STEmptyState.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import { formatProgress } from '@stamhoofd/ui/feedback/formatProgress.ts';
import STProgressPercentage from '@stamhoofd/ui/feedback/STProgressPercentage.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STView from '@stamhoofd/ui/layout/STView.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTag from '@stamhoofd/ui/typography/STTag.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed, onMounted, useTemplateRef } from 'vue';
import type { WebshopManager } from '../WebshopManager';
import { formatItems, formatOrders } from './formatStatistics';
import IntervalChart from '@stamhoofd/components/charts/IntervalChart.vue';
import StatisticsDropdownButton from './StatisticsDropdownButton.vue';
import StatisticsLoading from './StatisticsLoading.vue';
import StatisticsMetrics from './StatisticsMetrics.vue';
import StatisticsOccupancy from './StatisticsOccupancy.vue';
import StatisticsRows from './StatisticsRows.vue';
import StatisticsRowsSkeleton from './StatisticsRowsSkeleton.vue';
import StatisticsTitle from './StatisticsTitle.vue';
import { useStatisticsChart } from './useStatisticsChart';
import { useStatisticsComparison } from './useStatisticsComparison';
import { useStatisticsFilters } from './useStatisticsFilters';
import { useStatisticsLists } from './useStatisticsLists';
import { useStatisticsOrders } from './useStatisticsOrders';
import { useStatisticsPeriod } from './useStatisticsPeriod';
import { useStatisticsPreferences } from './useStatisticsPreferences';
import { useStatisticsReveal } from './useStatisticsReveal';
import { useStatisticsTotals } from './useStatisticsTotals';
import { isInRange, StatisticsMetric, StatisticsPeriod } from './webshopStatistics';

const props = defineProps<{ webshopManager: WebshopManager }>();

const { preview } = props.webshopManager;
const preferences = useStatisticsPreferences(preview.id);
const { orders, webshop, hasTickets, ticketsLoaded, ticketsFinished, failed, errorText, progress, isSlow, updatedAt, now, animated, isLive, isStarted, load, retry } = useStatisticsOrders(props.webshopManager);

const controls = useTemplateRef<HTMLElement>('controls');
const filterState = useStatisticsFilters(preview, webshop, orders, () => {
    // The row is below the numbers and the chart that change
    controls.value?.scrollIntoView({ block: 'center', behavior: 'smooth' });
});
const { filters, questions, activeFilters, activeFilterCount, canFilter, openFilter, editFilter, clearFilter, scope, filtered, hasOrderFilter, hasPriceFilter, isFilteredOn, selectArticles, selectPrice, clearItemFilter, selectOption } = filterState;

const periodState = useStatisticsPeriod(preferences, orders, now);
const { period, periodOptions, periodRange, todayRange, customRange, customRangeText } = periodState;

/** The orders all numbers on this page are about. */
const selected = computed(() => filtered.value.filter(order => isInRange(order.createdAt, periodRange.value)));

const comparison = useStatisticsComparison({ webshopManager: props.webshopManager, orders, now, preferences, filters: filterState, period: periodState });
const { comparison: chosenComparison, options: comparisonOptions, canCompare, name: comparisonName, loading: loadingComparison, isBlocked: isComparisonBlocked, blockedText: blockedComparisonText, webshopWithoutArticles, futureToggle, choice: comparisonChoice } = comparison;

const { metric, metrics, names: metricNames, totals, scanTotals, onlyTickets, showsStock } = useStatisticsTotals({ orders, webshop, filtered, selected, scope, hasOrderFilter, period, periodRange, todayRange, preferences, comparison });
const { chart, display, displayOptions } = useStatisticsChart({ metric, metricNames, name: computed(() => preview.meta.name), orders, filtered, selected, scope, periodRange, now, scanTotals, preferences, comparison });
const { rowType, showsScans, categories, hasCategories, canClearItems, highestProduct, getCategoryTotal, formatMissingScans, optionMenus, moments, answers, paymentStatuses, paymentMethods, discountCodes, footnote } = useStatisticsLists({ preview, webshop, orders, filtered, selected, scope, questions, periodRange, metric, ticketsLoaded, totals, onlyTickets, showsStock, comparison });

const isReady = useStatisticsReveal(orders, computed(() => !!orders.value && ticketsFinished.value && comparison.isReady.value), animated);
const updatedText = computed(() => updatedAt.value ? $t('Bijgewerkt om {time}', { time: Formatter.time(updatedAt.value) }) : '');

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

onMounted(async () => {
    const report = reportCaughtException('browser.dashboard.webshop_statistics_view');
    await preferences.loadPreferences();
    comparison.findWebshop().catch(report);
    await load().catch(report);
});
</script>

<style lang="scss" scoped>
.statistics-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 5px 30px;
}

// The line at the top of the card is right below it on a phone
.active-filters {
    @media (max-width: 600px) {
        padding-bottom: 8px;
    }
}

.comparison {
    position: relative;
    display: flex;

    // A disabled button takes the hover away from the explanation around it, so this is on top of it
    &:has(:disabled)::after {
        content: '';
        position: absolute;
        inset: 0;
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
}

.filter {
    display: flex;

    // The margin between the icon and the text, which is hidden on phones
    @media (max-width: 600px) {
        margin-right: -7px;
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

    // Without lists, the footnote follows right after the card
    @media (min-width: 601px) {
        &:has(+ hr:last-of-type) {
            padding-bottom: 15px;
        }
    }
}
</style>
