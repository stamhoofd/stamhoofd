<template>
    <span
        v-if="showImage || icon"
        class="st-avatar"
        :data-size="resolvedSize"
        :data-kind="showImage ? 'image' : 'icon'"
        :data-stacked="stack ? '' : undefined"
    >
        <img v-if="showImage" class="image" :src="src" :srcset="srcset" alt="" @error="failed = true">
        <STIcon v-else class="avatar-icon" :name="icon!" :data-variant="variant" />
    </span>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import STIcon from './STIcon.vue';
import type { AvatarSize } from './useAvatarStack.ts';
import { useAvatarStack } from './useAvatarStack.ts';

const props = defineProps<{
    /** Image URL. Shown instead of the icon. */
    src?: string;
    /** Sources for other pixel densities, in the format of the srcset attribute of img. */
    srcset?: string;
    /** Icon name from the Stamhoofd icon set. Shown when there is no image, or when the image fails to load. */
    icon?: string;
    /** Color of the icon. Omit for a gray icon. */
    variant?: 'primary' | 'secondary' | 'tertiary' | 'success' | 'error' | 'warning';
    /** Small (14 px, in filter pills) or medium (16 px, in lists, the default). Inside STAvatarStack the stack sets the size. */
    size?: AvatarSize;
}>();

const stack = useAvatarStack();
const resolvedSize = computed(() => props.size ?? stack?.size.value ?? 'medium');

const failed = ref(false);
watch(() => props.src, () => {
    failed.value = false;
});
const showImage = computed(() => !!props.src && !failed.value);
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.st-avatar {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    border-radius: 4px;
    vertical-align: middle;

    &[data-size='small'] {
        width: 14px;
        height: 14px;
        border-radius: 3px;
    }

    > .image {
        display: block;
        width: 100%;
        height: 100%;
        border-radius: inherit;
        object-fit: cover;
    }

    > .avatar-icon {
        --st-icon-size: 16px;
        color: $color-gray-1;

        &[data-variant='primary'] { color: $color-primary; }
        &[data-variant='secondary'] { color: $color-secundary; }
        &[data-variant='tertiary'] { color: $color-tertiary; }
        &[data-variant='success'] { color: $color-success; }
        &[data-variant='error'] { color: $color-error; }
        &[data-variant='warning'] { color: $color-warning; }
    }

    &[data-size='small'] > .avatar-icon {
        --st-icon-size: 14px;
    }

    // In a stack, icons stand next to each other and an image partly covers the image before it,
    // with a ring in the background color between them.
    &[data-stacked] + &[data-stacked] {
        margin-left: 2px;
    }

    &[data-stacked][data-kind='image'] + &[data-stacked][data-kind='image'] {
        margin-left: -1px;
        box-shadow: 0 0 0 1.5px $color-background;
    }
}
</style>
