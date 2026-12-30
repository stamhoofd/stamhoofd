<template>
    <div class="statistics-loading" role="status" data-testid="statistics-loading">
        <STProgressRing :radius="10" :stroke="2" :progress="share" :loading="!progress" />
        <div class="text">
            <STListItemTitle :title="title" />
            <STSecondaryText v-if="progress" :label="$t('{count} van {total}', { count: Formatter.integer(Math.min(progress.count, progress.total)), total: Formatter.integer(progress.total) })" class="count" />
            <STSecondaryText :label="$t('Bij veel bestellingen kan dit even duren. De volgende keer gaat het sneller.')" />
        </div>
    </div>
</template>

<script lang="ts" setup>
import STProgressRing from '@stamhoofd/ui/feedback/STProgressRing.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';
import type { StatisticsProgress } from './loadStatisticsOrders';

/** Explains why the statistics are not there yet, when loading takes long. */
const props = defineProps<{
    /** Null while nothing is downloaded, such as when reading the orders that were downloaded before. */
    progress: StatisticsProgress | null;
    /** Whether the tickets follow after the orders. */
    hasTickets: boolean;
}>();

const title = computed(() => {
    if (!props.progress) {
        return $t('%1M3');
    }
    return props.progress.part === 'orders' ? $t('%Zxg') : $t('Tickets ophalen...');
});

/** The tickets are the second half, so the ring never goes back. */
const share = computed(() => {
    if (!props.progress) {
        return 0;
    }
    const { part, count, total } = props.progress;
    const share = total ? Math.min(1, count / total) : 0;
    return props.hasTickets ? (part === 'orders' ? share / 2 : 0.5 + share / 2) : share;
});
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.statistics-loading {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    max-width: 320px;
    text-align: center;
    animation: statistics-loading 0.3s;
}

.text {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;

    > .st-secondary-text {
        color: $color-dark-lighter;
    }
}

// The width stays the same while counting
.count {
    font-variant-numeric: tabular-nums;
}

@keyframes statistics-loading {
    from {
        opacity: 0;
    }
}
</style>
