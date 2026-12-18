import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';
import { parseTimeMinutes } from '../inputs/parseTimeMinutes';
import { useNumberInput } from '../inputs/useNumberInput';
import { NumberFilterFormat } from './NumberFilterFormat';

type NumberFilterTextBuilder = { type: NumberFilterFormat; floatingPoint: boolean };

/**
 * Converts the value of a number filter to the text of a field and back. Numbers are read like NumberInput and
 * amounts like PriceInput, so a typed value means the same in the filter sheet.
 */
export function useNumberFilterText(builder: NumberFilterTextBuilder) {
    const currency = builder.type === NumberFilterFormat.Currency;
    const time = builder.type === NumberFilterFormat.TimeMinutes;
    const numberInput = useNumberInput(computed(() => ({
        required: true,
        min: null,
        max: null,
        fractionDigits: currency ? 4 : (builder.floatingPoint ? 2 : 0),
        roundFractionDigits: currency ? 2 : null,
    })));

    return {
        toText(value: number): string {
            return time ? Formatter.minutesPadded(value) : numberInput.numberToString(value, { valueIfNaN: '' });
        },

        /** Null when the text is not a number (or a time). */
        toValue(text: string): number | null {
            const trimmed = text.trim();
            return time ? parseTimeMinutes(trimmed) : numberInput.stringToNumber(trimmed, { valueIfNaN: null });
        },

        /** Keyboard on touch devices. A time needs a colon, which the numeric keyboard does not have on every phone. */
        inputMode: (time ? 'text' : (currency || builder.floatingPoint ? 'decimal' : 'numeric')) as 'text' | 'numeric' | 'decimal',

        placeholder: time ? $t('Bv. 9:30') : $t('%bV'),
    };
}
