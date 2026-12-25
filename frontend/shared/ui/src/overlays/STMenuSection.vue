<template>
    <div class="st-menu-section" role="group" :aria-labelledby="title ? titleId : undefined">
        <div v-if="title" :id="titleId" class="title" :data-variant="titleVariant">
            {{ title }}
        </div>
        <slot />
    </div>
</template>

<script setup lang="ts">
import { useId } from 'vue';

withDefaults(defineProps<{
    /** Title above the items. */
    title?: string;
    /** `default` is small and gray. `label` looks like the label of an STInputBox, for a menu with fields above its items. */
    titleVariant?: 'default' | 'label';
}>(), {
    title: undefined,
    titleVariant: 'default',
});

defineSlots<{
    /** The STMenuItem components of the section. */
    default?(): any;
}>();

const titleId = useId();
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;
@use '@stamhoofd/scss/base/text-styles';

.st-menu-section {
    // A line separates the section from the section before it, from edge to edge of the menu
    & + & {
        margin: 6px calc(-1 * var(--st-menu-list-padding, 0px)) 0;
        padding: 6px var(--st-menu-list-padding, 0px) 0;
        border-top: $border-width-thin solid $color-border-lighter;
    }

    > .title {
        padding: 8px 8px 2px;
        color: $color-gray-1;
        font-size: 12px;
        font-weight: $font-weight-medium;
        line-height: 16px;

        &[data-variant='label'] {
            @extend %style-label;
            padding-bottom: 4px;
            color: $color-dark;
        }
    }
}
</style>
