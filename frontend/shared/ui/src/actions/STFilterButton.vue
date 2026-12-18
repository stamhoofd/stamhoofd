<template>
    <button type="button" class="button text st-filter-button" :class="{ small: size === 'small' }" :aria-label="caption" :aria-description="description">
        <STIcon :name="icon" :size="size" />
        <span class="hide-small">{{ caption }}</span>
        <span v-if="active" class="icon dot primary" aria-hidden="true" data-testid="filter-active" />
    </button>
</template>

<script setup lang="ts">
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { computed } from 'vue';
import STIcon from '#typography/STIcon.vue';

const $t = useTranslate();
const props = withDefaults(defineProps<{
    label?: string;
    /** Compact action beside a search field. */
    size?: 'small' | 'medium';
    /** Glyph from the Stamhoofd icon set. */
    icon?: string;
    /** Shows a dot when a filter is applied. */
    active?: boolean;
    /** Translated meaning of the dot for actions other than filtering. */
    activeDescription?: string;
}>(), {
    icon: 'filter',
    size: 'medium',
    label: undefined,
    active: false,
    activeDescription: undefined,
});
const caption = computed(() => props.label ?? $t('%2J'));
const description = computed(() => props.active ? props.activeDescription ?? $t('%1H0') : undefined);
</script>
