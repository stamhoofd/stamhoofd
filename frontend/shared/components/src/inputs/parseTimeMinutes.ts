const timePattern = /^(?:\d{1,2}:)?\d{1,2}$/;

/**
 * Minutes since midnight for a typed time such as "9:30" or "9", or null when the text is not a time.
 * Times after 23:59 become 23:59.
 */
export function parseTimeMinutes(text: string): number | null {
    if (!timePattern.test(text)) {
        return null;
    }
    const [hours, minutes] = text.includes(':') ? text.split(':').map(part => parseInt(part)) : [parseInt(text), 0];
    return Math.max(0, Math.min(hours * 60 + minutes, 24 * 60 - 1));
}
