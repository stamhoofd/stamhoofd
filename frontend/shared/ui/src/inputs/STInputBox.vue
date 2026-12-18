<template>
    <div class="st-input-box" :class="{ 'input-errors': hasError, 'max': width === 'full', indent, 'noTitle': !label }">
        <h4 :style="{ display: label ? 'flex' : 'none' }">
            <label :for="id">{{ label }}</label>
            <div class="right">
                <slot name="right" />
            </div>
        </h4>
        <div :class="{ 'without-title': !label }">
            <slot :id="id" :described-by="hasError ? errorId : undefined" />
        </div>
        <div :id="errorId">
            <slot name="errors">
                <div v-if="error" class="error-box-parent">
                    <div class="error-box" role="alert">
                        {{ error }}
                    </div>
                </div>
            </slot>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, useId } from 'vue';

const props = withDefaults(defineProps<{
    /** Visible name of the field. Without it, give the field its own accessible name. */
    label?: string;
    /** Translated error message below the field. It also gives the field an error border. */
    error?: string;
    /** Gives the field an error border when the errors come in through the `errors` slot. */
    invalid?: boolean;
    /** `full` stretches the field to the width of the parent instead of 315 px. */
    width?: 'default' | 'full';
    /** Aligns the field with the text of a checkbox or radio above it. */
    indent?: boolean;
}>(), {
    label: '',
    error: undefined,
    invalid: false,
    width: 'default',
    indent: false,
});

defineSlots<{
    /** The field. Pass `id` to it so the label names it, and `describedBy` as `aria-describedby` so the error is read with it. */
    default(props: { id: string; describedBy: string | undefined }): any;
    /** Buttons beside the label. */
    right?(): any;
    /** Replaces the error message, for a wrapper that renders its own errors. Set `invalid` when it shows one. */
    errors?(): any;
}>();

const id = useId();
const errorId = useId();
const hasError = computed(() => !!props.error || props.invalid);
</script>

<style lang="scss">
@use '@stamhoofd/scss/base/text-styles.scss';

.st-input-box {
    padding: 10px 0;
    display: block;

    > div {
        max-width: 315px;

        @media (max-width: 500px) {
            max-width: none;
        }
    }

    .st-list + & {
        padding-top: 15px;
    }

    > h4:has(.button) {
        max-width: 315px;

        @media (max-width: 500px) {
            max-width: none;
        }
    }

    h2 + &.noTitle  {
        padding-top: 5px;
    }

    &.max > div {
        max-width: none;
    }

    &.max > h4 {
        max-width: none;
    }

    &:has(.st-list):not(:has(.st-card)) {
        padding-bottom: 5px;
    }

    & + .style-description-small, & + .style-description, + div:not([class]) > .style-description-small:first-child {
        margin-top: -5px;
        padding-bottom: 15px;
    }

    &.indent {
        padding-left: 35px;

        @media (max-width: 450px) {
            padding-left: 0;
        }
    }

    &.custom-bottom-box {
        padding-bottom: 0;
    }

    &.no-padding {
        // Keep 5px padding at bottom to compensate height of label
        padding: 0 0 5px 0;
    }

    > h4 {
        margin: 0;
        @extend %style-label;
        display: flex;
        flex-direction: row;
        align-items: center;

        > label {
            flex-grow: 1; // fix safari newline glitch
            min-width: 0;
            align-self: flex-start;
        }

        > .right {
            margin-left: auto;
            flex-shrink: 0;
            align-self: flex-end;
            height: 24px;

            display: flex;
            flex-direction: row;
            align-items: center;
            gap: 7px;
        }
    }

    > h4 + div {
        > * {
            margin-top: 6px;
        }

        > *:first-child {
            margin-top: 4px;

            &.st-list {
                margin-top: 2px; // list
            }
        }

        &.without-title {
            > *:first-child {
                margin-top: 0;
            }
        }
    }

    .error-box-parent {
        padding: 5px 0;
    }

    // The padding of the previous error already separates them. A wrapper can put an element around each error.
    > div:last-child > * + .error-box-parent,
    > div:last-child > * + * > .error-box-parent {
        padding-top: 0;
    }
}
</style>
