<template>
    <dl class="st-definition-list" :class="{ 'details-grid': size === 'medium' }" :data-size="size">
        <slot />
    </dl>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
    /** Small has the text style of a description, for a few short values below the title of a row in an STList. */
    size?: 'small' | 'medium';
}>(), {
    size: 'medium',
});

defineSlots<{
    /** The STDefinitionListItem rows. */
    default?(): any;
}>();
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/text-styles' as *;

.st-definition-list[data-size='small'] {
    @extend %style-description-small;
    display: grid;
    // The minimum lines up the values of lists below each other, such as in the rows of an STList
    grid-template-columns: minmax(72px, max-content) minmax(0, 1fr);
    align-items: baseline;
    gap: 6px 12px;
    margin: 0;
    overflow-wrap: anywhere;

    // STListItemTitle already has space below it, a description does not
    :not(h2, h3, h4) + & {
        padding-top: 8px;
    }

    &:empty {
        display: none;
    }
}
</style>
