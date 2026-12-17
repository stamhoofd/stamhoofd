<template>
    <span class="st-avatar-stack">
        <slot />
    </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { AvatarSize } from './useAvatarStack.ts';
import { provideAvatarStack } from './useAvatarStack.ts';

const props = defineProps<{
    /** Size of every STAvatar in the stack, also when an avatar sets its own size: small (14 px, in filter pills) or medium (16 px, in lists, the default). */
    size?: AvatarSize;
}>();

defineSlots<{
    /** One STAvatar per value. */
    default?(): any;
}>();

provideAvatarStack({ size: computed(() => props.size) });
</script>

<style lang="scss" scoped>
.st-avatar-stack {
    display: inline-flex;
    flex: none;
    align-items: center;
    vertical-align: middle;

    // Values without an icon or image render nothing, so the stack takes no space in its parent
    &:empty {
        display: none;
    }

    // Icons stand next to each other, an image partly covers the image before it
    > :slotted(.st-avatar + .st-avatar) {
        margin-left: 2px;
    }

    > :slotted(.st-avatar[data-kind='image'] + .st-avatar[data-kind='image']) {
        margin-left: -1px;
    }
}
</style>
