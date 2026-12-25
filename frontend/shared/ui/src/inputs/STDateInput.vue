<template>
    <div ref="el" class="date-selection-container input-icon-container right icon arrow-down-small gray" @keydown.enter="onEnter">
        <div v-if="isMobile" class="input selectable" :class="{placeholder: model === null, error: invalid }" @click="emit('click')">
            <div data-testid="mobile-text">
                {{ dateText }}
            </div>
        </div>
        <div v-else class="input selectable" :class="{placeholder: model === null, error: invalid }" role="group" :aria-label="label" @click="onClick" @mousedown.prevent>
            <span class="placeholder">{{ placeholderText }}</span>
            <div @click.prevent @mouseup.prevent>
                <input ref="dayInput" v-model="dayText" inputmode="numeric" autocomplete="off" :placeholder="dayPlaceholder" :aria-label="dayPlaceholder" :aria-invalid="invalid || undefined" @focus.prevent="onFocus(0)" @click.prevent @mouseup.prevent @mousedown.prevent="onFocus(0)" @input="onTyping">
                <span>{{ dayText || dayPlaceholder }}</span>
            </div>

            <span :class="{sep: true, hide: !hasFocus}">/</span>

            <div @click.prevent @mouseup.prevent>
                <input ref="monthInput" v-model="monthText" inputmode="numeric" :placeholder="monthPlaceholder" :aria-label="monthPlaceholder" :aria-invalid="invalid || undefined" autocomplete="off" @focus.prevent="onFocus(1)" @click.prevent @mouseup.prevent @mousedown.prevent="onFocus(1)" @input="onTyping">
                <span v-if="hasFocus">{{ monthText || monthPlaceholder }}</span>
                <span v-else>{{ monthTextLong || monthPlaceholder }}</span>
            </div>

            <span :class="{sep: true, hide: !hasFocus}">/</span>

            <div @click.prevent @mouseup.prevent>
                <input ref="yearInput" v-model="yearText" :placeholder="yearPlaceholder" :aria-label="yearPlaceholder" :aria-invalid="invalid || undefined" inputmode="numeric" autocomplete="off" @focus.prevent="onFocus(2)" @click.prevent @mouseup.prevent @mousedown.prevent="onFocus(2)" @input="onTyping">
                <span>{{ yearText || yearPlaceholder }}</span>
            </div>
        </div>
    </div>
</template>

<script lang="ts" setup>
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { useIsMobile } from '@stamhoofd/web-environment/WebEnvironment';
import type { Ref } from 'vue';
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, useTemplateRef, watch } from 'vue';
import type { CalendarDate } from './DateInput.ts';
import { compareCalendarDates, daysInMonth } from './DateInput.ts';

type InputConfig = {
    readonly maxLength: number;
    readonly format: (value: CalendarDate | null) => string;
    readonly max: number;
    readonly min: number;
};

type NumberConfig = {
    readonly model: Ref<string, string>;
} & InputConfig;

const model = defineModel<CalendarDate | null>({ default: null });

const props = withDefaults(defineProps<{
    /** Shown when there is no date and the field has no focus. */
    placeholder?: string;
    /** Accessible name of the field. */
    label?: string;
    min?: CalendarDate;
    max?: CalendarDate;
    /**
     * Keeps the focus in the year after a complete date, instead of leaving the field.
     * The date is saved right away and on Enter, so Enter reaches the parent with the new date. Enter in an empty
     * field clears the date. Enter with an incomplete date is prevented (`defaultPrevented`) and keeps the old date.
     */
    keepFocus?: boolean;
    /** Shows the error border. The parent shows the error message. */
    invalid?: boolean;
    /**
     * Whether a focused element outside the field still counts as focus in the field,
     * such as a calendar that the parent opened for it.
     */
    ownsFocus?: (element: Element) => boolean;
}>(), {
    placeholder: undefined,
    label: undefined,
    min: () => ({ year: 1900, month: 1, day: 1 }),
    max: () => ({ year: 2100, month: 1, day: 1 }),
    keepFocus: false,
    invalid: false,
    ownsFocus: undefined,
});

const emit = defineEmits<{
    /** The field got the focus. On phones the field never has focus: it only emits click. */
    focus: [];
    /** The focus left the field and did not come back within 50 ms. */
    blur: [];
    /** A click on the field, e.g. to open a calendar. */
    click: [];
}>();

