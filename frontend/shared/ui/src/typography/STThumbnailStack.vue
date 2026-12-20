<template>
    <span class="st-thumbnail-stack">
        <slot />
    </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { ThumbnailSize } from './useThumbnailStack.ts';
import { provideThumbnailStack } from './useThumbnailStack.ts';

const props = defineProps<{
    /** Size of every STThumbnail in the stack, also when a thumbnail sets its own size: small (14 px, in filter pills), medium (16 px, in lists) or large (36 px). Omit to let each STThumbnail use its own size (medium by default). */
    size?: ThumbnailSize;
}>();

defineSlots<{
    /** One STThumbnail per value. */
    default?(): any;
}>();

provideThumbnailStack({ size: computed(() => props.size) });
</script>

<style lang="scss" scoped>
.st-thumbnail-stack {
    display: inline-flex;
    flex: none;
    align-items: center;
    vertical-align: middle;

    // Values without an image, initials or icon render nothing, so the stack takes no space in its parent
    &:empty {
        display: none;
    }

    // A fallback icon stands apart, a square (image or initials) partly covers the square before it
    > :slotted(.st-thumbnail + .st-thumbnail) {
        margin-left: 2px;
    }

    > :slotted(.st-thumbnail:not([data-kind='icon']) + .st-thumbnail:not([data-kind='icon'])) {
        margin-left: -1px;
    }
}
</style>
