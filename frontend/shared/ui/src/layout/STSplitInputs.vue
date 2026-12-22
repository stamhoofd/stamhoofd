<template>
    <div class="split-inputs st-split-inputs">
        <slot />
    </div>
</template>

<script setup lang="ts">
defineSlots<{
    /**
     * One element per column: a field with its label, which brings its own room above and below.
     * Each column is at least 200 px wide, so columns that do not fit move to the next row.
     */
    default(): any;
}>();
</script>
