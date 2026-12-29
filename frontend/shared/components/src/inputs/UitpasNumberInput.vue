<template>
    <STInputBox
        :title="title"
        :error-fields="errorFields"
        :error-box="errorBoxes"
        :class="props.class"
    >
        <input
            v-model="uitpasNumberRaw"
            v-format-input="DataValidator.getUitpasNumberInputFormatter()"
            :placeholder="placeholder"
            autocomplete="off"
            inputmode="numeric"
            maxlength="16"
            class="input"
            type="text"
            :disabled="disabled"
            v-bind="$attrs"
            data-testid="uitpas-input"
            @change="validate(false)"
            @input="onTyping"
        >
        <template #right>
            <slot name="right" />
        </template>

        <slot />
    </STInputBox>
</template>

<script lang="ts" setup generic="T extends string | null">
import { SimpleError } from '@stamhoofd/common-errors';
import { DataValidator } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, ref, shallowRef, watch } from 'vue';
import { ErrorBox } from '../errors/ErrorBox';
import { useErrors } from '../errors/useErrors';
import { useValidation } from '../errors/useValidation';
import type { Validator } from '../errors/Validator';
import STInputBox from './STInputBox.vue';

const props = withDefaults(
    defineProps<{
        validator?: Validator;
        nullable?: boolean;
        title?: string;
        disabled?: boolean;

        class?: string | null;
        required?: boolean;
        placeholder?: string | null;
        errorFields?: string;
        errorBox?: ErrorBox | null;
    }>(), {
        validator: undefined,
        nullable: false,
        title: undefined,
        disabled: false,
        class: null,
        required: true,
        placeholder: null,
        errorFields: 'uitpasNumber',
        errorBox: null,
    },
);

const errors = useErrors({ validator: props.validator });
// Generic: only becomes null when the field is not required or nullable
const model = defineModel<T>({ required: true }) as Ref<string | null>;
const emits = defineEmits<{ (e: 'update:hasErrors', value: boolean): void }>();

useValidation(errors.validator, validate);

const uitpasNumberRaw = ref(model.value ?? '');
const placeholder = computed(() => {
    if (props.placeholder) return props.placeholder;
    const base = $t('%14o', { example: '4329 032 984 732' });
    if (props.required) return base;
    return $t('%14p') + '. ' + base;
});

watch(model, (value) => {
    uitpasNumberRaw.value = value ? DataValidator.formatUitpasNumber(value) : '';
}, { immediate: true });

/** The error of the view is about the number before it was corrected */
const outdatedErrorBox = shallowRef<ErrorBox | null>(null);

const errorBoxes = computed(() => {
    const arr: ErrorBox[] = [];
    if (props.errorBox && props.errorBox !== outdatedErrorBox.value) {
        arr.push(props.errorBox);
    }
    if (errors.errorBox) {
        arr.push(errors.errorBox);
    }
    return arr.length > 0 ? arr : null;
});

watch(errorBoxes, (value) => {
    emits('update:hasErrors', value !== null);
}, { immediate: true });

function onTyping() {
    outdatedErrorBox.value = props.errorBox;
    errors.errorBox = null;

    // Silently send modelValue to parents, but don't show visible errors yet
    validate(false, true);
}

function validate(final = true, silent = false) {
    uitpasNumberRaw.value = uitpasNumberRaw.value.trim();

    const unformatted = uitpasNumberRaw.value.replace(/\s+/g, '');

    if (!props.required && unformatted.length === 0) {
        if (!silent) {
            errors.errorBox = null;
        }

        if (model.value !== null) {
            model.value = null;
        }
        return true;
    }

    if (props.required && unformatted.length === 0 && !final) {
        if (!silent) {
            errors.errorBox = null;
        }

        model.value = props.nullable ? null : '';
        return false;
    }

    if (!DataValidator.isUitpasNumberValid(unformatted)) {
        if (!silent) {
            errors.errorBox = new ErrorBox(new SimpleError({
                code: 'invalid_field',
                message: unformatted.length === 0
                    ? $t('%1DR')
                    : $t('%1DS'),
                field: props.errorFields,
            }));
        }
        return false;
    } else {
        if (model.value !== unformatted) {
            model.value = unformatted;
        }
        if (!silent) {
            errors.errorBox = null;
        }
        return true;
    }
}
</script>
