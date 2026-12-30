<template>
    <div class="float-input input st-number-input" :class="{ error: !isValid || invalid, disabled }" :data-size="size" :data-mark="mark || icon ? markAlign : undefined">
        <div class="clear">
            <div class="left">
                <!--
                    We use type = text here because the specs of number inputs ensure that we can't get
                    the raw string modelValue, but we need this for our placeholder logic.
                    Also inputmode is more specific on mobile devices.
                    Only downside is that we lose the stepper input on desktop.
                -->
                <input
                    ref="input"
                    v-model="text"
                    type="text"
                    :inputmode="inputmode"
                    :disabled="disabled"
                    :aria-label="label"
                    :aria-invalid="!isValid || invalid || undefined"
                    @keydown.up="onArrowKey($event, 1)"
                    @keydown.down="onArrowKey($event, -1)"
                    @change="updateModelValue()"
                    @input="updateModelValue({ final: false })"
                >
                <div v-if="!text.length" class="placeholder">
                    {{ placeholder }}
                </div>
                <div v-else>
                    <span>{{ text }}</span> {{ suffix }}
                </div>
                <span v-if="mark || icon" class="mark" aria-hidden="true">
                    <STIcon v-if="icon" :name="icon" size="small" />
                    <template v-else>{{ mark }}</template>
                </span>
            </div>

            <div class="right">
                <slot name="right" />
            </div>
        </div>
    </div>
</template>

<script lang="ts" setup>
import { computed, useTemplateRef } from 'vue';
import STIcon from '../typography/STIcon.vue';
import { useNumberInputText } from './useNumberInput.ts';

const props = withDefaults(defineProps<{
    /** Smallest allowed value, in the stored integer (see `fractionDigits`). */
    min?: number | null;
    /** Largest allowed value, in the stored integer (see `fractionDigits`). */
    max?: number | null;
    placeholder?: string;
    /** Unit after the number, e.g. `euro` or `km`. */
    suffix?: string;
    disabled?: boolean;
    /** An empty field sets the model to `min` (or 0) instead of null. */
    required?: boolean;

    /**
     * Defines how the values are stored as integers.
     *
     * 2 means that a value of 1 represents 0,01
     * 4 means that a value of 1 represents 0,0001
     */
    fractionDigits?: number;

    /**
     * Maximum decimal places to allow.
     * E.g. fraction digits is set to 4, but you won't allow values smaller than 0,01, set this to 2 (= maximum).
     * when fraction digits is set to 4 and round fraction digits is set to 0, it will round all fractions (0,5 becomes 1)
     */
    roundFractionDigits?: number | null;
    /** The number is a percentage: `1.250` is 1,25 and not 1250. Does not add a `%`, use `suffix` for that. */
    percentage?: boolean;
    /** Corrects an out of range or invalid value when the field loses focus, and a missing required value when it mounts. */
    autoFix?: boolean;
    /** Accessible name. Omit when a surrounding label element already names the field. */
    label?: string;
    /** Shows the error border, e.g. when the parent rejects the value. Out of range or invalid text always shows it. */
    invalid?: boolean;
    /** Small for a side panel with many fields next to each other. For a letter or icon in the field, use `mark` or `icon`. */
    size?: 'small' | 'medium';
    /** One letter that says what the number is, where there is no room for a label above the field, e.g. `B` for the width. Screen readers only read `label`: also show it to others, e.g. in a tooltip on the field. */
    mark?: string;
    /** Icon instead of a letter as `mark`. */
    icon?: string;
    /** Side of the `mark` or `icon`. Left when it is read before the number, e.g. the letter of a row. */
    markAlign?: 'left' | 'right';
    /** Leaves arrow up and down to the parent instead of stepping, e.g. in an `STMenu` that moves to its options. */
    ignoreArrowKeys?: boolean;
}>(), {
    min: null,
    max: null,
    placeholder: '',
    suffix: '',
    disabled: false,
    required: true,
    fractionDigits: 2,
    roundFractionDigits: null,
    percentage: false,
    autoFix: true,
    label: undefined,
    invalid: false,
    size: 'medium',
    mark: undefined,
    icon: undefined,
    markAlign: 'right',
    ignoreArrowKeys: false,
});

