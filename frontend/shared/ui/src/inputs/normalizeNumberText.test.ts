import { describe, expect, test } from 'vitest';
import { normalizeNumberText } from './normalizeNumberText.ts';

describe('normalizeNumberText', () => {
    test.each([
        ['1.250', '1250'],
        ['12.500', '12500'],
        ['1.250.000', '1250000'],
        ['-1.250', '-1250'],
        ['1,250,000', '1250000'],
    ])('reads every separator of %s as thousands separator', (text, expected) => {
        expect(normalizeNumberText(text, { maxDecimals: 2 })).toBe(expected);
        expect(normalizeNumberText(text, { maxDecimals: 0 })).toBe(expected);
    });

    test.each([
        ['1.250,50', '1250.50'],
        ['1.250.000,5', '1250000.5'],
        ['-1.250,50', '-1250.50'],
        ['12,5', '12.5'],
        ['-0,25', '-0.25'],
        ['1,250', '1.250'],
        ['12.50,5', '1250.5'],
    ])('reads the comma of %s as decimal separator', (text, expected) => {
        expect(normalizeNumberText(text, { maxDecimals: 2 })).toBe(expected);
        expect(normalizeNumberText(text, { maxDecimals: 4 })).toBe(expected);
    });

    test.each([
        ['1.250.', '1250.'],
        ['1.250.0', '1250.0'],
        ['1.250.00', '1250.00'],
        ['1.250.50', '1250.50'],
        ['-1.250.50', '-1250.50'],
        ['1.250.000.5', '1250000.5'],
        ['1,250.50', '1250.50'],
        ['1,250,5', '1250.5'],
        ['1.250,000', '1250.000'],
        ['1,250.000', '1250.000'],
    ])('reads only the last separator of %s as decimal separator', (text, expected) => {
        expect(normalizeNumberText(text, { maxDecimals: 2 })).toBe(expected);
        expect(normalizeNumberText(text, { maxDecimals: 4 })).toBe(expected);
    });

    test.each([
        '1.5',
        '12.50',
        '0.250',
        '-0.250',
        '1.2500',
        '1234.567',
        '1.5.2',
        '-1.5',
        '1250',
        '-12',
        '',
    ])('leaves %s unchanged', (text) => {
        expect(normalizeNumberText(text, { maxDecimals: 2 })).toBe(text);
    });

    test('ignores text after the number', () => {
        expect(normalizeNumberText('1.250 euro', { maxDecimals: 2 })).toBe('1250');
        expect(normalizeNumberText('1.250,50 euro', { maxDecimals: 2 })).toBe('1250.50');
        expect(normalizeNumberText('1.250,-', { maxDecimals: 2 })).toBe('1250.');
        // The dots after the number are no separators
        expect(normalizeNumberText('1,250 p.p.', { maxDecimals: 2 })).toBe('1.250');
        expect(normalizeNumberText('1.250.50 p.p.', { maxDecimals: 2 })).toBe('1250.50');
    });

    test('ignores surrounding whitespace', () => {
        expect(normalizeNumberText('1.250 ', { maxDecimals: 2 })).toBe('1250');
        expect(normalizeNumberText(' 1.250,50 ', { maxDecimals: 2 })).toBe('1250.50');
        expect(normalizeNumberText(' 1.5 ', { maxDecimals: 2 })).toBe('1.5');
    });

    test('leaves a dot before three digits unchanged when the field accepts more than two decimals', () => {
        expect(normalizeNumberText('1.250', { maxDecimals: 3 })).toBe('1.250');
        expect(normalizeNumberText('1.250', { maxDecimals: 4 })).toBe('1.250');
    });

    test('reads several thousands separators, also when the field accepts more than two decimals', () => {
        expect(normalizeNumberText('1.250.000', { maxDecimals: 4 })).toBe('1250000');
        expect(normalizeNumberText('1,250,000', { maxDecimals: 4 })).toBe('1250000');
    });
});
