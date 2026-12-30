<template>
    <div class="st-floating-buttons" role="group" :aria-label="label">
        <slot />
    </div>
</template>

<script setup lang="ts">
defineProps<{
    /** Accessible name of the buttons together, e.g. Zoomen. */
    label: string;
}>();

defineSlots<{
    /** The STFloatingButton components, below each other. */
    default(): unknown;
}>();
</script>

<style lang="scss" scoped>
@use './floating-surface.scss' as *;

.st-floating-buttons {
    @include floating-surface;
    display: inline-flex;
    flex-direction: column;

    // The lines make room for the pressed background, like in an STStepperInput
    &:has(button:active:not(:disabled)) {
        --st-floating-button-line-opacity: 0;
        --st-floating-button-line-duration: 0s;
    }
}
</style>
