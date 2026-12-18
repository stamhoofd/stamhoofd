<template>
    <article
        class="st-selectable-list-item"
        :class="{ selected, contextual }"
        @contextmenu="$emit('contextmenu', $event)"
    >
        <div class="selection" @click="onSelectionClick">
            <label :for="checkboxId" />
            <STCheckbox :id="checkboxId" v-model="selected" size="small" :aria-label="selectionLabel" />
        </div>
        <div class="content">
            <slot />
            <button type="button" :aria-label="label" :title="tooltip" @click="$emit('click', $event)" />
        </div>
    </article>
</template>

<script setup lang="ts">
import STCheckbox from '#inputs/STCheckbox.vue';
import { useId } from 'vue';

const checkboxId = useId();

defineProps<{
    /** Accessible name of the row action, independent of selection. */
    label: string;
    /** Full text for truncated content beneath the row action. */
    tooltip?: string;
    /** Accessible name of the checkbox. */
    selectionLabel: string;
    /** Highlight this row while its context menu is open. */
    contextual?: boolean;
}>();

const selected = defineModel<boolean>('selected', { required: true });
const emit = defineEmits<{
    click: [event: MouseEvent];
    contextmenu: [event: MouseEvent];
    /** Shift-click asks the parent to select a range in list order. */
    range: [];
}>();

defineSlots<{
    /** Non-interactive row content, typically STListItemSummary. */
    default(): unknown;
}>();

function onSelectionClick(event: MouseEvent) {
    if (event.shiftKey) {
        event.preventDefault();
        emit('range');
    } else if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        selected.value = !selected.value;
    }
}
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;

.st-selectable-list-item {
    display: grid;
    grid-template-columns: 32px minmax(0, 1fr);
    padding: 13px 10px;
    position: relative;
    border-radius: $border-radius;
    user-select: none;

    @media (max-width: 550px) {
        grid-template-columns: 20px minmax(0, 1fr);
    }

    .selection {
        position: relative;
        margin: -2px 0 -4px -4px;
        align-self: start;
        width: fit-content;
        padding: 4px;

        > label {
            position: absolute;
            inset: 0;
            cursor: pointer;
        }
    }

    .content > button {
        position: absolute;
        inset: 0 0 0 42px;
        cursor: pointer;
        border-radius: inherit;

        @media (max-width: 550px) {
            left: 30px;
        }

        &:focus-visible {
            outline: 2px solid $color-primary;
        }
    }

    @media (hover: hover) {
        &:hover { background: $color-background-shade; }
    }

    &.selected, &.contextual {
        background: $color-primary-background;
    }

    &.contextual {
        box-shadow: inset 0 0 0 1px $color-primary;
    }

    &.selected + &.selected {
        border-top-left-radius: 0;
        border-top-right-radius: 0;
    }

    &.selected:has(+ &.selected) {
        border-bottom-left-radius: 0;
        border-bottom-right-radius: 0;
    }

    &:not(.selected, .contextual, :hover) + &:not(.selected, .contextual, :hover)::before {
        content: '';
        position: absolute;
        inset: 0 10px auto 42px;
        border-top: $border-width-thin solid $color-border;

        @media (max-width: 550px) {
            left: 30px;
        }
    }
}
</style>
