<template>
    <dl class="st-definition-list details-grid">
        <slot />
    </dl>
</template>

<script setup lang="ts">
defineSlots<{
    /** The STDefinitionListItem rows. */
    default?(): any;
}>();
</script>
