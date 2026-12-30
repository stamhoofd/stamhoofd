<template>
    <div ref="box" class="statistics-rows" :class="{ limited }">
        <STList class="list">
            <STListItem v-for="(row, index) of visibleRows" :key="row.id" :element-name="hasButtons(row) ? 'div' : 'article'" :selectable="selectable" :text-align="hasThumbnails ? 'center' : 'top'" :left-align="row.description || row.children?.length ? 'top' : 'center'" right-align="top" v-bind="{ inert: limited && index === limit - 1 }" data-testid="statistics-product-row" @click="selectable && emit('select', row)">
                <template v-if="hasThumbnails" #left>
                    <STThumbnail icon="box" variant="gray" v-bind="row.thumbnail" size="large" />
                </template>

                <button v-if="hasButtons(row)" type="button" class="name" @click.stop="emit('select', row)">
                    <STListItemTitle :title="row.name">
                        <template v-if="row.occupancy" #suffix>
                            <StatisticsOccupancy :occupancy="row.occupancy" />
                        </template>
                    </STListItemTitle>
                </button>
                <STListItemTitle v-else :title="row.name">
                    <template v-if="row.occupancy" #suffix>
                        <StatisticsOccupancy :occupancy="row.occupancy" />
                    </template>
                </STListItemTitle>
                <STSecondaryText v-if="row.description" :label="row.description" />
                <template v-for="child of row.children?.slice(0, maximumChildren)" :key="child.id">
                    <button v-if="hasButtons(row)" type="button" class="child" data-testid="statistics-price" @click.stop="emit('selectPrice', { id: child.id, name: getProductPriceName(row.name, child.name) })">
                        <STSecondaryText :label="getChildText(child)" />
                        <STIcon v-if="child.soldOut" v-tooltip="$t('%12p')" class="sold-out" name="success" variant="success" :label="$t('%12p')" />
                        <STIcon name="arrow-right-small" size="small" />
                    </button>
                    <STSecondaryText v-else :label="getChildText(child)" />
                </template>
                <STSecondaryText v-if="row.children && row.children.length > maximumChildren" :label="$t('en nog {count} andere', { count: row.children.length - maximumChildren })" />

                <template #right>
                    <div class="numbers">
                        <span class="value" :style="{ '--share': `${Math.round(getShare(row) * 100)}%` }" v-tooltip="getPercentage(row, type === 'price' ? 'price' : 'amount')" :data-testid="type === 'price' ? 'statistics-product-price' : 'statistics-product-amount'">{{ getNumber(row) }}</span>
                        <span v-if="getDetail(row)" v-tooltip="getMissingText(row) ?? getPercentage(row, type === 'price' ? 'amount' : 'price')" class="detail" :data-testid="type === 'price' ? 'statistics-product-amount' : 'statistics-product-price'">{{ getDetail(row) }}</span>
                    </div>
                </template>
            </STListItem>
        </STList>
        <STButton v-if="limited" class="expand-button" variant="outline" size="medium" data-testid="statistics-show-all" @click="showAll">
            {{ $t('%aMz', { count: rows.length }) }}
            <template #suffix>
                <STIcon name="arrow-down" size="medium" />
            </template>
        </STButton>
    </div>
</template>

<script lang="ts" setup>
import { getProductPriceName } from '@stamhoofd/components/webshops/productDisplay.ts';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed, nextTick, ref, useTemplateRef } from 'vue';
import StatisticsOccupancy from './StatisticsOccupancy.vue';
import type { StatisticsRow } from './webshopStatistics';
import { formatPart, formatShare } from './webshopStatistics';

/**
 * Rows with a number. The number goes from blue to purple-red: by the amount or price next to the other rows, or by the progress to the maximum of the row.
 */
const props = withDefaults(defineProps<{
    rows: StatisticsRow[];
    /** The amount with what it counts, such as “12 bestellingen”. */
    formatAmount: (amount: number) => string;
    type?: 'amount' | 'price' | 'progress';
    /** The amount or price that is fully purple-red, for several lists that belong together. Defaults to the largest row. */
    highest?: number;
    /** What all rows are together, such as all articles of a category: hovering a number shows its part of it. */
    total?: { amount: number; price: number; name?: string };
    selectable?: boolean;
    /** Whether a price below an article can be chosen. Not when that already happened. */
    selectablePrices?: boolean;
    /** What is left up to the maximum, such as “12 niet gescand”. */
    formatMissing?: (amount: number) => string;
    /** Shows no more rows than this: the last one fades out, behind a button that shows all of them. */
    limit?: number;
}>(), {
    type: 'amount',
    highest: undefined,
    total: undefined,
    selectable: false,
    selectablePrices: true,
    formatMissing: undefined,
    limit: Infinity,
});

const emit = defineEmits<{ select: [row: StatisticsRow]; selectPrice: [price: { id: string; name: string }] }>();

// A single article, such as after choosing it, has room for everything
const maximumChildren = computed(() => props.rows.length > 1 ? 6 : Infinity);

const showsAll = ref(false);
const limited = computed(() => !showsAll.value && props.rows.length > props.limit);
const visibleRows = computed(() => limited.value ? props.rows.slice(0, props.limit) : props.rows);
const box = useTemplateRef<HTMLElement>('box');

