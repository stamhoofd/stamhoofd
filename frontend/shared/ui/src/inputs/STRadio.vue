<template>
    <div>
        <label
            class="radio"
            :class="{ 'with-text': !!$slots.default }"
            :data-pressed="pressed || ownPressed ? '' : undefined"
            @pointerdown="onPointerdown"
        >
            <input
                :id="id"
                ref="input"
                :key="renderKey"
                v-model="selected"
                type="radio"
                :name="name || group?.name"
                :value="value"
                :autocomplete="autocomplete || undefined"
                :disabled="disabled"
                :aria-label="ariaLabel"
                @st-radio-refused="renderKey++"
            >
            <div>
                <div />
                <div><slot /></div>
            </div>
        </label>
    </div>
</template>

<script lang="ts" setup generic="T">
import { computed, nextTick, onMounted, onUpdated, ref, useTemplateRef } from 'vue';
import { usePressed } from '../hooks/usePressed.ts';
import { useRadioGroup } from './useRadioGroup.ts';

/** The selected value of the question. This radio is on while it equals `value`, compared like a native radio with `v-model`. */
const model = defineModel<T>();

const props = defineProps<{
    /** The value the model gets when this radio is selected. */
    value: T;
    /**
     * Radios of one question share a name: Tab then stops once at the question and the arrow keys move the selection.
     * Defaults to the name of the surrounding STRadioGroup.
     */
    name?: string;
    /** Set on the input, so a `<label for>` elsewhere can select it. */
    id?: string;
    /** Accessible name for a radio without visible text that is not inside a label. */
    ariaLabel?: string;
    autocomplete?: string;
    disabled?: boolean;
    /** Shows the circle pressed, e.g. while a finger is on the row around it. */
    pressed?: boolean;
}>();

defineSlots<{
    /** Visible label next to the circle. */
    default?(): unknown;
}>();

const group = useRadioGroup();
const input = useTemplateRef<HTMLInputElement>('input');

// Also without the touch listener of an app, which iOS Safari needs to apply .radio:active
const { pressed: ownPressed, onPointerdown } = usePressed(() => !props.disabled);

// Renders the input again, which shows the model again
const renderKey = ref(0);

const selected = computed({
    get: () => model.value,
    set: (value) => {
        const before = model.value;
        model.value = value;

        // A parent can refuse the change, but the browser has selected this radio already
        void nextTick(() => {
            const refused = input.value;
            if (!refused || model.value !== before || before === value) {
                return;
            }
            refused.checked = false;
            updateSelected();

            // The browser also unselected the other radios with this name, which did not change for Vue
            if (refused.name) {
                const group = (refused.form ?? refused.getRootNode()) as ParentNode;
                for (const radio of group.querySelectorAll(`input[type="radio"][name="${CSS.escape(refused.name)}"]`)) {
                    if (radio !== refused) {
                        radio.dispatchEvent(new Event('st-radio-refused'));
                    }
                }
            }
        });
    },
});

// Vue compares the value with the model on the input (v-model), so read the result there after every render
const isSelected = ref(false);
function updateSelected() {
    isSelected.value = input.value?.checked ?? false;
}
onMounted(updateSelected);
onUpdated(updateSelected);

defineExpose({
    /** Whether the radio shows as selected. */
    isSelected,
    /** Selects and focuses the radio, like a click on it. */
    select: () => {
        input.value?.focus();
        input.value?.click();
    },
});
</script>

<style scoped lang="scss">
    @use '@stamhoofd/scss/base/variables' as *;

    // The look comes from .radio in @stamhoofd/scss/components/checkbox.scss, which hides the input
    .radio {
        position: relative;

        > input {
            display: block;
            position: absolute;
            top: 0;
            left: 0;
            z-index: 1;
            margin: 0;
            width: var(--st-radio-size, 18px);
            height: var(--st-radio-size, 18px);
            opacity: 0;
            cursor: inherit;

            &:disabled {
                pointer-events: none;
            }

            // Primary focus ring, like STCheckbox
            &:focus-visible + div > div:first-child {
                outline: 2px solid $color-primary;
                outline-offset: 2px;
            }
        }

        &.with-text > input {
            top: 10px;
        }

        // Like .radio:active in checkbox.scss: only shrinks while not selected yet
        &[data-pressed] > input:not(:disabled):not(:checked) + div > div:first-child {
            transform: scale(0.8, 0.8);
        }

        > input[type='radio'] + div > div:first-child {
            width: var(--st-radio-size, 18px);
            height: var(--st-radio-size, 18px);
            flex-basis: var(--st-radio-size, 18px);

            // The dot, which checkbox.scss scales down when selected
            &::after {
                width: calc(var(--st-radio-size, 18px) - 2px);
                height: calc(var(--st-radio-size, 18px) - 2px);
                border-radius: 50%;
            }
        }

        // Larger on touch screens, like STCheckbox
        @media (pointer: coarse) {
            --st-radio-size: 22px;

            // The circle is taller than a line of text now: keeps the first line in the middle of it
            &.with-text > input + div > div:last-child {
                padding-top: calc((var(--st-radio-size) - 1.3em) / 2);

                @supports (height: 1lh) {
                    padding-top: calc((var(--st-radio-size) - 1lh) / 2);
                }
            }
        }
    }
</style>