const $t = useTranslate();
const dayPlaceholder = $t('%dS');
const monthPlaceholder = $t('%17f');
const yearPlaceholder = $t('%17g');
const monthNames = [$t('%tO'), $t('%tP'), $t('%tQ'), $t('%tR'), $t('%tS'), $t('%tT'), $t('%tU'), $t('%tV'), $t('%tW'), $t('%tX'), $t('%tY'), $t('%tZ')];

const isMobile = useIsMobile();
const el = useTemplateRef<HTMLDivElement>('el');
const dayInput = useTemplateRef<HTMLInputElement>('dayInput');
const monthInput = useTemplateRef<HTMLInputElement>('monthInput');
const yearInput = useTemplateRef<HTMLInputElement>('yearInput');
const numberInputs = computed(() => [dayInput.value, monthInput.value, yearInput.value]);

const hasFocus = ref(false);

function formatDate(date: CalendarDate) {
    return `${date.day} ${monthNames[date.month - 1]} ${date.year}`;
}

const placeholderText = computed(() => props.placeholder ?? $t('%yx'));
const dateText = computed(() => model.value ? formatDate(model.value) : placeholderText.value);

const dayConfig: InputConfig = {
    maxLength: 2,
    max: 31,
    min: 1,
    format: value => value ? value.day.toString() : '',
};

const { inputRef: dayText, onModelChange: onModelChangeDay } = dateInputFactory(dayConfig);

const monthConfig: InputConfig = {
    maxLength: 2,
    max: 12,
    min: 1,
    format: value => value ? value.month.toString() : '',
};

const { inputRef: monthText, onModelChange: onModelChangeMonth } = dateInputFactory(monthConfig);

const monthTextLong = computed(() => model.value ? monthNames[model.value.month - 1] : '');

const yearConfig: InputConfig = {
    maxLength: 4,
    get min() { return props.min.year; },
    get max() { return props.max.year; },
    format: value => value ? value.year.toString() : '',
};

const { inputRef: yearText, onModelChange: onModelChangeYear } = dateInputFactory(yearConfig);

/**
 * Convert the text in the inputs to a date.
 */
function getTextInputDate(): CalendarDate | null {
    let day = parseInt(dayText.value.replace(/\D/g, ''));
    let month = parseInt(monthText.value.replace(/\D/g, ''));
    let year = parseInt(yearText.value.replace(/\D/g, ''));

    if (day < dayConfig.min) {
        day = dayConfig.min;
    }
    if (day > dayConfig.max) {
        day = dayConfig.max;
    }
    if (month < monthConfig.min) {
        month = monthConfig.min;
    }
    if (month > monthConfig.max) {
        month = monthConfig.max;
    }
    if (year < yearConfig.min) {
        year = yearConfig.min;
    }
    if (year > yearConfig.max) {
        year = yearConfig.max;
    }

    if (!isNaN(day)) {
        dayText.value = day.toString();
    }
    if (!isNaN(month)) {
        monthText.value = month.toString();
    }
    if (!isNaN(year)) {
        yearText.value = year.toString();
    }

    if (day && month && year && !isNaN(day) && !isNaN(month) && !isNaN(year)) {
        // Limit day to the last day of the month
        const lastDay = daysInMonth(year, month);
        if (day > lastDay) {
            day = lastDay;
            dayText.value = day.toString();
        }
        return { year, month, day };
    }
    return null;
}

watch(model, (value: CalendarDate | null) => {
    onModelChangeDay(value);
    onModelChangeMonth(value);
    onModelChangeYear(value);
});

const numberConfigs = computed((): NumberConfig[] => [
    {
        ...dayConfig,
        model: dayText,
    },
    {
        ...monthConfig,
        model: monthText,
    },
    {
        ...yearConfig,
        model: yearText,
    },
]);

