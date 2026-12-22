<template>
    <STInputBox :title="title" error-fields="birthDay" :error-box="errors.errorBox">
        <div class="input birth-day-selection">
            <div class="input-icon-container right icon arrow-down-small gray">
                <select v-model="day" autocomplete="bday-day" name="bday-day" data-testid="day-select" @change="updateDate">
                    <!-- name is needed for autocomplete in safari -->
                    <option :disabled="required" :value="null">
                        {{ $t('%dS') }}
                    </option>
                    <option v-for="day in 31" :key="day" :value="day">
                        {{ day }}
                    </option>
                </select>
            </div>

            <div class="input-icon-container right icon arrow-down-small gray">
                <select v-model="month" autocomplete="bday-month" name="bday-month" data-testid="month-select" @change="updateDate">
                    <option :disabled="required" :value="null">
                        {{ $t('%17f') }}
                    </option>
                    <option v-for="month in 12" :key="month" :value="month">
                        {{ monthText(month) }}
                    </option>
                </select>
            </div>

            <div class="input-icon-container right icon arrow-down-small gray">
                <select v-model="year" autocomplete="bday-year" name="bday-year" data-testid="year-select" @change="updateDate">
                    <option :disabled="required" :value="null">
                        {{ $t('%17g') }}
                    </option>
                    <option v-for="year in 100" :key="year" :value="currentYear - year + 1">
                        {{ currentYear - year + 1 }}
                    </option>
                </select>
            </div>
        </div>
        <template #right>
            <slot name="right" />
        </template>
    </STInputBox>
</template>

<script lang="ts" setup>
import { SimpleError } from '@stamhoofd/common-errors';
import { Formatter } from '@stamhoofd/utility';

import { computed, ref, watch } from 'vue';
import { ErrorBox } from '../errors/ErrorBox';
import { useErrors } from '../errors/useErrors';
import { useValidation } from '../errors/useValidation';
import type { Validator } from '../errors/Validator';
import STInputBox from './STInputBox.vue';

const props = withDefaults(defineProps<{
    title: string;
    required: boolean;
    validator: Validator | null;
}>(), {
    title: '',
    required: true,
    validator: null,
});

const model = defineModel<Date | null>({ default: null });

const errors = useErrors({ validator: props.validator });

// The day the user picked. It is remembered when the chosen month is shorter, so 31 January → February → March ends on 31 March
const chosenDay = ref(model.value?.getDate() ?? null);
const month = ref(model.value ? model.value.getMonth() + 1 : null);
const year = ref(model.value?.getFullYear() ?? null);

// A day that does not exist in the chosen month is shown and saved as the last day of that month, so the month and year never change by themselves
const day = computed({
    get: () => {
        if (chosenDay.value && month.value && year.value) {
            return Math.min(chosenDay.value, daysInMonth(year.value, month.value));
        }
        return chosenDay.value;
    },
    set: (value: number | null) => {
        chosenDay.value = value;
    },
});
const currentYear = new Date().getFullYear();

useValidation(errors.validator, validate);

watch(() => model.value, (val: Date | null) => {
    if (val) {
        if (val.getDate() === day.value && val.getMonth() + 1 === month.value && val.getFullYear() === year.value) {
            // Keep the remembered day when the value is the date that is already shown
            return;
        }
        day.value = val.getDate();
        month.value = val.getMonth() + 1;
        year.value = val.getFullYear();
    } else {
        day.value = null;
        month.value = null;
        year.value = null;
    }
});

function monthText(month: number) {
    return Formatter.month(month);
}

function daysInMonth(year: number, month: number) {
    // UTC, because a local time zone can have skipped the last day of a month
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function updateDate() {
    if (year.value && month.value && day.value) {
        model.value = new Date(year.value, month.value - 1, day.value, 12);
    } else {
        model.value = null;
    }
}

function validate() {
    if (year.value && month.value && day.value) {
        if (!model.value) {
            model.value = new Date(year.value, month.value - 1, day.value, 12);
        }
        errors.errorBox = null;
        return true;
    }

    if (!props.required) {
        errors.errorBox = null;

        if (model.value !== null) {
            model.value = null;
        }
        return true;
    }

    if (model.value !== null) {
        model.value = null;
    }

    errors.errorBox = new ErrorBox(new SimpleError({
        code: 'empty_field',
        message: $t('%yq'),
        field: 'birthDay',
    }));

    return false;
}
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/text-styles.scss" as *;
@use "@stamhoofd/scss/base/variables.scss" as *;

.input.birth-day-selection {
    padding-right: 0;
    display: grid;
    grid-template-columns: auto 1fr auto;
    grid-template-rows: auto;
    align-items: stretch;

    > div {
        display: flex;
        align-items: stretch;

        > select {
            @extend %style-input;
            color: $color-dark;
        }

        // Remove dotted line in Firefox
        > select:-moz-focusring {
            color: transparent;
            text-shadow: 0 0 0 #000;
        }
    }

}
</style>
