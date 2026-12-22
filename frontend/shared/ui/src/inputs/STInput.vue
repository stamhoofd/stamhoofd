<template>
    <div
        v-if="prefix || suffix"
        class="input st-input affixed"
        :class="{ borderless: variant === 'borderless', error: invalid, disabled, ios: isIOS }"
        @mousedown.self.prevent="focus()"
    >
        <span v-if="prefix" :id="prefixId" class="affix">{{ prefix }}</span>
        <input
            ref="input"
            v-model="model"
            :type="type"
            :inputmode="inputmode"
            :placeholder="placeholder"
            :aria-label="label"
            :aria-invalid="invalid || undefined"
            :disabled="disabled"
            v-bind="$attrs"
            :aria-describedby="describedBy"
        >
        <span v-if="suffix" :id="suffixId" class="affix suffix">{{ suffix }}</span>
    </div>
    <input
        v-else
        ref="input"
        v-model="model"
        class="input st-input"
        :class="{ borderless: variant === 'borderless', error: invalid }"
        :type="type"
        :inputmode="inputmode"
        :placeholder="placeholder"
        :aria-label="label"
        :aria-invalid="invalid || undefined"
        :disabled="disabled"
        v-bind="$attrs"
    >
</template>

<script setup lang="ts">
import { useIsIOS } from '@stamhoofd/web-environment/WebEnvironment';
import { computed, useAttrs, useId, useTemplateRef } from 'vue';

// With a prefix or suffix, an element wraps the input. The attributes, listeners and a class still go to the input.
defineOptions({ inheritAttrs: false });

const props = withDefaults(defineProps<{
    /** Accessible name. Omit when a surrounding label element already names the field. */
    label?: string;
    placeholder?: string;
    /** Numbers use type text with inputmode numeric or decimal, like the existing number inputs. */
    type?: 'text' | 'search' | 'email' | 'tel' | 'url';
    /** Keyboard on touch devices. */
    inputmode?: 'text' | 'search' | 'email' | 'tel' | 'url' | 'numeric' | 'decimal';
    /** `borderless` for a field inside a surface that already draws the border, such as a menu. */
    variant?: 'default' | 'borderless';
    disabled?: boolean;
    /** Shows the error border. The parent shows the error message. A borderless field has no border to color, so the surface around it shows the error. */
    invalid?: boolean;
    /**
     * Fixed text before the value that is not part of it, e.g. `stamhoofd.shop/`. Directly followed by the value: end it with a space to separate them.
     * Adding or removing all fixed text replaces the input element, which loses the focus.
     */
    prefix?: string;
    /** Fixed text at the end of the field that is not part of the value, e.g. a unit or a language. */
    suffix?: string;
}>(), {
    label: undefined,
    placeholder: undefined,
    type: 'text',
    inputmode: undefined,
    variant: 'default',
    disabled: false,
    invalid: false,
    prefix: undefined,
    suffix: undefined,
});

const model = defineModel<string>({ default: '' });
const input = useTemplateRef<HTMLInputElement>('input');
const attrs = useAttrs();
const isIOS = useIsIOS();
const id = useId();
const prefixId = `${id}-prefix`;
const suffixId = `${id}-suffix`;

// Screen readers read the fixed text after the name of the field, and after a description of the parent
const describedBy = computed(() => [attrs['aria-describedby'], props.prefix ? prefixId : null, props.suffix ? suffixId : null].filter(part => !!part).join(' '));

function focus(options?: FocusOptions) {
    input.value?.focus(options);
}

defineExpose({ focus });
</script>

<style lang="scss" scoped>
@use "@stamhoofd/scss/base/variables.scss" as *;

.st-input.borderless {
    padding-left: 0;
    padding-right: 0;
    border-color: transparent;
    background: transparent;
    box-shadow: none;

    &:hover,
    &:active,
    &:focus,
    &:focus-within {
        border-color: transparent;
        outline: none;
        box-shadow: none;
    }
}

.st-input.affixed {
    display: flex;
    align-items: flex-start;
    cursor: text;
    // Not hidden: focus would scroll the field to the part of the input that sticks out
    overflow: clip;

    &.disabled {
        cursor: not-allowed;
    }

    // Same as .input:focus on iOS, which does not reach the input inside the field: without it, iOS scrolls the body
    // to a focused input when that is not allowed
    &.ios > input:focus {
        animation: st-input-focus-without-scroll 0.01s;
    }

    > .affix {
        // Only the fixed text shrinks when the field is too narrow, so there is always room to type
        flex: 0 1 auto;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: pre;
        opacity: 0.5;
        pointer-events: none;
        user-select: none;

        &.suffix {
            padding-left: 8px;
        }
    }

    > input {
        flex: 1 0 80px;
        // Without this, the default width of an input is its minimum
        min-width: 0;
        box-sizing: content-box;
        text-overflow: ellipsis;

        // The input continues below the fixed text and the padding of the field, so a click there places the cursor
        // and a drag selects text. The field clips what sticks out.
        padding: 6px 200px;
        margin: -6px -200px;

        &::placeholder {
            color: $color-gray-5;
            opacity: 1;
        }

        &:disabled {
            cursor: not-allowed;

            // Safari fix color opacity
            -webkit-text-fill-color: $color-gray-1;
            opacity: 1; /* required on iOS */
        }
    }
}

@keyframes st-input-focus-without-scroll {
    0% {
        opacity: 0;
    }

    100% {
        opacity: 1;
    }
}
</style>
