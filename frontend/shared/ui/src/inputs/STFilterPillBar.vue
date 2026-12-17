<template>
    <div class="st-filter-pill-bar" role="group" :aria-label="label">
        <slot />
        <button type="button" class="add-button" :aria-label="addLabel" @click="emit('add', $event)">
            <STIcon name="plus" size="small" />
        </button>
        <button type="button" class="clear-button" @click="emit('clear', $event)">
            {{ clearLabel }}
        </button>
    </div>
</template>

<script setup lang="ts">
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import STIcon from '../typography/STIcon.vue';

const emit = defineEmits<{
    /** The add button was clicked. Open the filter popover below it (`event.currentTarget`). */
    add: [event: MouseEvent];
    /** “Wissen” was clicked: remove every filter. */
    clear: [event: MouseEvent];
}>();

defineSlots<{
    /** One STFilterPill per active filter. */
    default?(): any;
}>();

const $t = useTranslate();
const label = $t('Actieve filters');
const addLabel = $t('Filter toevoegen');
const clearLabel = $t('%fE');
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

// Pills wrap to the next line. The add button follows the last pill, “Wissen” sits at the end of the last line.
.st-filter-pill-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 6px;
    min-width: 0;
}

.add-button,
.clear-button {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    height: 28px;
    margin: 0;
    border: 0;
    border-radius: 6px;
    background: none;
    color: $color-gray-4;
    font: inherit;
    cursor: pointer;
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;

    @media (hover: hover) {
        &:hover {
            background: $color-background-shade;
        }
    }

    &:active {
        background: $color-background-shade-darker;
    }

    &:focus-visible {
        outline: none;
        box-shadow: inset 0 0 0 2px $color-primary;
    }
}

.add-button {
    width: 28px;
    padding: 0;
}

.clear-button {
    margin-left: auto;
    padding: 0 8px;
    font-size: 14px;
    font-weight: 500;
    line-height: 18px;
}
</style>
