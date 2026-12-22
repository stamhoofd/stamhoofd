<template>
    <STInputBox :title="title" error-fields="time" :error-box="errors.errorBox">
        <!-- Stop propagation: Android opens the time picker as the default action of the click, which parents often prevent -->
        <input v-model="timeRaw" class="input" :class="{ error: errors.errorBox !== null }" type="time" :placeholder="placeholder" :autocomplete="autocomplete" :disabled="disabled" @change="validate" @click.stop>
    </STInputBox>
</template>

<script lang="ts" setup generic="T extends number | null">
import { SimpleError } from '@stamhoofd/common-errors';
import { Formatter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, ref, watch } from 'vue';
import { ErrorBox } from '../errors/ErrorBox';
import { useErrors } from '../errors/useErrors';
import { useValidation } from '../errors/useValidation';
import type { Validator } from '../errors/Validator';
import STInputBox from './STInputBox.vue';
import { parseTimeMinutes } from './parseTimeMinutes';

const props = withDefaults(defineProps<{
    title?: string;
    validator?: Validator | null;
    required?: boolean;
    disabled?: boolean;
    placeholder?: string;
    autocomplete?: string;
}>(), {
    title: '',
    validator: null,
    required: true,
    disabled: false,
    placeholder: '',
    autocomplete: '',
});

// Generic: only becomes null when the field is not required
const model: Ref<number | null> = defineModel<T>({ default: null as any, set: (value: any) => {
    // prevent emitting null if required
    if (props.required && value === null) {
        return model.value;
    }

    return value;
} });

const timeRawCache = ref(formatMinutes(model.value));

watch(model, (value) => {
    if (value === null) {
        return;
    }

    timeRawCache.value = formatMinutes(value);
});

const timeRaw = computed({
    get: () => timeRawCache.value,
    set: (value: string) => {
        timeRawCache.value = value?.trim().toLowerCase() ?? '';
    },
});

const errors = useErrors({ validator: props.validator });

useValidation(errors.validator, validate);

function formatMinutes(minutes: number | null): string {
    if (minutes === null) {
        return '';
    }

    return Formatter.minutesPadded(minutes);
}

function validate(): boolean {
    const timeValue = timeRawCache.value;

    if (!props.required && timeValue.length === 0) {
        errors.errorBox = null;

        if (model.value !== null) {
            model.value = null;
        }
        return true;
    }

    const time = parseTimeMinutes(timeValue);

    if (time === null) {
        errors.errorBox = new ErrorBox(new SimpleError({
            code: 'invalid_field',
            message: $t('%zF'),
            field: 'time',
        }));
        if (model.value !== null) {
            model.value = null;
        }
        return false;
    } else {
        if (time !== model.value) {
            model.value = time;
        }
        errors.errorBox = null;
        return true;
    }
}
</script>
