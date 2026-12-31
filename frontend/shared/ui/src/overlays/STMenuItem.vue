<template>
    <div
        :id="id"
        ref="element"
        class="st-menu-item"
        role="option"
        :aria-selected="active"
        :aria-checked="check ? checked : undefined"
        :aria-disabled="disabled || undefined"
        :aria-description="infoDescription"
        :data-active="active && menu?.showsActive.value ? '' : undefined"
        :data-disabled="disabled ? '' : undefined"
        :data-pressed="pressed ? '' : undefined"
        :data-large-image="$slots.right ? '' : undefined"
        @mousedown.prevent
        @pointerdown="onPointerdown"
        @pointermove="onHover"
        @click="onClick"
    >
        <span v-if="check === 'checkbox'" class="checkbox" inert>
            <STCheckbox :model-value="checked" :disabled="disabled" :pressed="pressed" size="small" />
        </span>
        <span v-if="icon" class="item-icon">
            <STIcon :name="icon" size="small" />
        </span>
        <slot name="left" />
        <span class="text">
            <span class="label">
                <template v-for="(part, index) of labelParts" :key="index">
                    <mark v-if="part.match">{{ part.text }}</mark>
                    <template v-else>{{ part.text }}</template>
                </template>
                <template v-if="detail">{{ ' ' }}<span class="detail">{{ detail }}</span></template>
            </span>
            <span v-if="description" class="description">{{ description }}</span>
        </span>
        <!-- A count next to a large image would compete with it -->
        <span v-if="count !== undefined && !$slots.right" class="count">{{ count }}</span>
        <span v-if="$slots.right" class="right">
            <slot name="right" />
        </span>
        <!-- Enter and space choose the item, and arrow right opens the information -->
        <span v-if="infoLabel" class="info" @click.stop @pointerdown.stop>
            <STButton variant="icon" icon="info-circle" size="small" :label="infoLabel" :touch-area="{}" v-bind="{ tabindex: -1 }" @click="showInfo" />
        </span>
        <!-- Keeps the info buttons of all items below each other -->
        <span v-if="infoLabel && check === 'checkmark' && !checked" class="checkmark-space" />
        <STIcon v-if="check === 'checkmark' && checked" class="checkmark" name="success-line" size="small" variant="primary" />
        <span v-if="arrow" class="arrow">
            <STIcon name="arrow-right-small" size="small" />
        </span>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, useId, useTemplateRef, watch } from 'vue';
import STButton from '../actions/STButton.vue';
import { usePressed } from '../hooks/usePressed.ts';
import STCheckbox from '../inputs/STCheckbox.vue';
import STIcon from '../typography/STIcon.vue';
import { useMenu } from './useMenu.ts';

const props = defineProps<{
    /** Wraps when it does not fit on one line. */
    label: string;
    /** Smaller gray text below the label, e.g. the date of an event. Wraps like the label. */
    description?: string;
    /** A few words in smaller gray text after the label, e.g. the ages of an age group. */
    detail?: string;
    /** Marks every occurrence of this text in the label, e.g. the search query. */
    highlight?: string;
    /**
     * Marks this part of the label instead of `highlight`, from `start` up to `end`, e.g. where a search with its own
     * rules matched it. Null marks nothing, e.g. for an item that the search found by something else than its label.
     */
    highlightRange?: { start: number; end: number } | null;
    /** Icon on the left, e.g. the icon of a filter. Same color as the icons in a context menu. */
    icon?: string;
    /** checkbox: a checkbox on the left, to choose several items. checkmark: a checkmark on the right when checked, to choose one item. */
    check?: 'checkbox' | 'checkmark';
    checked?: boolean;
    /** Number on the right, e.g. how many results the item has. Not shown with content in the right slot. */
    count?: number;
    /** An arrow on the right: the item opens another view. */
    arrow?: boolean;
    disabled?: boolean;
    /** Shows an info button before the checkmark with this accessible name, that emits `info`. With a mouse, the button only shows on the item below the mouse. */
    infoLabel?: string;
    /** What the info button tells in short, for screen readers. */
    infoDescription?: string;
    /** Identifies the item when the list renders it again, e.g. after a new search query, so going back to the menu selects the item that opened the next view. */
    value?: string;
}>();

const emit = defineEmits<{
    /** A click, or Enter or space while the item is selected. A checkmark item that is already checked submits the STMenu instead. */
    click: [];
    /** A click on the info button, or arrow right while the item is selected. */
    info: [];
}>();

defineSlots<{
    /** Before the label, after the checkbox: an STThumbnail (with `largerOnTouch`, like the row) or a colored STIcon of a value. */
    left?(): any;
    /** Before a checkmark or arrow: a large STThumbnail of an image that is too small to read at the left, such as the cover photo of an activity. The row gets more padding around it and shows no count. */
    right?(): any;
}>();

const id = useId();
const element = useTemplateRef('element');
const menu = useMenu();
const active = computed(() => menu?.activeId.value === id);
// Also on touch screens, where the selected item has no background
const { pressed, onPointerdown } = usePressed(() => !props.disabled);

const labelParts = computed(() => props.highlightRange !== undefined ? splitRange(props.label, props.highlightRange) : splitHighlight(props.label, props.highlight));

