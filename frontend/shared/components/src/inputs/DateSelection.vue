<template>
    <STDateInput
        ref="input"
        v-model="calendarDate"
        :placeholder="placeholderText"
        :label="label"
        :min="toCalendarDate(min)"
        :max="toCalendarDate(max)"
        :keep-focus="keepFocus"
        :invalid="invalid"
        :owns-focus="isInCalendar"
        @focus="onFocus"
        @blur="hideDisplayedComponent"
        @click="onClick"
    />
</template>

<script lang="ts" setup generic="T extends Date | null">
// A date field with a calendar. Wraps STDateInput from `@stamhoofd/ui` and works with a `Date` in the time zone of Formatter.
import { reportCaughtException } from '#errors/reportCaughtException';
import { ComponentWithProperties, usePresent } from '@stamhoofd/browser-navigation';
import type { CalendarDate } from '@stamhoofd/ui/inputs/DateInput.ts';
import STDateInput from '@stamhoofd/ui/inputs/STDateInput.vue';
import { useIsMobile } from '@stamhoofd/web-environment/WebEnvironment';
import { Formatter } from '@stamhoofd/utility';
import { DateTime } from 'luxon';
import type { ComputedRef, Ref } from 'vue';
import { computed, nextTick, onBeforeUnmount, useTemplateRef } from 'vue';
import DateSelectionView from '../overlays/DateSelectionView.vue';

// Generic: only becomes null when the field is not required
const model = defineModel<T>({ default: null as any }) as Ref<Date | null>;

const props = withDefaults(defineProps<{
    required?: boolean;
    placeholder?: string;
    placeholderDate?: Date | null;
    /** Accessible name of the field. */
    label?: string;
    min?: Date;
    max?: Date;
    // local time!
    time?: { hours: number; minutes?: number; seconds?: number; millisecond?: number } | null;

    /**
     * Prevent changing the time (hour, minute, second, ms) if the initial date is selected / resellected.
     * Can be used in combination with time to force the time to a specific value only if changed.
     */
    adjustInitialTime?: boolean;

    /**
     * When the calendar opens on a computer: when the field gets the focus, or only when the field is clicked.
     * On phones a tap always opens it.
     */
    calendar?: 'focus' | 'click';

    /** Keeps the focus after a complete date, so Enter reaches the parent. See STDateInput. */
    keepFocus?: boolean;

    /** Shows the error border. */
    invalid?: boolean;
}>(), {
    required: true,
    placeholder: () => $t('%yx'),
    placeholderDate: null,
    label: undefined,
    min: () => new Date(1900, 0, 1, 0, 0, 0, 0),
    max: () => new Date(2100, 0, 1, 0, 0, 0, 0),
    time: null,
    adjustInitialTime: true,
    calendar: 'focus',
    keepFocus: false,
    invalid: false,
});

const defaultLocalTime: ComputedRef<{ hour: number; minute: number; second: number; millisecond: number }> = computed(() => {
    if (props.time !== null) {
        return {
            hour: props.time.hours,
            minute: props.time.minutes ?? 0,
            second: props.time.seconds ?? 0,
            millisecond: props.time.millisecond ?? 0,
        };
    }

    if (model.value) {
        const dateTime = Formatter.luxon(model.value);
        return {
            hour: dateTime.hour,
            minute: dateTime.minute,
            second: (dateTime.minute === 59) ? 59 : 0, // If it's 23:59, we set seconds to 59 to avoid issues with the next day
            millisecond: (dateTime.minute === 59) ? 999 : 0, // If it's 23:59, we set milliseconds to 999 to avoid issues with the next day
        };
    }

    return ({ hour: 12, minute: 0, second: 0, millisecond: 0 });
});

const present = usePresent();
const isMobile = useIsMobile();
const input = useTemplateRef<InstanceType<typeof STDateInput>>('input');

function toCalendarDate(date: Date): CalendarDate {
    const dateTime = Formatter.luxon(date);
    return { year: dateTime.year, month: dateTime.month, day: dateTime.day };
}

const calendarDate = computed({
    get: () => model.value ? toCalendarDate(model.value) : null,
    set: (value: CalendarDate | null) => {
        emitDateTime(value ? DateTime.fromObject({ ...value, ...defaultLocalTime.value }, { zone: Formatter.timezone }) : null);
    },
});

const selectedDay = computed(() => {
    let d = DateTime.fromObject(defaultLocalTime.value, { zone: Formatter.timezone }).setZone(Formatter.timezone) as DateTime<boolean>;
    if (model.value) {
        d = setTime(Formatter.luxon(model.value));
    } else if (props.placeholderDate) {
        d = setTime(Formatter.luxon(props.placeholderDate));
    }
    d = limitDateTime(d) ?? d;
    return d.toJSDate();
});

