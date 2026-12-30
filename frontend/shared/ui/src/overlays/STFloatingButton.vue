<template>
    <button type="button" class="st-floating-button" :aria-label="label" :disabled="disabled" @click="emit('click', $event)">
        <STIcon :name="icon" />
    </button>
</template>

<script setup lang="ts">
import STIcon from '../typography/STIcon.vue';

defineProps<{
    icon: string;
    /** Accessible name. */
    label: string;
    disabled?: boolean;
}>();

const emit = defineEmits<{
    click: [event: MouseEvent];
}>();
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.st-floating-button {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    width: 40px;
    height: 40px;
    // Fits in the border of STFloatingButtons
    border-radius: 9px;
    color: $color-dark;
    cursor: pointer;
    touch-action: manipulation;
    user-select: none;
    transition: background-color 0.2s;
    -webkit-tap-highlight-color: rgba(0, 0, 0, 0);

    @media (pointer: coarse) {
        width: 44px;
        height: 44px;
    }

    // A short line between two buttons, like in an STStepperInput
    & + &::before {
        content: '';
        position: absolute;
        top: calc($border-width / -2);
        left: 50%;
        width: 19px;
        height: $border-width;
        border-radius: calc($border-width / 2);
        background: $color-gray-2;
        opacity: var(--st-floating-button-line-opacity, 1);
        transform: translateX(-50%);
        transition: opacity var(--st-floating-button-line-duration, 0.2s);
        pointer-events: none;
    }

    &:not(:disabled) {
        @media (hover: hover) {
            &:hover {
                background: $color-background-shade;
            }
        }

        &:active {
            background: $color-background-shade-darker;
            transition: none;
        }
    }

    &:disabled {
        color: $color-gray-2;
        cursor: default;
    }

    &:focus-visible {
        @include focus-outline;
        outline-offset: -2px;
    }
}
</style>
