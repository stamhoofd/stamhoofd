<template>
    <span v-if="oldLabel" class="st-price">
        <del class="style-discount-old-price" :class="classes">{{ oldLabel }}</del>
        <ins class="style-discount-price" :class="classes">{{ label }}</ins>
    </span>
    <span v-else class="st-price" :class="[variant === 'primary' ? 'style-price' : 'style-price-base', classes, { negative: variant === 'negative' }]">{{ label }}</span>
</template>

<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(defineProps<{
    /** Formatted amount, such as `€ 12,50`. The caller formats it. */
    label: string;
    /** Formatted amount before a discount. Shown struck through in front of the label, which gets the discount color. */
    oldLabel?: string;
    /** Primary emphasises the amount, negative marks an amount below zero or a refund. Ignored with `oldLabel`. */
    variant?: 'primary' | 'negative';
    /** Small is 13 px, medium 15 px (the default) and large 20 px. */
    size?: 'small' | 'medium' | 'large';
    /** Fades an amount that does not count yet, such as an amount that is not due or still pending. */
    dimmed?: boolean;
}>(), {
    oldLabel: undefined,
    variant: undefined,
    size: 'medium',
    dimmed: false,
});

const classes = computed(() => ({
    small: props.size === 'small',
    large: props.size === 'large',
    disabled: props.dimmed,
}));
</script>

<style scoped lang="scss">
// The browser underlines an inserted text
.st-price > ins {
    text-decoration: none;
}
</style>
