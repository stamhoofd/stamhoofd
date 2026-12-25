<template>
    <div
        class="st-toast"
        :data-variant="variant"
        :data-selectable="selectable ? '' : undefined"
        :role="variant === 'error' ? 'alert' : 'status'"
        @click="emit('click', $event)"
    >
        <div
            v-if="percentage !== null"
            class="st-toast-progress"
            :class="{ complete: percentage >= 100 }"
            :style="{ width: percentage + '%' }"
            role="progressbar"
            aria-valuemin="0"
            aria-valuemax="100"
            :aria-valuenow="Math.round(percentage)"
            :aria-labelledby="labelId"
        />
        <STSpinner v-if="loading" class="st-toast-spinner" />
        <STIcon v-else-if="icon" class="st-toast-icon" :name="icon" :variant="variant" />
        <div class="st-toast-content">
            <div :id="labelId" class="st-toast-label">
                {{ label }}
            </div>
            <div v-if="$slots.actions" class="st-toast-actions">
                <slot name="actions" />
            </div>
        </div>
        <slot name="right" />
        <span v-if="closeLabel" class="st-toast-close">
            <STButton variant="icon" icon="close" size="small" :label="closeLabel" @click.stop="emit('close')" />
        </span>
    </div>
</template>

<script setup lang="ts">
import { computed, useId } from 'vue';
import STButton from '../actions/STButton.vue';
import STIcon from '../typography/STIcon.vue';
import STSpinner from './STSpinner.vue';

const props = defineProps<{
    /** Translated message. */
    label: string;
    /**
     * Meaning of the message: colors the toast and its icon. Omit for a neutral message. Screen readers interrupt
     * for an `error` (`role="alert"`) and read the other toasts when they are done speaking (`role="status"`).
     */
    variant?: 'success' | 'error' | 'warning';
    /** Decorative icon name from the Stamhoofd icon set, shown before the message. */
    icon?: string;
    /** Shows a spinner instead of the icon, for work that is still going on. */
    loading?: boolean;
    /** How far the work is, from 0 to 1, as a line along the top that fades out at 1. */
    progress?: number;
    /** The whole toast runs its action: it lights up on hover. The action itself stays a button in `actions`, for the keyboard. */
    selectable?: boolean;
    /** Accessible name of a close button that only shows on keyboard focus. Without it there is no close button. */
    closeLabel?: string;
}>();

defineSlots<{
    /** An `STButton` with `variant="text"` below the message. */
    actions?: () => unknown;
    /** An `STIcon` after the message, such as an arrow when a click on the toast opens something. */
    right?: () => unknown;
}>();

const emit = defineEmits<{
    /** A click anywhere on the toast, also on a button in `actions` that does not stop it. A toast closes on click. */
    click: [event: MouseEvent];
    /** The close button was used. */
    close: [];
}>();

const labelId = useId();

const percentage = computed(() => props.progress === undefined ? null : Math.min(Math.max(props.progress, 0), 1) * 100);
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;
@use '@stamhoofd/scss/base/text-styles';

.st-toast {
    @include colored-surface;

    position: relative;
    display: flex;
    flex-direction: row;
    align-items: center;
    justify-content: flex-start;
    box-sizing: border-box;
    width: 450px;
    max-width: 100%;
    padding: 15px;
    overflow: hidden;
    border-radius: $border-radius-modals;
    background: $color-primary-background;
    color: $color-primary;
    font-size: 16px;
    font-weight: $font-weight-semibold;
    line-height: 1.4;
    cursor: pointer;
    pointer-events: all;
    touch-action: manipulation;
    user-select: none;
    @extend %style-input-shadow;

    @media (max-width: 700px) {
        font-size: 14px;
    }

    @media (max-width: 550px) {
        width: 100%;
        padding: 15px 10px;
    }

    &[data-variant='success'] {
        background-color: $color-success-background;
        color: $color-success-dark;
    }

    &[data-variant='error'] {
        background-color: $color-error-background;
        color: $color-error-dark;
    }

    &[data-variant='warning'] {
        background-color: $color-warning-background;
        color: $color-warning-dark;
    }

    &[data-selectable]:not([data-variant]) {
        @media (hover: hover) {
            &:hover {
                background: $color-primary-light;
            }
        }
    }
}

.st-toast-progress {
    position: absolute;
    top: 0;
    left: 0;
    width: 0;
    height: 2px;
    border-top-right-radius: 1px;
    border-bottom-right-radius: 1px;
    background: currentColor;
    opacity: 1;
    pointer-events: none;
    transition: width 0.3s, opacity 0.3s;

    &.complete {
        opacity: 0;
        transition: width 0.3s, opacity 0.2s 0.3s;
    }

    @media (prefers-reduced-motion: reduce) {
        transition: none;
    }
}

// The progress line has the color of the status, not the darker color of the toast
.st-toast {
    > .st-toast-progress { color: $color-primary; }
    &[data-variant='success'] > .st-toast-progress { color: $color-success; }
    &[data-variant='error'] > .st-toast-progress { color: $color-error; }
    &[data-variant='warning'] > .st-toast-progress { color: $color-warning; }
}

.st-toast-icon {
    margin-right: 15px;
    margin-left: 5px;

    @media (max-width: 700px) {
        margin-right: 10px;
        margin-left: 0;
    }
}

.st-toast-spinner {
    flex-shrink: 0;
    margin-right: 17px;
}

.st-toast-content {
    min-width: 0;
    color: $color-dark;
    overflow-wrap: break-word;
}

.st-toast-actions {
    display: flex;
    flex-wrap: wrap;
    column-gap: 15px;
    margin-top: 5px;
}

// Only for the keyboard: a toast closes on click, so the button would repeat that for the mouse and touch
.st-toast-close {
    position: absolute;
    top: 8px;
    right: 8px;
    display: flex;
    border-radius: 50%;
    background: inherit;

    &:not(:focus-within) {
        clip-path: inset(50%);
    }
}
</style>
