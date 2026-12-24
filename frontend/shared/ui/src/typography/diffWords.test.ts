import { expect, test } from 'vitest';
import { diffWords } from './diffWords.ts';

test.each([
    ['equal texts', 'Demostraat 12', 'Demostraat 12', 'Demostraat 12', 'Demostraat 12'],
    ['a changed word in the middle', 'Demostraat 12 Gent', 'Demostraat 14 Gent', 'Demostraat [12] Gent', 'Demostraat [14] Gent'],
    ['words that are next to each other', 'Ruimtereis', 'De nieuwe Ruimtereis', 'Ruimtereis', '[De nieuwe] Ruimtereis'],
    ['repeated words', 'reis reis', 'reis', 'reis [reis]', 'reis'],
    ['an empty text', '', 'Ruimtereis VZW', '', '[Ruimtereis VZW]'],
])('%s', (_, before, after, expectedBefore, expectedAfter) => {
    const format = (parts: { text: string; changed: boolean }[]) => parts.map(p => p.changed ? `[${p.text}]` : p.text).join(' ');
    const parts = diffWords(before, after);
    expect(format(parts.before)).toBe(expectedBefore);
    expect(format(parts.after)).toBe(expectedAfter);
});
