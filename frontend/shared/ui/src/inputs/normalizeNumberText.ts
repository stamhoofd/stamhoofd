/** Groups of three digits, with the same separator between all of them: "1.250", "1,250" or "1.250.000". */
const thousandsNotation = /^[+-]?[1-9]\d{0,2}([.,])\d{3}(?:\1\d{3})*$/;

/** Groups of three digits with a normal, non-breaking or narrow non-breaking space between them, at the start of the text. */
const thousandsWithSpaces = /^[+-]?[1-9]\d{0,2}(?:[ \u00A0\u202F]\d{3})+(?!\d)/;

function removeSeparators(text: string): string {
    return text.replace(/[.,]/g, '');
}

/**
 * Rewrites the text of a number field to the notation `parseFloat` reads, for users who write a comma
 * as decimal separator and a dot as thousands separator.
 *
 * - Spaces between groups of three digits are thousands separators: "1 250" becomes "1250".
 * - A single comma is always the decimal separator: "1,250" becomes "1.250".
 * - Otherwise, separators that form valid groups of three digits are thousands separators: "1.250" becomes "1250"
 *   and "1.250.000" becomes "1250000".
 * - After a valid thousands notation, only the last separator is the decimal separator, whether it is a dot or
 *   a comma: "1.250,50", "1.250.50" and "1,250.50" become "1250.50", and the unfinished "1.250.0" becomes "1250.0".
 * - Any other dot stays a decimal separator: "1.5", "12.50" and "0.250" are unchanged.
 *
 * @param maxDecimals The number of decimals the field accepts. With more than two, "1.250" can also
 * mean 1,25 and is left unchanged.
 * @param percentage In a percentage, a single dot is always the decimal separator: "1.250" is 1,25 % and is left unchanged.
 */
export function normalizeNumberText(text: string, { maxDecimals, percentage = false }: { maxDecimals: number; percentage?: boolean }): string {
    text = text.trim().replace(thousandsWithSpaces, number => number.replace(/\s/g, ''));

    // Text after the number is ignored, such as in "1.250 euro"
    text = text.match(/^[+-]?[\d.,]*/)?.[0] ?? '';

    const lastSeparator = Math.max(text.lastIndexOf('.'), text.lastIndexOf(','));
    const beforeLastSeparator = text.slice(0, Math.max(lastSeparator, 0));
    const hasSingleSeparator = lastSeparator !== -1 && !/[.,]/.test(beforeLastSeparator);
    const isSingleDecimalSeparator = hasSingleSeparator && (text.includes(',') || percentage || maxDecimals > 2);

    if (!isSingleDecimalSeparator && thousandsNotation.test(text)) {
        return removeSeparators(text);
    }

    if (thousandsNotation.test(beforeLastSeparator)) {
        return removeSeparators(beforeLastSeparator) + '.' + text.slice(lastSeparator + 1);
    }

    if (text.includes(',')) {
        // We do this for all locales since some browsers report the language locale instead of the formatting locale
        return text.replaceAll('.', '').replace(',', '.');
    }

    return text;
}
