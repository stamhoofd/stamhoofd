/**
 * Rewrites the text of a number field to the notation `parseFloat` reads, for users who write a comma
 * as decimal separator and a dot as thousands separator.
 *
 * - With a comma, every dot is a thousands separator: "1.250,50" becomes "1250.50".
 * - Without a comma, dots that form valid groups of three digits are thousands separators: "1.250" becomes "1250".
 *   Any other dot stays a decimal separator: "1.5", "12.50" and "0.250" are unchanged.
 *
 * @param maxDecimals The number of decimals the field accepts. With more than two, "1.250" can also
 * mean 1,25 and is left unchanged.
 */
export function normalizeNumberText(text: string, { maxDecimals }: { maxDecimals: number }): string {
    text = text.trim();

    if (text.includes(',')) {
        // We do this for all locales since some browsers report the language locale instead of the formatting locale
        return text.replaceAll('.', '').replace(',', '.');
    }

    if (maxDecimals <= 2 && /^-?[1-9]\d{0,2}(?:\.\d{3})+$/.test(text)) {
        return text.replaceAll('.', '');
    }

    return text;
}
