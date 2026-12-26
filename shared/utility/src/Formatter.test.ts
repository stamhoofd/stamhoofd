import { readFileSync } from 'node:fs';
import { Formatter } from './Formatter.js';

const dutchMessages = JSON.parse(
    readFileSync(new URL('../../locales/src/nl.json', import.meta.url), 'utf8'),
) as Record<string, string>;

describe('Formatter.price', () => {
    // Prices are stored as integers up to 4 digits after the decimal point (1 euro = 10000),
    // but should never be displayed with more than 2 digits after the comma. See STA-1320.

    test('never shows more than 2 digits after the comma', () => {
        for (const value of [4_99_73, 4_13_40, 4_13_50, 1_23_55, 1, 9_99_99, -4_99_73]) {
            expect(Formatter.price(value)).not.toMatch(/[.,]\d{3,}/);
        }
    });

    test('rounds the hidden extra digits to the nearest cent', () => {
        // 4,1340 -> 4,13 (rounds down)
        expect(Formatter.price(4_13_40)).toContain('4,13');
        // 4,1350 -> 4,14 (rounds half up)
        expect(Formatter.price(4_13_50)).toContain('4,14');
        // 1,2355 -> 1,24 (rounds half up)
        expect(Formatter.price(1_23_55)).toContain('1,24');
    });

    test('a value that rounds to a whole euro matches the whole euro', () => {
        // 4,9973 rounds to 5,00
        expect(Formatter.price(4_99_73)).toBe(Formatter.price(5_00_00));
    });

    test('removes zero decimals by default but keeps them when asked', () => {
        expect(Formatter.price(5_00_00)).not.toContain(',00');
        expect(Formatter.price(5_00_00, { removeZeroDecimals: false })).toContain('5,00');
        // A rounded whole euro also drops the decimals
        expect(Formatter.price(4_99_73)).not.toContain(',');
    });

    test('keeps the negative sign', () => {
        expect(Formatter.price(-4_13_40).startsWith('-')).toBe(true);
    });

    test('uses the requested number of digits, also after a call with other digits', () => {
        expect(Formatter.price(1_23_45, { maximumFractionDigits: 4 })).toContain('1,2345');
        expect(Formatter.price(1_23_45)).toContain('1,23');
        expect(Formatter.price(1_23_45)).not.toContain('1,2345');
        expect(Formatter.price(1_23_45, { maximumFractionDigits: 4 })).toContain('1,2345');
    });
});

describe('Formatter.integer and Formatter.percentage', () => {
    test('format with Belgian separators', () => {
        expect(Formatter.integer(-1234567)).toBe('- 1.234.567');
        expect(Formatter.percentage(1250)).toBe('12,5%');
    });
});

