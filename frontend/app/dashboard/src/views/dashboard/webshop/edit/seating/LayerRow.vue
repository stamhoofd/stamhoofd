<template>
    <button type="button" class="layer-row" :class="{ selected }" :aria-current="selected || undefined">
        <STIcon v-if="icon" :name="icon" size="small" />
        <span class="name">{{ name }}</span>
        <slot name="right" />
    </button>
</template>

<script lang="ts" setup>
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';

/** One line in the layer list of an editor: lower than an STListItem and without lines, so a whole hall fits. */
defineProps<{
    name: string;
    icon?: string;
    selected?: boolean;
}>();

defineSlots<{ right?: () => any }>();
</script>

<style lang="scss">
@use '@stamhoofd/scss/base/variables.scss' as *;

.layer-row {
    display: flex;
    align-items: center;
    gap: 9px;
    box-sizing: border-box;
    width: 100%;
    height: 30px;
    padding: 0 8px;
    border-radius: 6px;
    font-size: 13px;
    font-weight: $font-weight-medium;
    text-align: left;
    color: $color-dark;
    cursor: pointer;
    touch-action: manipulation;

    > .name {
        flex-grow: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    > .count {
        flex-shrink: 0;
        white-space: nowrap;
        font-size: 12px;
        color: $color-gray-text;
    }

    &:hover {
        background: $color-background-shade;
    }

    &.selected {
        background: $color-primary-background;

        &, .icon, > .count {
            color: $color-primary;
        }
    }
}
</style>
