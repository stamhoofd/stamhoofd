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
        :class="{ selected, contextual, loading, selectable: selectionLabel || loading === 'selectable' }"
        @contextmenu="$emit('contextmenu', $event)"
    >
        <div v-if="selectionLabel" class="selection" @click="onSelectionClick">
            <label :for="checkboxId" />
            <STCheckbox :id="checkboxId" v-model="selected" size="small" :aria-label="selectionLabel" />
        </div>
        <div v-if="$slots.left" class="left" @click="onContentClick">
            <slot name="left" />
        </div>
        <div class="content" @click="onContentClick">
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

const props = defineProps<{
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
    /** Decorative content before the text, such as a large STThumbnail. The line between two rows starts after it. */
    left?(): unknown;
}>();

/** Content that lies above the button of the row, such as an icon with a tooltip, does the same as that button. */
function onContentClick(event: MouseEvent) {
    if (props.label && event.target instanceof Element && !event.target.closest('button')) {
        emit('click', event);
    }
}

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

    > :deep(* + :not(button, [data-secondary-text])) {
        margin-block-start: 5px;
    }
}

.st-table-row {
    --selection-width: 0px;
    display: grid;
    grid-template-columns: [selection] var(--selection-width) [left] auto [text] minmax(0, 1fr) [end];
    align-content: center;
    box-sizing: border-box;
    // Large enough to tap, also with one line of text
    min-height: 44px;
    padding: 10px;
    position: relative;
    border-radius: $border-radius;
    user-select: none;

    --action-start: 0px;

    &.selectable {
        --selection-width: 32px;
        --action-start: 42px;
    }

    > .left {
        grid-column: left;
        align-self: start;
        display: flex;
        margin-right: 12px;
    }

    > .content {
        grid-column: text;
        align-self: center;
    }

    // The parent can make a loading row higher than its lines, which then stay at the top like the text of a loaded row
    &.loading {
        align-content: start;
        pointer-events: none;
    }

    .selection {
        grid-column: selection;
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
            @include focus-outline;
        }
    }

    @media (hover: hover) {
        &:not(.selected, .contextual):hover {
            --st-thumbnail-ring: #{$color-background-shade};
            background: $color-background-shade;
        }
    }

    &:is(.selected, .contextual) {
        --st-thumbnail-ring: #{$color-primary-background};
    }

    &.selected {
        background: $color-primary-background;
    }

    &.selected.contextual::after {
        content: '';
        position: absolute;
        inset: 0;
        border: 1px solid;
        @include color-on-background($color-primary, border-color);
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
        grid-column: text;
        inset: 0 0 auto;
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
    @include color-on-background($color-primary, --ring-color);
    box-shadow: inset 0 0 0 1px var(--ring-color);
}
</style>
