<template>
    <STListItem v-if="!label && !selectionLabel && !loading" :class="{ contextual }" @contextmenu="$emit('contextmenu', $event)">
        <template v-if="$slots.left" #left>
            <slot name="left" />
        </template>
        <div class="content">
            <slot />
        </div>
    </STListItem>
    <article
        v-else
        class="st-table-row"
        :class="{ selected, contextual, loading, selectable: selectionLabel || loading === 'selectable', 'has-left': $slots.left }"
        @contextmenu="$emit('contextmenu', $event)"
    >
        <div v-if="selectionLabel" class="selection" @click="onSelectionClick">
            <label :for="checkboxId" />
            <STCheckbox :id="checkboxId" v-model="selected" size="small" :aria-label="selectionLabel" />
        </div>
        <div v-if="$slots.left" class="left">
            <slot name="left" />
        </div>
        <div class="content">
            <slot />
            <button v-if="label" type="button" :aria-label="label" :title="tooltip" @click="$emit('click', $event)" />
        </div>
    </article>
</template>

<script setup lang="ts">
import STCheckbox from '#inputs/STCheckbox.vue';
import { useId } from 'vue';
import STListItem from './STListItem.vue';

const checkboxId = useId();

defineProps<{
    /** Accessible name of the row action, independent of selection. */
    label?: string;
    /** Full text for truncated content beneath the row action. */
    tooltip?: string;
    /** Accessible name of the checkbox. */
    selectionLabel?: string;
    /** Highlight this row while its context menu is open. */
    contextual?: boolean;
    /** Keep the layout of a row with an action, without its controls. Use selectable to also leave room for the checkbox. */
    loading?: boolean | 'selectable';
}>();

const selected = defineModel<boolean>('selected', { default: false });
const emit = defineEmits<{
    click: [event: MouseEvent];
    contextmenu: [event: MouseEvent];
    /** Shift-click asks the parent to select a range in list order. */
    range: [event: MouseEvent];
}>();

defineSlots<{
    /** Non-interactive row content, typically STTableRowTitle. */
    default(): unknown;
    /** Decorative content before the text, such as an STThumbnail. */
    left?(): unknown;
}>();

function onSelectionClick(event: MouseEvent) {
    if (event.shiftKey) {
        event.preventDefault();
        emit('range', event);
    } else if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        selected.value = !selected.value;
    }
}
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;

.content {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    min-width: 0;
    text-align: left;

    > :deep(* + :not(button, [data-secondary-text] + [data-secondary-text])) {
        margin-block-start: 5px;
    }
}

.st-table-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    padding: 13px 10px;
    position: relative;
    border-radius: $border-radius;
    user-select: none;

    --action-start: 0px;

    &.selectable {
        grid-template-columns: 32px minmax(0, 1fr);
        --action-start: 42px;
    }

    &.has-left {
        grid-template-columns: auto minmax(0, 1fr);
    }

    &.selectable.has-left {
        grid-template-columns: 32px auto minmax(0, 1fr);
    }

    > .left {
        margin-right: 12px;
    }

    // Also the last column when a loading row has no checkbox before it
    > .content {
        grid-column: -2;
    }

    &.loading {
        pointer-events: none;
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
        inset: 0 0 0 var(--action-start);
        cursor: pointer;
        border-radius: inherit;

        &:focus-visible {
            outline: 2px solid $color-primary;
        }
    }

    @media (hover: hover) {
        &:not(.selected, .contextual):hover { background: $color-background-shade; }
    }

    &.selected {
        background: $color-primary-background;
    }

    &.selected.contextual::after {
        content: '';
        position: absolute;
        inset: 0;
        border: 1px solid $color-primary;
        border-radius: inherit;
        pointer-events: none;
    }

    &.selected + &.selected {
        border-top-left-radius: 0;
        border-top-right-radius: 0;
    }

    &.selected:has(+ &.selected) {
        border-bottom-left-radius: 0;
        border-bottom-right-radius: 0;
    }

    &.selected.contextual + &.selected.contextual::after {
        border-top-width: 0;
    }

    &.selected.contextual:has(+ &.selected.contextual)::after {
        border-bottom-width: 0;
    }

    &:not(.selected, .contextual) + &:not(.selected, .contextual)::before {
        content: '';
        position: absolute;
        inset: 0 10px auto max(10px, var(--action-start));
        border-top: $border-width-thin solid $color-border;
    }

    // The hover background replaces the line. A phone has no such background, but a tapped row there keeps :hover.
    @media (hover: hover) {
        &:not(.selected, .contextual):hover + &::before,
        & + &:not(.selected, .contextual):hover::before {
            content: none;
        }
    }
}

.contextual:not(.selected) {
    background: $color-primary-background;
    box-shadow: inset 0 0 0 1px $color-primary;
}
</style>
