<template>
    <button type="button" class="st-tool-button" :disabled="disabled" @click="emit('click', $event)">
        <STIcon :name="icon" size="small" />
        <span class="st-tool-button-label">{{ label }}</span>
    </button>
</template>

<script setup lang="ts">
import STIcon from '../typography/STIcon.vue';

defineProps<{
    /** One word, truncates when it does not fit. Explain more in a tooltip. */
    label: string;
    icon: string;
    disabled?: boolean;
}>();

const emit = defineEmits<{
    click: [event: MouseEvent];
}>();
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.st-tool-button {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    box-sizing: border-box;
    min-width: 62px;
    padding: 6px;
    border-radius: 7px;
    color: $color-dark;
    font-size: 11px;
    font-weight: $font-weight-medium;
    line-height: 16px;
    cursor: pointer;
    touch-action: manipulation;
    user-select: none;
    -webkit-tap-highlight-color: rgba(0, 0, 0, 0);

    &:not(:disabled) {
        @media (hover: hover) {
            &:hover {
                background: $color-background-shade;
            }
        }

        &:active {
            background: $color-background-shade-darker;
        }
    }

    &:disabled {
        opacity: 0.4;
        cursor: default;
    }

    &:focus-visible {
        @include focus-outline;
        outline-offset: -2px;
    }
}

.st-tool-button-label {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
</style>
