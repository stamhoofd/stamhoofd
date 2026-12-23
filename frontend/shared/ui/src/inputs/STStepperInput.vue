<template>
    <div
        class="stepper-input st-stepper-input"
        :role="label ? 'group' : undefined"
        :aria-label="label"
        @keydown.up.exact.prevent="step(1, $event.repeat)"
        @keydown.down.exact.prevent="step(-1, $event.repeat)"
    >
        <button
            class="icon min"
            type="button"
            :disabled="disabled"
            :aria-disabled="atMinimum || undefined"
            :aria-label="decreaseLabel"
            @click="step(-1)"
        />
        <hr aria-hidden="true">
        <button
            class="icon plus"
            type="button"
            :disabled="disabled"
            :aria-disabled="atMaximum || undefined"
            :aria-label="increaseLabel"
            @click="step(1)"
        />
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';

const model = defineModel<number>({ required: true });

const props = withDefaults(defineProps<{
    /** Accessible name of the minus button, e.g. Verlagen. */
    decreaseLabel: string;
    /** Accessible name of the plus button, e.g. Verhogen. */
    increaseLabel: string;
    /** Smallest allowed value. */
    min?: number | null;
    /** Largest allowed value. */
    max?: number | null;
    disabled?: boolean;
    /** Accessible name of the two buttons together, e.g. Aantal. Omit when the buttons belong to a field next to them. */
    label?: string;
}>(), {
    min: null,
    max: null,
    disabled: false,
    label: undefined,
});

const emit = defineEmits<{
    /** A click or arrow key on a button that is at its limit, e.g. to tell why the value does not change. */
    limit: [limit: 'min' | 'max'];
}>();

function constrain(value: number): number {
    if (props.min !== null && value < props.min) {
        return props.min;
    }
    if (props.max !== null && value > props.max) {
        return props.max;
    }
    return value;
}

// A value outside the range still steps to the nearest limit
const atMinimum = computed(() => constrain(model.value - 1) === model.value);
const atMaximum = computed(() => constrain(model.value + 1) === model.value);

function step(add: 1 | -1, repeated = false) {
    if (props.disabled) {
        return;
    }
    const value = constrain(model.value + add);
    if (value === model.value) {
        // A held arrow key reports the limit once
        if (!repeated) {
            emit('limit', add > 0 ? 'max' : 'min');
        }
        return;
    }
    model.value = value;
}
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.st-stepper-input {
    display: inline-flex;
    flex-direction: row;
    // Relative to the background it is shown on (e.g. a shaded column)
    background: $color-current-background-shade;
    border-radius: $border-radius;
    align-items: stretch;
    height: $input-height;
    vertical-align: middle;
    // No paint containment: it would clip the focus ring and the touch area
    contain: size layout style;
    width: 52px * 2 - $border-width;

    > hr {
        width: $border-width;
        flex-basis: $border-width;
        height: 19px;
        background: $color-gray-2;
        border-radius: calc($border-width / 2);
        border: 0;
        outline: 0;
        transition: opacity 0.2s;
        align-self: center;
        margin: 0;
        padding: 0;
        display: block;
    }

    // The line makes room for the pressed background, so not for a button that does not show one
    &:has(> button:active:not(:disabled, [aria-disabled='true'])) > hr {
        transition: none;
        opacity: 0;
    }

    > button {
        padding: 5px 14px;
        line-height: 1;
        border-radius: $border-radius;
        -webkit-tap-highlight-color: rgba(0, 0, 0, 0);
        transition: background-color 0.2s;
        touch-action: manipulation;
        user-select: none;
        cursor: pointer;
        outline: 0;
        display: block;
        // For the touch area below
        position: relative;
        // .icon hides its overflow, which would clip the touch area below
        overflow: visible;

        &:last-child {
            margin-left: -$border-width;
        }

        &:first-child {
            margin-right: -$border-width;
        }

        &:not(:disabled, [aria-disabled='true']) {
            @media (hover: hover) {
                &:hover {
                    background: var(--color-current-background-shade-darker, #{$color-background-shade-darker});
                }
            }

            &:active {
                background: var(--color-current-background-shade-darker, #{$color-background-shade-darker});
                transition: none;
            }
        }

        &:disabled,
        &[aria-disabled='true'] {
            cursor: default;

            &::before {
                opacity: 0.4;
            }
        }

        // Primary focus ring, like STCheckbox
        &:focus-visible {
            outline: 2px solid $color-primary;
            outline-offset: 2px;
            z-index: 1;
        }

        // At least 44 px high under a finger, without changing the look
        @media (pointer: coarse) {
            &::after {
                content: '';
                position: absolute;
                left: 0;
                right: 0;
                top: min(0px, calc((#{$input-height} - 44px) / 2));
                bottom: min(0px, calc((#{$input-height} - 44px) / 2));
            }
        }
    }
}
</style>
