<template>
    <div class="style-button-bar st-button-bar" :class="{ 'right-align': align === 'right' }">
        <slot />
    </div>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
    /** Side of the parent the buttons start at. Use `right` below a total or summary that is aligned right. */
    align?: 'left' | 'right';
}>(), {
    align: 'left',
});

defineSlots<{
    /**
     * The buttons, as `STButton`s. The primary button is the first one, or the last one with `align="right"`, so it
     * always sits at the side the bar is aligned to. Buttons that do not fit move to the next row.
     */
    default(): any;
}>();
</script>
