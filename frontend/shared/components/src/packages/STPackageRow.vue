<template>
    <STListItem :selectable="selectable">
        <template #left>
            <STThumbnail
                v-tooltip="pack.meta.isTrial ? $t('%1IH') : null"
                size="large"
                :icon="pack.meta.isWebshops ? 'basket' : 'group'"
                :variant="variant"
                :badge="pack.meta.isTrial ? 'trial' : (pack.status.isActive ? 'success' : undefined)"
                :badge-variant="variant === 'gray' ? undefined : variant"
                badge-size="medium"
                :badge-outlined="pack.meta.isTrial"
            />
        </template>
        <h3 class="style-title-list">
            {{ pack.meta.name }}
        </h3>
        <p class="style-description-small" v-text="pack.meta.humanPricing" />

        <p v-if="pack.endDate && pack.endDate <= now" class="style-description-small">
            {{ $t('%1TC', {date: formatEndDate(pack.endDate)}) }}
        </p>

        <p v-if="pack.meta.startDate > now" class="style-description-small">
            {{ $t('%kR', {date: formatStartDate(pack.meta.startDate)}) }}
        </p>

        <p v-if="!pack.validAt && pack.endDate" class="style-description-small">
            {{ $t('%1QT', {date: formatEndDate(pack.endDate)}) }}
        </p>
        <p v-if="pack.validAt && pack.endDate" class="style-description-small">
            {{ capitalizeFirstLetter(formatDateRange(pack.meta.startDate, pack.endDate)) }}
        </p>
        <p v-if="pack.validAt && !pack.endDate" class="style-description-small">
            {{ $t('%1TN') }}
        </p>

        <p v-if="$app === 'admin' && !pack.meta.allowRenew" class="style-description-small">
            {{ $t('%1SO') }}
        </p>

        <p v-if="$app === 'admin' && pack.meta.allowRenew && pack.meta.keepPricesOnRenewal" class="style-description-small">
            {{ $t('%1RT') }}
        </p>

        <template #right>
            <slot name="right" />
        </template>
    </STListItem>
</template>

<script lang="ts" setup>
import type { STPackage } from '@stamhoofd/structures';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { useNow } from '#hooks/useNow.ts';
import { computed } from 'vue';

const props = withDefaults(
    defineProps<{
        pack: STPackage;
        selectable?: boolean;
    }>(),
    {
        selectable: false,
    },
);
const now = useNow();

const variant = computed(() => {
    if (!props.pack.status.isActive) {
        return 'gray';
    }
    return props.pack.meta.isTrial ? 'secondary' : 'primary';
});
</script>
