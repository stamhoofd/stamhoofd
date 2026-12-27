<template>
    <div class="input st-color-input" :class="{ error: invalid, disabled }">
        <input
            :id="id"
            v-model="model"
            class="text"
            type="text"
            autocapitalize="off"
            :spellcheck="false"
            :autocomplete="autocomplete"
            :placeholder="placeholder"
            :aria-label="label"
            :aria-invalid="invalid || undefined"
            :aria-describedby="describedBy"
            :disabled="disabled"
            @change="emit('change')"
        >
        <button type="button" class="open" :disabled="disabled" aria-haspopup="dialog" :aria-expanded="open" :aria-label="pickerLabel" @click="show">
            <span class="color" :data-empty="color ? undefined : ''" :style="{ backgroundColor: color ?? undefined }" />
        </button>
    </div>
</template>

<script setup lang="ts">
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { computed, ref } from 'vue';
import { usePositionableSheet } from '../overlays/usePositionableSheet.ts';
import { parseHexColor } from './hexColor.ts';
import STColorPickerMenu from './STColorPickerMenu.vue';

withDefaults(defineProps<{
    /** Goes to the text field, so the label of an `STInputBox` names it. */
    id?: string;
    /** Accessible name. Omit when a label already names the field. */
    label?: string;
    placeholder?: string;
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
    autocomplete: 'off',
    disabled: false,
    invalid: false,
    describedBy: undefined,
});

/** The text in the field: a hex color, or whatever the user typed so far. The color picker sets it to #RRGGBB. */
const model = defineModel<string>({ default: '' });

const emit = defineEmits<{
    /** The user left the field after typing, or chose a color in the color picker: validate the text now. */
    change: [];
}>();

const $t = useTranslate();
const pickerLabel = $t('Kies een kleur');
const color = computed(() => parseHexColor(model.value));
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

    > .text {
        flex: 1 1 auto;
        min-width: 0;

        &::placeholder {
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