describe('Formatter.dateRangeShort', () => {
    beforeEach(() => {
        // A new text is its own key until the release replaces it with an id
        vi.stubGlobal('$t', (key: string) => dutchMessages[key] ?? key);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    /** A time in Brussels, so the days do not depend on where the test runs */
    const brussels = (iso: string) => new Date(`${iso}+01:00`);

    test('a single day, without a time', () => {
        expect(
            Formatter.dateRangeShort(
                brussels('2026-11-11T10:00:00'),
                brussels('2026-11-11T17:00:00'),
            ),
        ).toBe('11 nov 2026');
    });

    test('days of the same month only repeat the day', () => {
        expect(
            Formatter.dateRangeShort(
                brussels('2026-11-11T19:00:00'),
                brussels('2026-11-17T12:00:00'),
            ),
        ).toBe('11 - 17 nov 2026');
    });

    test('days of different months show the year once', () => {
        expect(
            Formatter.dateRangeShort(
                brussels('2026-11-25T00:00:00'),
                brussels('2026-12-03T23:59:00'),
            ),
        ).toBe('25 nov - 3 dec 2026');
    });

    test('days of different years show both years', () => {
        expect(
            Formatter.dateRangeShort(
                brussels('2026-12-31T14:00:00'),
                brussels('2027-01-05T10:00:00'),
            ),
        ).toBe('31 dec 2026 - 5 jan 2027');
    });

    test('uses the days in Brussels, also around midnight', () => {
        // 23:30 UTC on 31 December is already 1 January in Brussels
        expect(
            Formatter.dateRangeShort(
                new Date('2026-12-31T23:30:00Z'),
                new Date('2027-01-01T20:00:00Z'),
            ),
        ).toBe('1 jan 2027');
    });
});

describe('short dates and times for small labels', () => {
    /** Translations are listed by their Dutch text, because the keys change with a release */
    const translate = (translations: Record<string, string> = {}) => {
        vi.stubGlobal('$t', (key: string, replace: Record<string, string> = {}) => {
            const dutch = dutchMessages[key] ?? key;
            return Object.entries(replace).reduce(
                (text, [name, value]) => text.replace(`{${name}}`, value),
                translations[dutch] ?? dutch,
            );
        });
    };

    beforeEach(() => {
        vi.useFakeTimers({ now: new Date('2026-12-24T12:00:00Z') });
        translate();
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    test('only shows the year if the day and month are more than half a year away', () => {
        expect(Formatter.dateWithDayShort(new Date('2027-02-13T11:00:00Z'))).toBe('za 13 feb');
        expect(Formatter.dateWithDayShort(new Date('2026-10-04T11:00:00Z'))).toBe('zo 4 okt');
        expect(Formatter.dateWithDayShort(new Date('2027-07-05T11:00:00Z'))).toBe('ma 5 jul 2027');
        expect(Formatter.dateWithDayShort(new Date('2026-02-13T11:00:00Z'))).toBe('vr 13 feb 2026');
        expect(Formatter.dateWithDayShort(new Date('2027-02-13T11:00:00Z'), true)).toBe(
            'za 13 feb 2027',
        );
    });

    test('dateShort only shows another year', () => {
        expect(Formatter.dateShort(new Date('2026-02-13T11:00:00Z'))).toBe('13 feb');
        expect(Formatter.dateShort(new Date('2025-12-31T23:30:00Z'))).toBe('1 jan');
        expect(Formatter.dateShort(new Date('2025-12-24T11:00:00Z'))).toBe('24 dec 2025');
    });

    test('uses the day in Brussels', () => {
        expect(Formatter.dateWithDayShort(new Date('2027-02-12T23:30:00Z'))).toBe('za 13 feb');
    });

    test('shortens whole hours and keeps minutes in both times', () => {
        expect(Formatter.minutesRangeShort(14 * 60, 16 * 60)).toBe('14-16u');
        expect(Formatter.minutesRangeShort(14 * 60 + 30, 16 * 60)).toBe('14:30 - 16:00');
        expect(Formatter.minutesRangeShort(14 * 60, 16 * 60 + 15)).toBe('14:00 - 16:15');
    });

    test('ends at or after midnight', () => {
        expect(Formatter.minutesRangeShort(20 * 60, 24 * 60)).toBe('20-24u');
        expect(Formatter.minutesRangeShort(20 * 60, 0)).toBe('20-24u');
        expect(Formatter.minutesRangeShort(20 * 60, 26 * 60)).toBe('20-2u');
        expect(Formatter.minutesRangeShort(20 * 60 + 30, 0)).toBe('20:30 - 24:00');
        expect(Formatter.minutesRangeShort(0, 24 * 60)).toBe('0-24u');
    });

    test('shows equal times once', () => {
        expect(Formatter.minutesRangeShort(14 * 60, 14 * 60)).toBe('14u');
        expect(Formatter.minutesRangeShort(14 * 60 + 30, 14 * 60 + 30)).toBe('14:30');
    });

    test('follows the language', () => {
        translate({ za: 'sam', feb: 'févr', '{start}-{end}u': '{start}-{end}h' });
        expect(Formatter.dateWithDayShort(new Date('2027-02-13T11:00:00Z'))).toBe('sam 13 févr');
        expect(Formatter.minutesRangeShort(14 * 60, 16 * 60)).toBe('14-16h');
    });
});
