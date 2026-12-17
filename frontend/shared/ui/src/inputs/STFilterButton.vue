<template>
    <button type="button" class="button text st-filter-button" :aria-label="label">
        <span class="icon filter" />
        <span class="hide-small">{{ label }}</span>
        <span v-if="active" class="icon dot primary" data-testid="filter-active" />
    </button>
</template>

<script setup lang="ts">
import { useTranslate } from '@stamhoofd/frontend-i18n/I18nController';

const $t = useTranslate();
const label = $t('%2J');

withDefaults(defineProps<{
    /** Shows a dot when a filter is applied. */
    active?: boolean;
}>(), {
    active: false,
});
</script>