const placeholderText = computed(() => props.placeholderDate ? Formatter.date(props.placeholderDate, true) : props.placeholder);

let displayedComponent: ComponentWithProperties | null = null;

function isInCalendar(element: Element) {
    const instance = displayedComponent?.componentInstance();
    return !!instance?.$el?.contains(element);
}

function onFocus() {
    if (props.calendar === 'focus') {
        openContextMenu(false);
    }
}

function onClick() {
    if (isMobile) {
        openContextMenu(true);
    } else if (props.calendar === 'click') {
        openContextMenu(false);
    }
}

function setTime(dateTime: DateTime) {
    return dateTime.set({ ...defaultLocalTime.value });
}
const initialDate = model.value;

function emitDateTime(dateTime: DateTime | null): void {
    function emit(date: Date | null) {
        // only update if changed
        if (date?.getTime() !== model.value?.getTime()) {
            if (date && !props.adjustInitialTime && initialDate && Formatter.dateIso(initialDate) === Formatter.dateIso(date)) {
                // Force same time as initial time, to the ms
                const dateTime = Formatter.luxon(date);
                const initialDateTime = Formatter.luxon(initialDate);
                date = dateTime.set({
                    hour: initialDateTime.hour,
                    minute: initialDateTime.minute,
                    second: initialDateTime.second,
                    millisecond: initialDateTime.millisecond,
                }).toJSDate();
            }
            model.value = date;
        }
    }

    if (!dateTime) {
        if (props.required) {
            emit(selectedDay.value);
            return;
        }
        emit(null);
        return;
    }

    dateTime = limitDateTime(dateTime);
    if (dateTime === null) {
        // If the date is not valid, we don't set the model
        return;
    }

    emit(dateTime.toJSDate());
}

/** Whether no digit can follow the year without going above the maximum year. */
function isFullYear(year: number) {
    return year.toString().length >= 4 || year * 10 > props.max.getFullYear();
}

function limitDateTime(dateTime: DateTime): DateTime | null {
    const max = DateTime.fromJSDate(props.max).setZone(Formatter.timezone);
    const min = DateTime.fromJSDate(props.min).setZone(Formatter.timezone);

    dateTime = setTime(dateTime);

    // Clamp to min or max instead of skipping the day, so the first and last day stay selectable when the time falls outside the range
    if (dateTime > max) {
        if (!isFullYear(dateTime.year)) {
            return null;
        }
        dateTime = max;
    }

    if (dateTime < min) {
        if (!isFullYear(dateTime.year)) {
            return null;
        }
        dateTime = min;
    }

    return dateTime;
}

function openContextMenu(autoDismiss = true) {
    const el = input.value?.$el as HTMLElement | undefined;
    if (displayedComponent || !el) {
        return;
    }

    // eslint-disable-next-line stamhoofd/async-component-with-properties
    const newDisplayedComponent = new ComponentWithProperties(DateSelectionView, {
        x: el.getBoundingClientRect().left + el.offsetWidth,
        y: el.getBoundingClientRect().top + el.offsetHeight - 2,
        wrapHeight: el.offsetHeight - 4,
        xPlacement: 'left',
        anchor: el,
        keepAnchorVisible: true,
        autoDismiss,
        selectedDay,
        allowClear: !props.required,
        min: props.min,
        max: props.max,
        time: props.time,
        setDate: (value: Date | null) => {
            emitDateTime(value ? Formatter.luxon(value) : null);
        },
        onClose: () => {
            if (displayedComponent !== newDisplayedComponent) {
                // Hidden because the field lost the focus
                return;
            }
            displayedComponent = null;
            if (props.keepFocus && !isMobile) {
                input.value?.focus();
            } else {
                input.value?.blur();
            }
        },
    });
    present(newDisplayedComponent.setDisplayStyle('overlay')).catch(reportCaughtException('browser.navigation.present'));
    displayedComponent = newDisplayedComponent;
}

// The field emits no blur when it disappears, e.g. when Enter closes the filter sheet.
// Wait for the current render: the overlay stack does not render again for a calendar that is removed while it renders.
onBeforeUnmount(() => {
    nextTick(hideDisplayedComponent).catch(reportCaughtException('browser.navigation.dismiss'));
});

function hideDisplayedComponent() {
    const component = displayedComponent;
    displayedComponent = null;
    const instance = component?.componentInstance();
    if (instance) {
        (instance as any).dismiss();
    }
}
</script>
