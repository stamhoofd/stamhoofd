<template>
    <div class="st-button-bar" :class="{ 'style-button-bar': size === 'medium', 'right-align': align === 'right' }" :data-size="size">
        <slot />
    </div>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
    /** Side of the parent the buttons start at. Use `right` below a total or summary that is aligned right. */
    align?: 'left' | 'right';
    /** Small has less space between the buttons and none above them, for small `STButton`s in the footer of a list row. */
    size?: 'small' | 'medium';
}>(), {
    align: 'left',
    size: 'medium',
});

defineSlots<{
    /**
     * The buttons, as `STButton`s. The primary button is the first one, or the last one with `align="right"`, so it
     * always sits at the side the bar is aligned to. Buttons that do not fit move to the next row.
     */
    default(): any;
}>();
</script>

<style lang="scss" scoped>
.st-button-bar[data-size='small'] {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;

    &.right-align {
        justify-content: flex-end;
    }
}
</style>
