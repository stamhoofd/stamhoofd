import { describe, expect, it } from 'vitest';

import { RichText } from './RichText.js';

describe('RichText.fromText', () => {
    it('wraps every line in a paragraph', () => {
        const richText = RichText.fromText('Eerste regel\n\nDerde regel');
        expect(richText.text).toBe('Eerste regel\n\nDerde regel');
        expect(richText.html).toBe('<p>Eerste regel</p><p></p><p>Derde regel</p>');
    });

    it('escapes HTML', () => {
        expect(RichText.fromText('<b>a & b</b>').html).toBe('<p>&lt;b&gt;a &amp; b&lt;/b&gt;</p>');
    });

    it('keeps an empty text as one empty paragraph', () => {
        expect(RichText.fromText('').html).toBe('<p></p>');
    });
});