async function showAll(event: MouseEvent) {
    showsAll.value = true;
    if (event.detail > 0) {
        return;
    }
    // Clicked with the keyboard: the button is gone, so continue from the row behind it
    const row = box.value?.querySelector<HTMLElement>('[inert]');
    await nextTick();
    (row?.matches('button') ? row : row?.querySelector('button'))?.focus({ preventScroll: true });
}

// Without any picture, a column of the same icons says nothing
const hasThumbnails = computed(() => props.rows.some(row => row.thumbnail));

// A row with buttons for its prices cannot be a button itself: its name is one, and a click next to them still chooses the row
function hasButtons(row: StatisticsRow) {
    return props.selectable && props.selectablePrices && !!row.hasPrices;
}

function getValue(row: StatisticsRow) {
    return props.type === 'price' ? row.price ?? 0 : row.amount;
}

const highestValue = computed(() => props.highest ?? Math.max(0, ...props.rows.map(getValue)));

function getShare(row: StatisticsRow) {
    const total = props.type === 'progress' ? row.maximum ?? 0 : highestValue.value;
    return total ? Math.min(1, Math.max(0, getValue(row) / total)) : 0;
}

function getNumber(row: StatisticsRow) {
    switch (props.type) {
        case 'price': return Formatter.price(row.price ?? 0);
        case 'amount': return props.formatAmount(row.amount);
        case 'progress': return formatShare(getShare(row));
    }
}

/** Such as “105 × Volwassene”. The spaces keep the amount on the same line as the name. */
function getQuantity({ amount, name }: { amount: number; name: string }) {
    return `${Formatter.integer(amount)}\u00A0×\u00A0${name}`;
}

function getChildText(child: StatisticsRow) {
    if (props.type === 'progress') {
        return `${child.name} · ${Formatter.integer(child.amount)} / ${Formatter.integer(child.maximum ?? 0)}`;
    }
    const parts = child.parts ?? [];
    // Too many to read next to other articles: choosing the article shows them
    const text = parts.length > maximumChildren.value ? $t('{count} combinaties', { count: parts.length }) : parts.map(getQuantity).join(', ');
    return `${getQuantity(child)}${text ? ` (${text})` : ''} · ${Formatter.price(child.price ?? 0)}`;
}

function getPercentage(row: StatisticsRow, key: 'amount' | 'price') {
    const { total } = props;
    const value = row[key];
    if (!total?.[key] || !value) {
        return undefined;
    }
    const percentage = formatPart(value / total[key]);
    if (total.name) {
        return key === 'price' ? $t('{percentage} van de omzet van {category}', { percentage, category: total.name }) : $t('{percentage} van de verkochte stuks van {category}', { percentage, category: total.name });
    }
    return key === 'price' ? $t('{percentage} van de omzet', { percentage }) : $t('{percentage} van de verkochte stuks', { percentage });
}

function getMissingText(row: StatisticsRow) {
    const missing = (row.maximum ?? 0) - row.amount;
    return props.type === 'progress' && missing > 0 ? props.formatMissing?.(missing) : undefined;
}

function getDetail(row: StatisticsRow) {
    switch (props.type) {
        case 'price': return props.formatAmount(row.amount);
        case 'amount': return row.price === undefined ? '' : Formatter.price(row.price);
        case 'progress': return `${Formatter.integer(row.amount)} / ${Formatter.integer(row.maximum ?? 0)}`;
    }
}
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;
@use '@stamhoofd/scss/base/text-styles' as *;

// Chooses the article, for the keyboard and screen readers
.name {
    display: block;
    text-align: left;
    cursor: pointer;

    &:focus-visible {
        @include focus-outline;
    }
}

// Selects the price instead of the article
.child {
    display: flex;
    align-items: center;
    width: fit-content;
    max-width: 100%;
    text-align: left;
    cursor: pointer;
    touch-action: manipulation;

    // Enough room for a finger
    @media (pointer: coarse) {
        min-height: 32px;
    }

    > .icon:not(.sold-out) {
        color: $color-gray-1;
    }

    > .sold-out {
        --st-icon-size: 14.4px;

        margin-left: 4px;
    }

    @media (hover: hover) {
        &:hover > * {
            text-decoration: underline;
            color: $color-dark;
        }
    }

    &:active {
        opacity: 0.4;
    }

    &:focus-visible {
        @include focus-outline;
    }
}

.statistics-rows {
    position: relative;

    &.limited > .list {
        // A mask fades to any background, also in dark mode
        mask-image: linear-gradient(to top, transparent 10px, #000 70px);
    }
}

.expand-button {
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
    // Not centered with a transform: the pressed state of a button replaces it, so the button would move away
    margin: 0 auto;
    width: fit-content;
}

.numbers {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    font-variant-numeric: tabular-nums;
}

.value {
    font-size: 18px;
    font-weight: $font-weight-semibold;
    line-height: 1.3;
    white-space: nowrap;
    // Between purple and red
    @include color-on-background(color-mix(in oklch, $color-secundary 30%, $color-error), --highest-color);
    @include color-on-background($color-primary, --lowest-color);
    color: color-mix(in oklch, var(--highest-color) var(--share), var(--lowest-color));
}

.detail {
    @extend %style-description-small;
    white-space: nowrap;
}
</style>