// On the document, so parents that handle the arrow keys themselves (and prevent the default) go first
const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat) {
        return;
    }

    if (!hasFocus.value) {
        return;
    }

    const focusedInput = document.activeElement as HTMLInputElement;
    const index = numberInputs.value.indexOf(focusedInput);

    if (index === -1) {
        return;
    }

    const config = numberConfigs.value[index];

    const key = event.key || event.keyCode;

    if (key === 'Backspace' && config.model.value.length === 0) {
        if (index > 0) {
            selectNext(index - 1);
        } else {
            blurAllIfValid();
        }
        event.preventDefault();
    } else if (key === 'ArrowLeft') {
        if (index > 0) {
            selectNext(index - 1);
        } else {
            blurAllIfValid();
        }
        event.preventDefault();
    } else if (key === 'ArrowRight') {
        selectNext(index + 1);
        event.preventDefault();
    } else if (key === 'ArrowUp' || key === 'PageUp') {
        const value = parseInt(config.model.value);
        if (!isNaN(value) && value < config.max) {
            config.model.value = ((value + 1).toString());
        }
        event.preventDefault();
    } else if (key === 'ArrowDown' || key === 'PageDown') {
        const value = parseInt(config.model.value);
        if (!isNaN(value) && value > config.min) {
            config.model.value = ((value - 1).toString());
        }

        event.preventDefault();
    }
};

function doUpdateHasFocus() {
    updateHasFocus().catch(console.error);
}

async function updateHasFocus() {
    await nextTick();
    if (el.value === null) {
        return;
    }

    const initial = hasFocus.value;

    let focus = !!el.value.contains(document.activeElement);

    if (isMobile) {
        focus = false;
    } else if (!focus && document.activeElement && props.ownsFocus?.(document.activeElement)) {
        focus = true;
    }

    if (focus) {
        hasFocus.value = true;

        // if changed
        if (hasFocus.value !== initial) {
            emit('focus');
        }
    } else {
        hasFocus.value = false;

        // if changed
        if (hasFocus.value !== initial) {
            // Only save the typed date when the field loses the focus. These listeners run for every focus change and
            // click in the document, and saving then would replace a stored date outside min and max by the limit.
            updateText();

            setTimeout(() => {
                if (hasFocus.value) {
                    // Changed
                    return;
                }
                emit('blur');

                // Revert text inputs back to the actual stored value
                onModelChangeDay(model.value);
                onModelChangeMonth(model.value);
                onModelChangeYear(model.value);
            }, 50);
        }
    }
};

onMounted(addEventListeners);
onActivated(addEventListeners);
onDeactivated(removeEventListeners);
onBeforeUnmount(removeEventListeners);

function dateInputFactory(config: InputConfig) {
    const inputRef = ref(config.format(model.value));

    return {
        inputRef,
        onModelChange: (value: CalendarDate | null) => {
            inputRef.value = config.format(value);
        },
    };
}

function isFull(value: string, config: InputConfig) {
    if (value.length >= config.maxLength) {
        return true;
    }

    // If any addition of a zero would go above maximum value
    const valueWithZero = parseInt(value + '0');
    if (valueWithZero > config.max) {
        return true;
    }

    return false;
}

/**
 * Update the model from the text input values
 */
function updateText() {
    // Nothing typed: keep the stored date, also when it is outside min and max
    if (dayText.value === dayConfig.format(model.value) && monthText.value === monthConfig.format(model.value) && yearText.value === yearConfig.format(model.value)) {
        return;
    }

    const date = getTextInputDate();

    if (date) {
        emitDate(date);
    }
}

function emitDate(date: CalendarDate) {
    if (compareCalendarDates(date, props.max) > 0) {
        date = props.max;
    }
    if (compareCalendarDates(date, props.min) < 0) {
        date = props.min;
    }

    // only update if changed
    if (!model.value || compareCalendarDates(date, model.value) !== 0) {
        model.value = { ...date };
    }
}

function onTyping() {
    // Check if we can move to the next field
    const focusedInput = document.activeElement as HTMLInputElement;
    const index = numberInputs.value.indexOf(focusedInput);

    if (index !== -1) {
        // Check move to next date
        if (isFull(focusedInput.value, numberConfigs.value[index])) {
            selectNext(index + 1);
        }
    }
}

function addEventListeners() {
    document.addEventListener('keydown', onKey);
    document.addEventListener('focusin', doUpdateHasFocus);
    document.addEventListener('focusout', doUpdateHasFocus);
    document.addEventListener('visibilitychange', doUpdateHasFocus);

    // Sometimes focusin/focusout isn't called reliably
    document.addEventListener('click', doUpdateHasFocus, { passive: true });
}

