import { expect, test } from 'vitest';
import { hexToHsv, hsvToHex, parseHexColor } from './hexColor.ts';

test.each([
    ['#0053FF', '#0053ff'],
    [' 0053ff ', '#0053ff'],
    ['#abc', '#aabbcc'],
    ['#abcd', null],
    ['blauw', null],
    ['', null],
])('reads %s as %s', (text, hex) => {
    expect(parseHexColor(text)).toBe(hex);
});

test.each(['#000000', '#ffffff', '#808080', '#ff0000', '#00ff00', '#0053ff', '#7c4dff', '#e64398', '#a3541f', '#010203'])('%s stays the same as hue, saturation and brightness', (hex) => {
    expect(hsvToHex(hexToHsv(hex))).toBe(hex);
});
