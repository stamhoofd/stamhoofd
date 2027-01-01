<template>
    <div class="st-status-picker" role="radiogroup" :aria-label="label" :data-size="size" :data-answered="answered ? '' : undefined" :data-disabled="disabled ? '' : undefined">
        <label
            v-for="option of options"
            :key="option.value"
            class="option"
            :data-variant="option.variant ?? 'gray'"
            :data-selected="option.value === model ? '' : undefined"
            :data-labeled="hasText(option) ? '' : undefined"
            :title="hasText(option) ? undefined : option.label"
        >
            <input
                ref="inputs"
                class="radio"
                type="radio"
                :name="name"
                :value="option.value"
                :checked="option.value === model"
                :disabled="disabled"
                :aria-label="hasText(option) ? undefined : option.label"
                @keydown="onKeydown($event, option.value)"
                @keyup="movesWithArrow = false"
                @click="onClick(option.value)"
            >
            <STIcon class="symbol" :name="option.icon" />
            <span v-if="hasText(option)" class="text">{{ option.label }}</span>
        </label>
    </div>
</template>

<script setup lang="ts" generic="T extends string">
import { computed, nextTick, useId, useTemplateRef } from 'vue';
import STIcon from '../typography/STIcon.vue';
import type { StatusOption } from './StatusOption.ts';

/** The value of the chosen option, or null without a choice. */
const model = defineModel<T | null>({ default: null });

const props = withDefaults(defineProps<{
    /** Two or three options, which stand next to each other. */
    options: StatusOption<T>[];
    /** Translated name of the question, for screen readers. */
    label: string;
    /** Medium (84 px high, as wide as its container) shows the icon and the text. Small (44 px high) shows the icons, for in a list row. */
    size?: 'small' | 'medium';
    /**
     * Which options of a small picker also show their text, next to the icon. `selected` is for little room: only the
     * chosen option, or the first one without a choice. Without texts, the row has to show the answer as text.
     */
    labels?: 'none' | 'selected' | 'all';
    disabled?: boolean;
}>(), {
    size: 'medium',
    labels: 'none',
    disabled: false,
});

const emit = defineEmits<{
    /**
     * An option was clicked, or confirmed with the space bar, also when it was already chosen: for asking or editing a reason.
     * Comes after the update of the model. Moving with the arrow keys only updates the model, so save the answer there.
     */
    choose: [value: T];
}>();

const name = useId();
const inputs = useTemplateRef<HTMLInputElement[]>('inputs');
const answered = computed(() => props.options.some(option => option.value === model.value));

function hasText(option: StatusOption<T>) {
    if (props.size !== 'small' || props.labels === 'all') {
        return true;
    }
    return props.labels === 'selected' && option.value === (answered.value ? model.value : props.options[0]?.value);
}

/** Browsers also send a click to the radio that an arrow key selects. */
let movesWithArrow = false;

function onKeydown(event: KeyboardEvent, value: T) {
    movesWithArrow = event.key.startsWith('Arrow');

    // The space bar does not click a radio that is already selected
    if (event.key === ' ' && value === model.value) {
        event.preventDefault();
        if (!event.repeat) {
            emit('choose', value);
        }
    }
}

function onClick(value: T) {
    const confirmed = !movesWithArrow;
    movesWithArrow = false;

    if (value !== model.value) {
        model.value = value;
        // The browser already selected the radio, also when the parent does not accept the change
        nextTick(syncInputs).catch(console.error);
    }
    if (confirmed) {
        emit('choose', value);
    }
}

function syncInputs() {
    for (const input of inputs.value ?? []) {
        input.checked = input.value === model.value;
    }
}
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;
@use '../typography/status-colors.scss' as *;

.st-status-picker {
    display: grid;
    grid-auto-flow: column;
    // Equally wide, unless a long word needs more
    grid-auto-columns: minmax(min-content, 1fr);
    gap: 8px;

    &[data-size='small'] {
        grid-auto-columns: minmax(44px, max-content);
        gap: 6px;
        width: max-content;
    }

    &[data-disabled] {
        opacity: 0.5;
    }
}

.option {
    @include status-field;

    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 9px;
    box-sizing: border-box;
    min-height: 84px;
    padding: 8px 5px;
    border: $border-width solid $color-border;
    border-radius: 12px;
    background: $color-background;
    color: $color-dark;
    font-size: 15px;
    font-weight: $font-weight-semibold;
    line-height: 1.2;
    text-align: center;
    // The body breaks words anywhere, so a column would never grow for a long word
    overflow-wrap: break-word;
    word-break: normal;
    transition: background-color 0.15s, border-color 0.15s, color 0.15s;
    -webkit-tap-highlight-color: transparent;

    // Three options with a word like "Verontschuldigd" still fit next to each other
    @media (max-width: 360px) {
        padding: 8px 4px;
        font-size: 13px;
    }

    > .symbol {
        --st-icon-size: 30px;
        color: var(--status-icon);
        transition: color 0.15s;
    }

    &[data-variant='warning'] > .symbol {
        @include dark-sign;
    }

    &[data-selected] {
        border-color: var(--status-border);
        background: var(--status-background);
        box-shadow: inset 0 0 0 1px var(--status-border);
        color: var(--status-text);
    }

    &:has(> .radio:focus-visible) {
        @include focus-outline;
        outline-offset: 2px;
    }

    &:active:not(:has(> .radio:disabled)) {
        transform: scale(0.98);
    }
}

// Receives the clicks on the whole field, border included
.radio {
    position: absolute;
    inset: calc(-1 * #{$border-width});
    z-index: 1;
    width: calc(100% + 2 * #{$border-width});
    height: calc(100% + 2 * #{$border-width});
    margin: 0;
    opacity: 0;
    cursor: pointer;
    touch-action: manipulation;

    &:disabled {
        cursor: default;
    }
}

// Once there is an answer, only that answer keeps its color
.st-status-picker[data-answered] > .option:not([data-selected]) {
    color: $color-gray-text;

    > .symbol {
        background: none;
        color: $color-gray-5;
    }
}

.st-status-picker[data-size='small'] > .option {
    flex-direction: row;
    gap: 6px;
    min-height: 44px;
    padding: 0;
    font-size: 14px;
    white-space: nowrap;

    &[data-labeled] {
        padding: 0 12px 0 10px;

        // Leaves more room for the name in the row
        @media (max-width: 380px) {
            gap: 4px;
            padding: 0 8px 0 6px;
            font-size: 13px;
        }
    }

    > .symbol {
        --st-icon-size: 22px;
    }
}

// Darker than with a text, because the icon is all there is
.st-status-picker[data-size='small'][data-answered] > .option:not([data-selected]):not([data-labeled]) > .symbol {
    color: $color-gray-1;
}
</style>
