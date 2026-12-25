<template>
    <div class="context-menu-group" role="group">
        <slot />
    </div>
</template>

<script lang="ts" setup>
/** Items that belong together, with a ContextMenuLine between the groups. */
defineSlots<{
    default?(): any;
}>();
</script>
