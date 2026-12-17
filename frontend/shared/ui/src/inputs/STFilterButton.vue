<template>
    <button type="button" class="button text st-filter-button" :aria-label="$t('%2J')">
        <span class="icon filter" />
        <span class="hide-small">{{ $t('%2J') }}</span>
        <span v-if="active" class="icon dot primary" data-testid="filter-active" />
    </button>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
    /** Shows a dot when a filter is applied. */
    active?: boolean;
}>(), {
    active: false,
});
</script>
