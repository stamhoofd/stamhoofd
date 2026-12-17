<template>
    <button type="button" class="button text st-filter-button" :aria-label="caption">
        <STIcon :name="icon" size="medium" />
        <span class="hide-small">{{ caption }}</span>
        <span v-if="active" class="icon dot primary" data-testid="filter-active" />
    </button>
</template>

<script setup lang="ts">
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { computed } from 'vue';
import STIcon from '#typography/STIcon.vue';

const $t = useTranslate();
const props = withDefaults(defineProps<{
    label?: string;
    /** Glyph from the Stamhoofd icon set. */
    icon?: string;
    /** Shows a dot when a filter is applied. */
    active?: boolean;
}>(), {
    icon: 'filter',
    label: undefined,
    active: false,
});
const caption = computed(() => props.label ?? $t('%2J'));
</script>