function removeEventListeners() {
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('focusin', doUpdateHasFocus);
    document.removeEventListener('focusout', doUpdateHasFocus);
    document.removeEventListener('visibilitychange', doUpdateHasFocus);
    document.removeEventListener('click', doUpdateHasFocus);
}

function blurAllIfValid() {
    if (dayText.value.length === 0 && monthText.value.length === 0 && yearText.value.length === 0) {
        if (!props.keepFocus) {
            blurAll();
        }
        return;
    }

    const d = getTextInputDate();
    if (d) {
        if (props.keepFocus) {
            emitDate(d);
            // The next digit replaces the part instead of going past the maximum
            const focused = numberInputs.value.find(input => input === document.activeElement);
            focused?.select();
        } else {
            blurAll();
        }
    }
}

function blurAll() {
    // Blur all
    for (const element of numberInputs.value) {
        element?.blur();
    }
}

function selectNext(index: number) {
    if (index < 0) {
        return;
    }

    const nextInput = numberInputs.value[index];

    if (nextInput) {
        nextInput.focus();
        if (nextInput.value.length > 0) {
            // iOS fix
            nextInput.select();
        }
    } else {
        blurAllIfValid();
    }
}

function onEnter(event: KeyboardEvent) {
    if (!props.keepFocus) {
        return;
    }

    // Save the typed date before the parent handles Enter: an empty field clears the date
    if (dayText.value.length === 0 && monthText.value.length === 0 && yearText.value.length === 0) {
        model.value = null;
        return;
    }
    const date = getTextInputDate();
    if (!date) {
        // An incomplete date: the parent gets a handled Enter instead of the previous date
        event.preventDefault();
        return;
    }
    emitDate(date);
}

function onClick() {
    if (!hasFocus.value) {
        onFocus(0);
    }
    emit('click');
}

function onFocus(index: number) {
    selectNext(index);
}

defineExpose({
    /** Focuses the day. */
    focus: () => onFocus(0),
    blur: blurAll,
});
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;
@use "@stamhoofd/scss/base/text-styles.scss" as *;

.date-selection-container {
    .input.placeholder {
        color: $color-gray-5;
    }

    // By default hide placeholder
    .input > span.placeholder {
        display: none;
    }

    // When has placeholder class and not focused, show placeholder
    .input.placeholder:not(:focus-within) {
        > span.placeholder {
            display: block;

            & ~ * {
                opacity: 0;
                pointer-events: none;
            }
        }
    }

    .input {
        padding: 5px 0;
        padding-right: 40px;
        padding-left: 15px;

        display: grid;
        grid-template-columns: auto auto auto auto auto;
        align-items: start;
        justify-content: start;

        > span.sep {
            color: $color-gray-5;
            pointer-events: none;
            width: 10px;
            transition: width 0.2s, opacity 0.2s;
            text-align: center;
            margin: 0 -5px;

            &.hide {
                display: none;
            }
        }

        >.placeholder + div {
            margin-left: -5px;
        }

        > div {
            margin: -5px 0;
            padding: 5px;
            position: relative;
            overflow: hidden;
            text-overflow: ellipsis;
            height: 100%;

            > span {
                pointer-events: none;
            }

            > input {
                left: 0;
                top: 0;
                bottom: 0;
                right: 0;
                width: 100%;
                height: 100%;
                position: absolute;
                @extend %style-input;
                line-height: 1;
                box-sizing: border-box;
                opacity: 0;
                padding: 5px;
                padding-right: 0; // Fix being able to scroll inside the input
                overflow: hidden;
                @include color-on-background($color-primary, caret-color);

                -webkit-user-select: none;
        -webkit-touch-callout: none;
        -moz-user-select: none;
        -ms-user-select: none;
        user-select: none;
        -webkit-user-modify: read-write-plaintext-only;
                user-modify: read-write-plaintext-only;

                &:focus {
                    opacity: 1;

                    + span {
                        opacity: 0;
                    }
                }
            }

            // Remove dotted line in Firefox
            > input:-moz-focusring {
                color: transparent;
                text-shadow: 0 0 0 #000;
            }
        }
    }
}
</style>
