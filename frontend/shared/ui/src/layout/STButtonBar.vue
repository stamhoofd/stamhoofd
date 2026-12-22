<template>
    <div class="style-button-bar" :class="{ 'right-align': align === 'right' }">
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
    /** The buttons, as `STButton`s: the most important one first. Buttons that do not fit move to the next row. */
    default(): any;
}>();
</script>