function splitRange(label: string, range: { start: number; end: number } | null) {
    if (!range || range.end <= range.start) {
        return [{ text: label, match: false }];
    }
    return [
        { text: label.slice(0, range.start), match: false },
        { text: label.slice(range.start, range.end), match: true },
        { text: label.slice(range.end), match: false },
    ].filter(part => part.text);
}

function splitHighlight(label: string, query: string | undefined) {
    const search = query?.trim();
    if (!search) {
        return [{ text: label, match: false }];
    }
    // Positions come from the label itself: lowercasing can change the length of a string
    const pattern = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
    const parts: { text: string; match: boolean }[] = [];
    let start = 0;
    for (const match of label.matchAll(pattern)) {
        if (match.index > start) {
            parts.push({ text: label.slice(start, match.index), match: false });
        }
        parts.push({ text: match[0], match: true });
        start = match.index + match[0].length;
    }
    if (start < label.length) {
        parts.push({ text: label.slice(start), match: false });
    }
    return parts;
}

function activate() {
    if (!props.disabled) {
        emit('click');
    }
}

function showInfo() {
    if (!props.disabled) {
        menu?.select(id);
        emit('info');
    }
}

function onClick() {
    if (props.disabled) {
        return;
    }
    if (menu) {
        menu.choose(id);
    } else {
        emit('click');
    }
}

// Only a mouse: a finger that scrolls the list or taps an item does not select it
function onHover(event: PointerEvent) {
    if (event.pointerType === 'mouse' && !props.disabled && !(active.value && menu?.showsActive.value)) {
        menu?.hover(id);
    }
}

// A selected item that becomes disabled can no longer be selected
watch(() => props.disabled, () => {
    menu?.refresh();
});

let unregister: (() => void) | null = null;
onMounted(() => {
    unregister = menu?.registerItem({
        id,
        element: () => element.value,
        disabled: () => props.disabled,
        label: () => props.label,
        checkable: () => !!props.check,
        value: () => props.value,
        submits: () => props.check === 'checkmark' && props.checked,
        activate,
        showInfo: () => props.infoLabel ? showInfo : null,
    }) ?? null;
});
onBeforeUnmount(() => {
    unregister?.();
});
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;
@use '@stamhoofd/scss/base/text-styles';

.st-menu-item {
    @extend %style-context-menu-item;
    display: flex;
    align-items: center;
    gap: 9px;
    box-sizing: border-box;
    min-height: 32px;
    padding: 3px 8px;
    border-radius: $border-radius;
    color: $color-dark;
    cursor: pointer;
    user-select: none;
    touch-action: manipulation;
    -webkit-tap-highlight-color: rgba(0, 0, 0, 0);
    position: relative;
    isolation: isolate;

    // The pressed state, like the click layer of a selectable STListItem: it shows at once and fades out
    &::before {
        content: '';
        position: absolute;
        inset: 0;
        z-index: -1;
        border-radius: inherit;
        background: $color-background-shade-darker;
        opacity: 0;
        pointer-events: none;
        transition: opacity 0.4s 0.1s;
    }

    &[data-pressed]::before {
        opacity: 1;
        transition: none;
    }

    // A comfortable touch target on touch screens, at least as roomy as with a mouse at the larger font size. The
    // horizontal padding stays, so the labels line up with the header.
    @media (pointer: coarse) {
        gap: 12px;
        min-height: 44px;
        padding-top: 9px;
        padding-bottom: 9px;
    }

    // Room around a large image, so it does not touch the edges of the row and its pressed background
    &[data-large-image] {
        padding-top: 6px;
        padding-bottom: 6px;

        @media (pointer: coarse) {
            padding-top: 12px;
            padding-bottom: 12px;
        }
    }

    &[data-active] {
        background: $color-background-shade-darker;
    }

    &[data-disabled] {
        opacity: 0.4;
        cursor: not-allowed;
    }

    > .checkbox {
        display: flex;
        flex: none;
        // The item handles the click, so the checkbox only shows the state
        pointer-events: none;
    }

    > .item-icon,
    > .right,
    > .arrow {
        display: flex;
        flex: none;
    }

    > .text {
        display: flex;
        flex: 1 1 auto;
        flex-direction: column;
        min-width: 0;

        // Moves to the next line as a whole
        .detail {
            display: inline-block;
            color: $color-gray-text;
            font-size: 12px;
            // Keeps the row as high as one without a detail
            line-height: 16px;

            // The label is larger here, see %style-context-menu-item
            @media (max-width: 450px) {
                font-size: 13px;
            }
        }

        // A long label or description wraps, so it stays readable in a narrow menu
        > .label,
        > .description {
            overflow-wrap: anywhere;
        }

        > .label {
            line-height: 20px;

            > mark {
                border-radius: 2px;
                background: color-mix(in srgb, $color-warning 30%, transparent);
                color: inherit;
            }
        }

        > .description {
            color: $color-gray-text;
            font-size: 12px;
            font-weight: $font-weight-default;
            line-height: 16px;
        }
    }

    > .info {
        display: flex;
        flex: none;

        // Keeps its room, so the label does not wrap differently on hover
        @media (hover: hover) and (pointer: fine) {
            opacity: 0;
        }
    }

    &:hover > .info,
    &[data-active] > .info {
        opacity: 1;
    }

    > .checkmark-space {
        flex: none;
        width: 16px;
    }

    > .count {
        flex: none;
        color: $color-gray-1;
        font-size: 12px;
        font-variant-numeric: tabular-nums;
    }
}
</style>
