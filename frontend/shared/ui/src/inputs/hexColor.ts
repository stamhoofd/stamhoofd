/** Hue from 0 to 360, saturation and brightness from 0 to 1. */
export type HsvColor = { hue: number; saturation: number; brightness: number };

/** The color as #rrggbb in lowercase, for text a user typed or pasted (with or without #, 3 or 6 digits). Null for other text. */
export function parseHexColor(text: string): string | null {
    const digits = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text.trim())?.[1].toLowerCase();
    if (!digits) {
        return null;
    }
    return '#' + (digits.length === 3 ? [...digits].map(digit => digit + digit).join('') : digits);
}

export function hexToHsv(hex: string): HsvColor {
    const [r, g, b] = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255);
    const max = Math.max(r, g, b);
    const delta = max - Math.min(r, g, b);
    let hue = 0;
    if (delta !== 0) {
        if (max === r) {
            hue = (g - b) / delta;
        } else if (max === g) {
            hue = (b - r) / delta + 2;
        } else {
            hue = (r - g) / delta + 4;
        }
    }
    return { hue: (hue * 60 + 360) % 360, saturation: max === 0 ? 0 : delta / max, brightness: max };
}

export function hsvToHex({ hue, saturation, brightness }: HsvColor): string {
    const channel = (offset: number) => {
        const k = (offset + hue / 60) % 6;
        const value = brightness - brightness * saturation * Math.max(0, Math.min(k, 4 - k, 1));
        return Math.round(value * 255).toString(16).padStart(2, '0');
    };
    return '#' + channel(5) + channel(3) + channel(1);
}
