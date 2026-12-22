<template>
    <STListItem class="st-radio-list-item" :disabled="disabled" :pressed="pressed" @pointerdown="onPointerdown" @click="onClick">
        <template #left>
            <STRadio :id="inputId" ref="radio" v-model="model" :value="value" :name="name" :disabled="disabled" :pressed="pressed" />
        </template>

        <label :for="inputId" class="text">
            <span class="style-title-list">{{ title }}</span>
            <STSecondaryText v-if="description" :label="description" />
        </label>

        <template v-if="$slots.right" #right>
            <slot name="right" />
        </template>

        <template v-if="(selected && $slots.default) || $slots.footer" #footer>
            <div v-if="selected && $slots.default" class="selected-content">
                <slot />
            </div>
            <div v-if="$slots.footer" class="footer-content">
                <slot name="footer" />
            </div>
        </template>
    </STListItem>
</template>

<script setup lang="ts" generic="T">
import { computed, useId, useTemplateRef } from 'vue';
import { usePressed } from '../hooks/usePressed.ts';
import STListItem from '../layout/STListItem.vue';
import STSecondaryText from '../typography/STSecondaryText.vue';
import STRadio from './STRadio.vue';

/** The selected value of the question. */
const model = defineModel<T>();

const props = withDefaults(defineProps<{
    /** The value the model gets when this row is selected. */
    value: T;
    /** Already translated. */
    title: string;
    /** Short explanation below the title. Line breaks are preserved. */
    description?: string;
    /** The rows of one question share a name: Tab then stops once at the question and the arrow keys move the selection. */
    name?: string;
    /** Fades the row and blocks the radio. Also disable the controls you put in the slots. */
    disabled?: boolean;
}>(), {
    description: undefined,
    name: undefined,
    disabled: false,
});

defineSlots<{
    /** Only shown while the row is selected, below the text over the full width of the row. */
    default?(): any;
    /** Always shown, also while another row is selected, below the default slot. */
    footer?(): any;
    /** Next to the text, like the right slot of STListItem. */
    right?(): any;
}>();

const inputId = useId();
// Typed by hand: inferring it from the template is circular, because the template depends on `selected`
const radio = useTemplateRef<{ isSelected: boolean; select(): void }>('radio');

// STRadio compares the value with the model like a native radio, so ask it instead of comparing here
const selected = computed(() => radio.value?.isSelected ?? false);

/** Controls keep their own clicks: the radio and its text select without help, the ones in the slots do something else. */
const controls = 'a, button, input, select, textarea, label, [role="button"], [contenteditable]';

function isRadioOrText(control: Element) {
    const input = control instanceof HTMLLabelElement ? control.control : control;
    return input?.id === inputId;
}

/** The control of this row that was clicked or pressed, if any. A row inside a link or label is not one. */
function findControl(event: Event) {
    const control = (event.target as Element).closest(controls);
    return control && (event.currentTarget as Element).contains(control) ? control : null;
}

// The whole row shows as pressed and selects, except on the controls in the slots
const { pressed, onPointerdown } = usePressed((event) => {
    const control = findControl(event);
    return !props.disabled && (!control || isRadioOrText(control));
});

function onClick(event: MouseEvent) {
    if (props.disabled || event.defaultPrevented || findControl(event)) {
        return;
    }
    radio.value?.select();
}
</script>

<style lang="scss" scoped>
.st-radio-list-item {
    cursor: pointer;

    .text {
        display: flex;
        flex-direction: column;
        // Like a title followed by a description in an STListItem
        gap: 3px;
        cursor: pointer;
    }

    &.disabled {
        cursor: default;

        .text {
            cursor: default;
        }
    }

    .selected-content,
    .footer-content {
        cursor: auto;
    }

    .selected-content + .footer-content {
        margin-top: 15px;
    }
}
</style>
