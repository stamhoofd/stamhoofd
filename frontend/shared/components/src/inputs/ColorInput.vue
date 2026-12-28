<template>
    <STInputBox v-slot="{ id, describedBy }" :title="title" error-fields="*" :error-box="errorBox">
        <STColorInput :id="id" v-model="colorRaw" :placeholder="placeholder" :placeholder-color="placeholderColor" :optional="!required" :autocomplete="autocomplete" :invalid="!!errorBox" :described-by="describedBy" @change="validate" />
    </STInputBox>
</template>

<script lang="ts" setup>
import { SimpleError } from '@stamhoofd/common-errors';
import { parseHexColor } from '@stamhoofd/ui/inputs/hexColor.ts';
import STColorInput from '@stamhoofd/ui/inputs/STColorInput.vue';
import { ref, watch } from 'vue';

import { ErrorBox } from '../errors/ErrorBox';
import { useValidation } from '../errors/useValidation';
import type { Validator } from '../errors/Validator';
import STInputBox from './STInputBox.vue';

const model = defineModel<string | null>({ default: null });

const props = withDefaults(defineProps<{
    title?: string;
    validator?: Validator | null;
    disallowed?: string[];
    required?: boolean;
    placeholder?: string;
    /** Hex color that applies while the field is empty. Shows in the button. */
    placeholderColor?: string | null;
    autocomplete?: string;
}>(), {
    title: '',
    validator: null,
    disallowed: () => [],
    required: true,
    placeholder: '',
    placeholderColor: null,
    autocomplete: 'color',
});

const colorRaw = ref(model.value ?? '');
const errorBox = ref<ErrorBox | null>(null);

watch(model, (val) => {
    if (val === null) {
        return;
    }
    colorRaw.value = val;
});

if (props.validator) {
    useValidation(props.validator, validate);
}

function fail(message: string) {
    errorBox.value = new ErrorBox(new SimpleError({
        code: 'invalid_field',
        message,
        field: 'color',
    }));
    model.value = null;
    return false;
}

function validate() {
    colorRaw.value = colorRaw.value.trim().toUpperCase();

    if (!props.required && colorRaw.value.length === 0) {
        errorBox.value = null;
        model.value = null;
        return true;
    }

    const color = parseHexColor(colorRaw.value)?.toUpperCase();
    if (!color) {
        return fail($t('%yr'));
    }
    colorRaw.value = color;

    if (props.disallowed.includes(color)) {
        return fail($t('%ys'));
    }

    errorBox.value = null;
    model.value = color;
    return true;
}
</script>
