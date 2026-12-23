<template>
    <STInputBox :title="title" error-fields="time" :error-box="errors.errorBox">
        <!-- Stop propagation: Android opens the time picker as the default action of the click, which parents often prevent -->
        <input v-model="timeRaw" class="input" type="time" :class="{ error: errors.errorBox !== null }" :placeholder="placeholder" :autocomplete="autocomplete" :disabled="disabled" @change="validate" @click.stop>
    </STInputBox>
</template>

<script lang="ts" setup generic="T extends Date | null">
import { SimpleError } from '@stamhoofd/common-errors';
import { Formatter } from '@stamhoofd/utility';
import { DateTime } from 'luxon';
import type { Ref } from 'vue';
import { computed, ref, watch } from 'vue';
import { ErrorBox } from '../errors/ErrorBox';
import { useErrors } from '../errors/useErrors';
import { useValidation } from '../errors/useValidation';
import type { Validator } from '../errors/Validator';
import STInputBox from './STInputBox.vue';

const props = withDefaults(defineProps<{
    title?: string;
    validator?: Validator | null;
    disabled?: boolean;
    placeholder?: string;
    autocomplete?: string;
}>(), {
    title: '',
    validator: null,
    disabled: false,
    placeholder: '',
    autocomplete: '',
});

// Generic: never becomes null
const model = defineModel<T>({ required: true }) as Ref<Date | null>;

const timeRawCache = ref(formatDate(model.value));

watch(model, (value) => {
    timeRawCache.value = formatDate(value);
});

const timeRaw = computed({
    get: () => timeRawCache.value,
    set: (value: string) => {
        timeRawCache.value = value?.trim().toLowerCase() ?? '';
    },
});

const errors = useErrors({ validator: props.validator });

useValidation(errors.validator, validate);

function formatDate(date: Date | null): string {
    if (date === null) {
        return '';
    }

    return Formatter.timeIso(date);
}

function validate() {
    const timeValue = timeRawCache.value;

    // Without a date there is nothing to set a time on: the date field next to this input owns the value
    if (model.value === null) {
        errors.errorBox = null;
        return true;
    }

    const regex = /^(?:\d{1,2}:)?\d{1,2}$/;

    if (!regex.test(timeValue)) {
        errors.errorBox = new ErrorBox(new SimpleError({
            code: 'invalid_field',
            message: "Ongeldig tijdstip. Voer in zoals bv. '12:30'",
            field: 'time',
        }));
        return false;
    } else {
        const split = timeValue.split(':');
        let hour = parseInt(split[0]);
        let minute = parseInt(split[1] ?? '0');

        if (isNaN(hour)) {
            hour = 0;
        }

        if (isNaN(minute)) {
            minute = 0;
        }

        if (hour > 23 || minute > 59) {
            errors.errorBox = new ErrorBox(new SimpleError({
                code: 'invalid_field',
                message: $t('%zF'),
                field: 'time',
            }));
            return false;
        }

        const time = (hour + '').padStart(2, '0') + ':' + (minute + '').padStart(2, '0');

        // Validation also runs when the parent saves: an untouched time should not change the date
        if (time !== formatDate(model.value)) {
            const luxonModelValue = DateTime.fromJSDate(model.value).setZone(Formatter.timezone);
            model.value = DateTime.fromObject({
                year: luxonModelValue.year,
                month: luxonModelValue.month,
                day: luxonModelValue.day,
                hour,
                minute,
                second: (minute === 59) ? 59 : 0, // If it's 23:59, we set seconds to 59 to avoid issues with the next day
                millisecond: (minute === 59) ? 999 : 0, // If it's 23:59, we set milliseconds to 999 to avoid issues with the next day
            },
            { zone: Formatter.timezone })
                .toJSDate();
        }

        errors.errorBox = null;
        return true;
    }
}
</script>
