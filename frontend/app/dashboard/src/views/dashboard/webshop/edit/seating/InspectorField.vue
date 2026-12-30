<template>
    <div class="inspector-field" :class="{ 'mark-left': markLeft, disabled }" @focusin="editing = true" @focusout="save" @keydown.enter.prevent="blur" @keydown.esc.stop.prevent="cancel" @keydown.up="saveStep" @keydown.down="saveStep">
        <span v-tooltip="label" class="mark" aria-hidden="true">
            <STIcon v-if="icon" :name="icon" size="small" />
            <template v-else>{{ prefix }}</template>
        </span>
        <STNumberInput v-model="value" size="small" :label="label" :min="min" :max="max" :fraction-digits="fractionDigits" :suffix="suffix" :disabled="disabled" />
    </div>
</template>

<script lang="ts" setup>
import STNumberInput from '@stamhoofd/ui/inputs/STNumberInput.vue';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import { nextTick, ref, watch } from 'vue';

/**
 * Compact number field with a letter or icon after the value, like the ones in the side panel of drawing apps. Only changes the
 * value when you leave the field or press enter: halfway typing 120, a width of 1 would already change the plan.
 */
const props = withDefaults(defineProps<{
    modelValue: number;
    /** Name of the field, for the tooltip and screen readers */
    label: string;
    prefix?: string;
    icon?: string;
    suffix?: string;
    min?: number | null;
    max?: number | null;
    fractionDigits?: number;
    disabled?: boolean;
    /** The letter before the value, such as the letter of a row. */
    markLeft?: boolean;
}>(), { prefix: '', icon: undefined, suffix: '', min: null, max: null, fractionDigits: 0, disabled: false, markLeft: false });

const emit = defineEmits<{ 'update:modelValue': [value: number] }>();
const value = ref<number | null>(props.modelValue);
const editing = ref(false);
let cancelled = false;

watch(() => props.modelValue, (next) => {
    if (!editing.value) {
        value.value = next;
    }
});

function save() {
    editing.value = false;
    if (!cancelled && value.value !== null && value.value !== props.modelValue) {
        emit('update:modelValue', value.value);
    }
    // The plan can choose another value, such as the smallest size in which the seats fit
    nextTick(() => value.value = props.modelValue).catch(console.error);
}

function saveStep() {
    nextTick(() => {
        if (value.value !== null) {
            emit('update:modelValue', value.value);
        }
    }).catch(console.error);
}

/** Without closing the view that the field is in */
function cancel(event: KeyboardEvent) {
    cancelled = true;
    blur(event);
    cancelled = false;
}

function blur(event: KeyboardEvent) {
    (event.target as HTMLElement).blur();
}
</script>

<style lang="scss">
@use '@stamhoofd/scss/base/variables.scss' as *;

.inspector-field {
    --st-number-input-padding: 0 22px 0 8px;
    position: relative;
    min-width: 0;

    &.disabled {
        opacity: 0.5;
    }

    > .mark {
        position: absolute;
        right: 0;
        top: 0;
        z-index: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 26px;
        height: 32px;
        font-size: 12px;
        font-weight: $font-weight-semibold;
        color: $color-gray-text;
    }

    &.mark-left {
        --st-number-input-padding: 0 8px 0 26px;

        > .mark {
            right: auto;
            left: 0;
        }
    }
}
</style>
