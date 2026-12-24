<template>
    <button type="button" class="button text st-filter-button" data-filter-button :class="{ small: size === 'small' }" :aria-label="caption" :aria-description="description">
        <STIcon :name="icon" :size="size" />
        <span class="hide-small">{{ caption }}</span>
        <STIcon v-if="active" name="dot" variant="primary" :size="size" data-testid="filter-active" />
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

<style lang="scss" scoped>
// Split the space between adjacent buttons without overlapping their touch areas.
.st-filter-button:has(+ .st-filter-button)::after {
    right: var(--st-filter-button-inner-edge, -10px);
}

.st-filter-button + .st-filter-button::after {
    left: var(--st-filter-button-inner-edge, -10px);
}

// Without the text (the breakpoint of .hide-small) the dot sits on the top right corner of the icon, instead of next to it.
// It moves back by its own width (20 px, 16 px in a small button), so it overlaps the 7 px margin and the right of the icon.
@media (max-width: 600px) {
    .st-filter-button > .dot {
        align-self: flex-start;
        margin-left: -20px;
    }

    .st-filter-button.small > .dot {
        margin-left: -16px;
    }
}
</style>
