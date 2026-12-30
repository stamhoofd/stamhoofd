import { useListFilter } from '@stamhoofd/components/filters/components/useListFilter.ts';
import { GroupUIFilter } from '@stamhoofd/components/filters/GroupUIFilter.ts';
import type { MultipleChoiceFilterBuilder } from '@stamhoofd/components/filters/MultipleChoiceUIFilter.ts';
import { MultipleChoiceUIFilterOption } from '@stamhoofd/components/filters/MultipleChoiceUIFilter.ts';
import type { RelationFilterBuilder } from '@stamhoofd/components/filters/RelationUIFilter.ts';
import type { UIFilter } from '@stamhoofd/components/filters/UIFilter.ts';
import type { PrivateOrderWithTickets, PrivateWebshop, WebshopPreview } from '@stamhoofd/structures';
import { compileToInMemoryFilter, isEmptyFilter, Version } from '@stamhoofd/structures';
import type { Ref } from 'vue';
import { computed, ref, shallowRef, watch } from 'vue';
import { clearItems, containsFilter, getStatisticsFilterBuilders, hasFilter, splitStatisticsFilter, toggleItems, toggleOption } from './getStatisticsFilterBuilders';
import { getAnswerFilterOptions, getAnswerOptions, getStatisticsFilterCompilers } from './statisticsQuestions';
import { getDiscountCodes } from './statisticsOrderRows';
import type { ItemScope } from './webshopStatistics';

/** The filters of the statistics, which are also set by choosing a row. `onChoose` is called after choosing one. */
export function useStatisticsFilters(preview: WebshopPreview, webshop: Readonly<Ref<PrivateWebshop | null>>, orders: Readonly<Ref<PrivateOrderWithTickets[] | null>>, onChoose: () => void) {
    const filters = shallowRef(getStatisticsFilterBuilders(webshop.value ?? preview));
    const selectedUIFilter = ref(null) as Ref<UIFilter | null>;
    let filteredWebshop = getFilteredWebshop();

    /** Everything of the webshop that the filters are about: not the stock, seats and time slots that are taken, which change with every order. */
    function getFilteredWebshop() {
        return JSON.stringify((webshop.value ?? preview).encode({ version: Version }), (key, value) => /stock|updatedAt|reservedSeats|usedOrders|usedPersons/i.test(key) ? undefined : value);
    }

    /** A filter in use belongs to its builders, so those are only replaced when there is none. */
    function refreshFilters() {
        const latest = getFilteredWebshop();
        if (latest !== filteredWebshop && isEmptyFilter(selectedUIFilter.value?.build() ?? null)) {
            filteredWebshop = latest;
            selectedUIFilter.value = null;
            filters.value = getStatisticsFilterBuilders(webshop.value ?? preview);
        }
    }
    watch(webshop, () => {
        // An empty filter can be open in the filter sheet, which changes it. Opening the sheet again refreshes the filters.
        if (!selectedUIFilter.value) {
            refreshFilters();
        }
    });

    const { canFilter, activeFilterCount, editFilter, clearFilter } = useListFilter({ filterBuilders: () => filters.value.builders, selectedUIFilter });

    /** The webshop can have new articles since the last filter was cleared. */
    function openFilter(event: MouseEvent) {
        refreshFilters();
        return editFilter(event);
    }

    /** Also shown on a phone, unlike above a table: a tap on a row sets a filter, and every number is then about something else. */
    const activeFilters = computed(() => selectedUIFilter.value instanceof GroupUIFilter && selectedUIFilter.value.filters.length ? selectedUIFilter.value : null);

    const activeFilter = computed(() => splitStatisticsFilter(selectedUIFilter.value, filters.value));
    const scope = computed(() => activeFilter.value.scope);

    function applyFilter(orders: PrivateOrderWithTickets[], itemScope: ItemScope) {
        const { orders: filter } = activeFilter.value;
        const matches = isEmptyFilter(filter) ? null : compileToInMemoryFilter(filter, getStatisticsFilterCompilers(filters.value.questions));
        return orders.filter(order => (!matches || matches(order)) && (!itemScope || order.data.cart.items.some(item => itemScope(item.product, item.productPrice.id))));
    }

    const filtered = computed(() => applyFilter(orders.value ?? [], scope.value));

    /** The questions with answers that are worth counting. Looks at all orders, so a filter does not hide a question. */
    const questions = shallowRef<typeof filters.value.questions>([]);
    // The choices of these filters are what is in the orders. At once, because the page shows the questions with their choices.
    watch([orders, filters], () => {
        filters.value.discountCode.multipleChoiceOptions = getDiscountCodes(orders.value ?? [], null).map(({ id, name }) => new MultipleChoiceUIFilterOption(name, id));
        for (const { builder, record } of filters.value.questions) {
            builder.multipleChoiceOptions = getAnswerFilterOptions(getAnswerOptions(orders.value ?? [], record));
        }
        questions.value = filters.value.questions.filter(({ builder }) => builder.multipleChoiceOptions.length > 0);
    }, { immediate: true, flush: 'sync' });

    function changeFilter(change: (filter: GroupUIFilter) => void) {
        selectedUIFilter.value ??= filters.value.builders[0].create();
        change(selectedUIFilter.value as GroupUIFilter);
        onChoose();
    }

    function selectItems(builder: RelationFilterBuilder<string>, options: { id: string; name: string }[]) {
        changeFilter(filter => toggleItems(filter, filters.value.items, builder, options));
    }

    return {
        filters,
        questions,
        activeFilters,
        activeFilterCount,
        canFilter,
        openFilter,
        editFilter,
        clearFilter,
        scope,
        filtered,
        applyFilter,
        hasOrderFilter: computed(() => !isEmptyFilter(activeFilter.value.orders)),
        /** Whether the filter on the orders also works in another webshop. */
        isGeneral: computed(() => activeFilter.value.isGeneral),
        hasPaymentStatusFilter: computed(() => containsFilter(selectedUIFilter.value, filters.value.paymentStatus)),
        hasPriceFilter: computed(() => !!filters.value.items.price && hasFilter(selectedUIFilter.value, filters.value.items.price)),
        isFilteredOn: (builder: UIFilter['builder']) => hasFilter(selectedUIFilter.value, builder),
        selectArticles: (articles: { id: string; name: string }[]) => selectItems(filters.value.items.article, articles),
        selectPrice: (price: { id: string; name: string }) => filters.value.items.price && selectItems(filters.value.items.price, [price]),
        clearItemFilter: () => changeFilter(filter => clearItems(filter, filters.value.items)),
        selectOption: (builder: MultipleChoiceFilterBuilder, value: string | null) => changeFilter(filter => toggleOption(filter, builder, value)),
    };
}
