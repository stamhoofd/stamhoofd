<template>
    <STInputBox v-slot="{ id }" :title="title" error-fields="*" :error-box="errorBox">
        <STColorInput :id="id" v-model="colorRaw" :placeholder="placeholder" :autocomplete="autocomplete" @change="validate(false, false)" />
    </STInputBox>
</template>

<script lang="ts" setup>
import { SimpleError } from '@stamhoofd/common-errors';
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
    autocomplete?: string;
}>(), {
    title: '',
    validator: null,
    disallowed: () => [],
    required: true,
    placeholder: '',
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
    useValidation(props.validator, () => validate(true, false));
}

function validate(final = true, silent = false) {
    colorRaw.value = colorRaw.value.trim().toUpperCase();

    if (!props.required && colorRaw.value.length === 0) {
        if (!silent) {
            errorBox.value = null;
        }

        if (model.value !== null) {
            model.value = null;
        }
        return true;
    }

    if (colorRaw.value.length === 6 && !colorRaw.value.startsWith('#')) {
        colorRaw.value = '#' + colorRaw.value;
    }

    const regex = /^#[0-9A-F]{6}$/;

    if (!regex.test(colorRaw.value)) {
        if (!silent) {
            errorBox.value = new ErrorBox(new SimpleError({
                code: 'invalid_field',
                message: $t('%yr'),
                field: 'color',
            }));
        }
        if (model.value !== null) {
            model.value = null;
        }
        return false;
    }

    if (props.disallowed.includes(colorRaw.value)) {
        if (!silent) {
            errorBox.value = new ErrorBox(new SimpleError({
                code: 'invalid_field',
                message: $t('%ys'),
                field: 'color',
            }));
        }

        if (model.value !== null) {
            model.value = null;
        }

        return false;
    }

    if (colorRaw.value !== model.value) {
        model.value = colorRaw.value;
    }
    if (!silent) {
        errorBox.value = null;
    }
    return true;
}
</script>
