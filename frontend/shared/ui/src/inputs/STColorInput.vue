<template>
    <div class="input st-color-input" :class="{ error: invalid, disabled }" :data-typing="focused ? '' : undefined" @input.capture="removeHashFromField" @mousedown.self.prevent="field?.focus()">
        <!-- Not before the placeholder, which can be a text such as “Geen kleur” -->
        <span v-show="text || focused" class="prefix" aria-hidden="true">#</span>
        <input
            :id="id"
            ref="field"
            v-model="text"
            class="text"
            type="text"
            autocapitalize="off"
            :spellcheck="false"
            :autocomplete="autocomplete"
            :placeholder="focused ? undefined : placeholder"
            :aria-label="label"
            :aria-invalid="invalid || undefined"
            :aria-describedby="describedBy"
            :disabled="disabled"
            @focus="onFocus"
            @blur="onBlur"
            @keydown.enter="reportChange"
        >
        <button type="button" class="open" :disabled="disabled" aria-haspopup="dialog" :aria-expanded="open" :aria-label="pickerLabel" @click="show">
            <span class="color" :data-empty="color || inheritedColor ? undefined : ''" :style="{ backgroundColor: color ?? inheritedColor ?? undefined }" />
        </button>
    </div>
</template>

<script setup lang="ts">
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { computed, ref, useTemplateRef } from 'vue';
import { usePositionableSheet } from '../overlays/usePositionableSheet.ts';
import { parseHexColor, removeHashFromField } from './hexColor.ts';
import STColorPickerMenu from './STColorPickerMenu.vue';

const props = withDefaults(defineProps<{
    /** Goes to the text field, so the label of an `STInputBox` names it. */
    id?: string;
    /** Accessible name. Omit when a label already names the field. */
    label?: string;
    placeholder?: string;
    /**
     * Hex color (#rrggbb) that applies while the field is empty, such as the color of the association for a webshop.
     * Only shows in the button, and not in the color picker. Also pass `optional`, so users can go back to it.
     */
    placeholderColor?: string | null;
    /** Adds a button to the hex field of the color picker that clears the color. */
    optional?: boolean;
    autocomplete?: string;
    disabled?: boolean;
    /** Shows the error border. The parent shows the error message. */
    invalid?: boolean;
    /** Id of the element with the error, from the slot of an `STInputBox`. */
    describedBy?: string;
}>(), {
    id: undefined,
    label: undefined,
    placeholder: undefined,
    placeholderColor: null,
    optional: false,
    autocomplete: 'off',
    disabled: false,
    invalid: false,
    describedBy: undefined,
});

/** A hex color, or # with whatever the user typed so far. Empty for an empty field. The color picker sets it to #RRGGBB. */
const model = defineModel<string>({ default: '' });

const emit = defineEmits<{
    /** The user left the field after typing, or chose a color in the color picker: validate the text now. */
    change: [];
}>();

const $t = useTranslate();
const pickerLabel = $t('Kies een kleur');
const field = useTemplateRef('field');
const focused = ref(false);
/** The text in the field, without the # that stands fixed before it. */
const text = computed({
    get: () => model.value.replace(/^#/, ''),
    set: (value) => {
        model.value = value ? '#' + value : '';
    },
});
const color = computed(() => parseHexColor(model.value));
const inheritedColor = computed(() => text.value ? null : parseHexColor(props.placeholderColor ?? ''));
/** What the parent last heard of. */
let reported = model.value;

function onFocus() {
    focused.value = true;
    reported = model.value;
}

function onBlur() {
    focused.value = false;
    reportChange();
}

/** Not the change event of the field: Safari doesn't send it after a paste in which `removeHashFromField` changed the text. */
function reportChange() {
    if (model.value !== reported) {
        reported = model.value;
        emit('change');
    }
}

const { presentPositionableSheet } = usePositionableSheet();
const open = ref(false);

async function show(event: MouseEvent) {
    if (open.value) {
        return;
    }
    // Safari doesn't focus a button when it is clicked. The sheet gives the focus back when it closes.
    (event.currentTarget as HTMLElement).focus();
    // Not loaded asynchronously: the picker is small and opens without waiting
    // eslint-disable-next-line stamhoofd/async-component-with-properties
    const menu = new ComponentWithProperties(STColorPickerMenu, {
        label: pickerLabel,
        optional: props.optional,
        getColor: () => color.value,
        colorHandler: (value: string | null) => {
            model.value = value?.toUpperCase() ?? '';
            emit('change');
        },
        onVnodeBeforeMount: () => {
            open.value = true;
        },
        onVnodeUnmounted: () => {
            open.value = false;
        },
    });
    await presentPositionableSheet(event, { components: [menu] }, { width: 280, padding: 10, align: 'end', minimumHeight: 270 });
}
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.st-color-input {
    display: flex;
    align-items: center;
    gap: 8px;
    padding-right: 5px;

    // An input also looks focused for a button inside it. The button has its own outline, and nobody can type then,
    // such as after the color picker closed.
    &:focus-within:not([data-typing]) {
        outline: none;

        &:not(.error),
        &:not(.error):hover {
            border-color: $color-border-shade;
        }
    }

    > .prefix {
        flex: none;
        // Directly before the text, without the gap of the field
        margin-right: -8px;
        opacity: 0.5;
        pointer-events: none;
        user-select: none;
    }

    > .text {
        flex: 1 1 auto;
        min-width: 0;
        // Only how it looks while typing: changing the text itself would move the cursor
        text-transform: uppercase;

        &::placeholder {
            text-transform: none;
            color: $color-gray-5;
            opacity: 1;
        }
    }

    > .open {
        display: flex;
        flex: none;
        padding: 3px;
        border-radius: 8px;
        cursor: pointer;
        touch-action: manipulation;

        &:disabled {
            cursor: not-allowed;
        }

        &:focus-visible {
            @include focus-outline;
        }

        &:active > .color {
            opacity: 0.6;
        }
    }
}

.color {
    width: 22px;
    height: 22px;
    border-radius: 6px;
    box-shadow: inset 0 0 0 1px $color-shadow;

    // The same gradient as the last circle of STColorSwatches
    &[data-empty] {
        background: conic-gradient(#ff4d4d, #ffb84d, #f5f04d, #4dd964, #4dc8ff, #5a6bff, #d04dff, #ff4da6, #ff4d4d);
    }
}
</style>
