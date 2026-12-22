import { sanitizeRichTextAttributes, sanitizeRichTextUrl } from './RichTextPolicy.js';

describe('RichTextPolicy', () => {
    describe('sanitizeRichTextUrl', () => {
        test.each([
            ['https://example.com/a?b=1#c', 'https://example.com/a?b=1#c'],
            ['http://example.com', 'http://example.com'],
            ['HTTPS://example.com', 'HTTPS://example.com'],
            ['mailto:hallo@voorbeeld.be', 'mailto:hallo@voorbeeld.be'],
            ['tel:+3212345678', 'tel:+3212345678'],
            ['sms:+32470123456', 'sms:+32470123456'],
            [' \u0001https://exa\tmple.com\n ', 'https://example.com'],
        ])('keeps %j', (url, expected) => {
            expect(sanitizeRichTextUrl(url)).toBe(expected);
        });

        test.each([
            'javascript:alert(1)',
            'JAVASCRIPT:alert(1)',
            ' java\tscr\nipt:alert(1)',
            '\u0000javascript:alert(1)',
            'data:text/html,x',
            'vbscript:x',
            'ftp://example.com',
            'callto:+3212345678',
            '#deel',
            'www.example.com',
            '/relative',
            '//example.com',
            'example.com',
            '',
            ':',
        ])('rejects %j', (url) => {
            expect(sanitizeRichTextUrl(url)).toBeNull();
        });
    });

    describe('sanitizeRichTextAttributes', () => {
        test('removes attributes that are not allowed for the element', () => {
            expect(
                sanitizeRichTextAttributes('p', [
                    { name: 'class', value: 'info-box' },
                    { name: 'style', value: 'position: fixed' },
                    { name: 'onclick', value: 'alert(1)' },
                    { name: 'href', value: 'https://example.com' },
                ]),
            ).toEqual([{ name: 'class', value: 'info-box' }]);
            expect(
                sanitizeRichTextAttributes('h2', [{ name: 'class', value: 'info-box' }]),
            ).toEqual([]);
            expect(
                sanitizeRichTextAttributes('script', [
                    { name: 'src', value: 'https://example.com' },
                ]),
            ).toEqual([]);
        });

        test('only keeps known values', () => {
            expect(
                sanitizeRichTextAttributes('p', [{ name: 'class', value: 'info-box button' }]),
            ).toEqual([]);
            expect(
                sanitizeRichTextAttributes('code', [{ name: 'class', value: 'language-c++' }]),
            ).toEqual([{ name: 'class', value: 'language-c++' }]);
            expect(
                sanitizeRichTextAttributes('code', [
                    { name: 'class', value: 'language-js button' },
                ]),
            ).toEqual([]);
            expect(
                sanitizeRichTextAttributes('ol', [
                    { name: 'start', value: '3' },
                    { name: 'type', value: 'x' },
                ]),
            ).toEqual([{ name: 'start', value: '3' }]);
            expect(sanitizeRichTextAttributes('a', [{ name: 'target', value: '_self' }])).toEqual(
                [],
            );
        });

        test('keeps the title of a link, limited in length', () => {
            expect(
                sanitizeRichTextAttributes('a', [{ name: 'title', value: 'Meer <info>' }]),
            ).toEqual([{ name: 'title', value: 'Meer <info>' }]);
            expect(
                sanitizeRichTextAttributes('a', [{ name: 'title', value: 'a'.repeat(500) }]),
            ).toEqual([{ name: 'title', value: 'a'.repeat(200) }]);
            expect(sanitizeRichTextAttributes('p', [{ name: 'title', value: 'x' }])).toEqual([]);
        });

        test('links in a new tab always get noopener and noreferrer', () => {
            expect(
                sanitizeRichTextAttributes('a', [
                    { name: 'href', value: 'https://example.com' },
                    { name: 'target', value: '_blank' },
                ]),
            ).toEqual([
                { name: 'href', value: 'https://example.com' },
                { name: 'target', value: '_blank' },
                { name: 'rel', value: 'noopener noreferrer' },
            ]);

            expect(
                sanitizeRichTextAttributes('a', [
                    { name: 'rel', value: 'opener nofollow' },
                    { name: 'target', value: '_blank' },
                ]),
            ).toEqual([
                { name: 'rel', value: 'nofollow noopener noreferrer' },
                { name: 'target', value: '_blank' },
            ]);
        });
    });
});
