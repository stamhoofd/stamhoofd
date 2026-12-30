<template>
    <div class="st-sidebar-item" :data-selected="selected ? '' : undefined">
        <button type="button" class="main" :aria-current="selected ? 'true' : undefined" @click="emit('click', $event)">
            <STIcon v-if="icon" :name="icon" size="small" :variant="selected ? 'primary' : undefined" />
            <span class="st-sidebar-item-label">{{ label }}</span>
            <span v-if="count !== undefined" class="st-sidebar-item-count">{{ count }}</span>
            <slot name="right" />
        </button>
        <div v-if="$slots.actions" class="actions">
            <slot name="actions" />
        </div>
    </div>
</template>

<script setup lang="ts">
import STIcon from '../typography/STIcon.vue';

defineProps<{
    /** Truncates on one line. */
    label: string;
    icon?: string;
    /** The item that is open or that you are editing. */
    selected?: boolean;
    /** Number on the right, e.g. how many seats a zone has. */
    count?: number;
}>();

const emit = defineEmits<{
    click: [event: MouseEvent];
}>();

defineSlots<{
    /** A small STIcon or STSpinner that shows a state, e.g. a lock. Part of the button, so its `label` is read with the name of the item. */
    right?(): unknown;
    /** Small icon buttons with their own action, e.g. to delete the item. */
    actions?(): unknown;
}>();
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.st-sidebar-item {
    display: flex;
    align-items: center;
    min-width: 0;
    border-radius: 6px;
    color: $color-dark;

    @media (hover: hover) {
        &:hover {
            background: $color-background-shade;
        }
    }

    &:not([data-selected]):has(> .main:active) {
        background: $color-background-shade-darker;
    }

    &[data-selected] {
        background: $color-primary-background;
        @include color-on-background($color-primary);
    }

    > .main {
        display: flex;
        flex: 1 1 auto;
        align-items: center;
        gap: 9px;
        box-sizing: border-box;
        min-width: 0;
        height: 30px;
        padding: 0 8px;
        border-radius: inherit;
        color: inherit;
        font-size: 13px;
        font-weight: $font-weight-medium;
        text-align: left;
        cursor: pointer;
        touch-action: manipulation;
        -webkit-tap-highlight-color: rgba(0, 0, 0, 0);

        &:focus-visible {
            @include focus-outline;
            outline-offset: -2px;
        }

        // A comfortable touch target, as high as an STMenuItem
        @media (pointer: coarse) {
            gap: 12px;
            height: 44px;
            font-size: 15px;
        }

        // Not a class like label or count: the icons with those names have it too
        > .st-sidebar-item-label {
            flex: 1 1 auto;
            min-width: 0;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        > .st-sidebar-item-count {
            flex: none;
            font-size: 12px;
            font-variant-numeric: tabular-nums;
        }
    }

    &:not([data-selected]) > .main > .st-sidebar-item-count {
        color: $color-gray-text;
    }

    > .actions {
        display: flex;
        flex: none;
        align-items: center;
        gap: 10px;
        padding-right: 8px;
    }
}
</style>