defineSlots<{
    /** Content at the right of the field, e.g. a button. */
    right?(): any;
}>();

const model = defineModel<number | null>({ default: null });
const inputElement = useTemplateRef<HTMLInputElement>('input');
const { text, isValid, multipier, stepModelValue, updateModelValue, validateText } = useNumberInputText(computed(() => props), model, inputElement);
// Also with autoFix off, where isValid is always true to keep the look of the legacy input boxes
const valid = computed(() => validateText(text.value, { valueIfNaN: null }).isValid);

// Whole numbers get the keyboard without a decimal separator
const inputmode = computed(() => (props.roundFractionDigits ?? props.fractionDigits) > 0 ? 'decimal' : 'numeric');

function onArrowKey(event: KeyboardEvent, add: number) {
    if (props.ignoreArrowKeys) {
        return;
    }
    event.preventDefault();
    // One step is one displayed unit, so ArrowUp on a price adds 1 euro and not 1 cent
    stepModelValue(add * multipier.value);
}

defineExpose({
    focus: (options?: FocusOptions) => inputElement.value?.focus(options),
    /** False while the text is not a number or out of range. An empty optional field is valid and has a null model. */
    valid,
});
</script>

<style lang="scss" scoped>
@use "@stamhoofd/scss/base/variables.scss" as *;

.float-input {
    position: relative;

    // Clear any padding or margin
    padding: 0 !important;

    .clear {
        position: relative;
        display: grid;
        grid-template-columns: 1fr auto;
        align-items: center;
        min-width: 100px;

        > .left {
            position: relative;
            text-overflow: ellipsis;
            overflow: hidden;
            white-space: nowrap;
            height: $input-height; // In case the input is empty, need to maintain the height with the absolute positioned input

            & > div {
                pointer-events: none;
                user-select: none;
                white-space: nowrap;
                padding: 5px 15px;

                span {
                    white-space: pre;
                }

                &.placeholder {
                    color: $color-gray-5;
                    opacity: 1;
                }
            }

            & > input {
                position: absolute;
                left: 0;
                right: 0;
                top: 0;
                bottom: 0;
                opacity: 0;
                width: 100%;
                box-sizing: border-box;
                padding: 5px 15px;
                height:  calc(#{$input-height} - 2 * #{$border-width});
                line-height: calc(#{$input-height} - 10px - 2 * #{$border-width});

                &:focus {
                    opacity: 1;

                    & + div {
                        opacity: 0.5;

                        span {
                            visibility: hidden;
                        }
                    }
                }
            }
        }

        > .right {
            padding: 5px 15px;
            text-align: right;

            &:empty {
                display: none;
            }
        }
    }
}

.st-number-input.input[data-size='small'] {
    width: 100%;
    max-width: none;
    height: 32px;
    min-height: 0;
    box-sizing: border-box;
    border-radius: 7px;

    .clear {
        min-width: 0;

        > .left {
            height: 30px;

            > input, > div {
                box-sizing: border-box;
                height: 30px;
                line-height: 30px;
                padding: var(--st-number-input-padding, 0 8px);
                font-size: 13px;
                font-variant-numeric: tabular-nums;

                // iOS zooms in on a field with smaller text
                @media (max-width: 450px) {
                    font-size: 16px;
                }
            }
        }
    }
}

.st-number-input.input[data-mark] {
    --st-number-input-mark-width: 40px;

    &[data-size='small'] {
        --st-number-input-mark-width: 26px;
    }

    .mark {
        position: absolute;
        top: 0;
        bottom: 0;
        right: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        width: var(--st-number-input-mark-width);
        color: $color-gray-text;
        font-size: 12px;
        font-weight: $font-weight-semibold;
        // A click on it places the cursor in the field
        pointer-events: none;
    }

    .clear > .left {
        > input, > div {
            padding-right: var(--st-number-input-mark-width);
        }

        // A long number ends before the mark
        > div {
            overflow: hidden;
            text-overflow: ellipsis;
        }
    }

    &[data-mark='left'] {
        .mark {
            right: auto;
            left: 0;
        }

        .clear > .left {
            > input, > div {
                padding-right: 8px;
                padding-left: var(--st-number-input-mark-width);
            }
        }
    }
}
</style>
