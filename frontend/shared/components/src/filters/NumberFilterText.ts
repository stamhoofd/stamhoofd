import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';
import { useNumberInput } from '../inputs/useNumberInput';
import { NumberFilterFormat } from './NumberFilterFormat';

type NumberFilterTextBuilder = { type: NumberFilterFormat; floatingPoint: boolean };

const timePattern = /^(?:\d{1,2}:)?\d{1,2}$/;

/** Reads numbers like NumberInput and amounts like PriceInput, so a typed value means the same in the filter sheet. */
function numberInputFor(builder: NumberFilterTextBuilder) {
    const currency = builder.type === NumberFilterFormat.Currency;
    return useNumberInput(computed(() => ({
        required: true,
        min: null,
        max: null,
        fractionDigits: currency ? 4 : (builder.floatingPoint ? 2 : 0),
        roundFractionDigits: currency ? 2 : null,
    })));
}

/** The text to show in the field of a number filter. */
export function numberFilterValueToText(value: number, builder: NumberFilterTextBuilder): string {
    if (builder.type === NumberFilterFormat.TimeMinutes) {
        return Formatter.minutesPadded(value);
    }
    return numberInputFor(builder).numberToString(value, { valueIfNaN: '' });
}

/** The value of a number filter for a typed text, or null when the text is not a number (or time). */
export function numberFilterTextToValue(text: string, builder: NumberFilterTextBuilder): number | null {
    const trimmed = text.trim();
    if (builder.type === NumberFilterFormat.TimeMinutes) {
        if (!timePattern.test(trimmed)) {
            return null;
        }
        const [hours, minutes] = trimmed.includes(':') ? trimmed.split(':').map(part => parseInt(part)) : [parseInt(trimmed), 0];
        return Math.min(hours * 60 + minutes, 24 * 60 - 1);
    }
    return numberInputFor(builder).stringToNumber(trimmed, { valueIfNaN: null });
}

/** Keyboard on touch devices for the field of a number filter. */
export function numberFilterInputMode(builder: NumberFilterTextBuilder): 'text' | 'numeric' | 'decimal' {
    switch (builder.type) {
        case NumberFilterFormat.Currency: return 'decimal';
        // A time needs a colon, which the numeric keyboard does not have on every phone
        case NumberFilterFormat.TimeMinutes: return 'text';
        default: return builder.floatingPoint ? 'decimal' : 'numeric';
    }
}
