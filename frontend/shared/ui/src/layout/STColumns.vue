<template>
    <div class="split-inputs">
        <slot />
    </div>
</template>

<script setup lang="ts">
defineSlots<{
    /** One element per column, usually a form field. Each column is at least 200 px wide, so columns that do not fit move to the next row. */
    default(): any;
}>();
</script>
