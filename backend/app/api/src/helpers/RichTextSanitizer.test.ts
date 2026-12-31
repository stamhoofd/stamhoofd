import { RichText } from '@stamhoofd/structures';
import { TranslatedRichText } from '@stamhoofd/structures/TranslatedRichText.js';
import { Language } from '@stamhoofd/types/Language';
import { RichTextPolicy, sanitizeRichTextUrl } from '@stamhoofd/utility/RichTextPolicy.js';
import { STExpect } from '@stamhoofd/test-utils';
import {
    countParsedNodes,
    sanitizeRichText,
    sanitizeRichTextHtml,
    sanitizeTranslatedRichText,
} from './RichTextSanitizer.js';
import { defaultTreeAdapter, parseFragment } from 'parse5';
import type { DefaultTreeAdapterTypes } from 'parse5';

function findElements(
    parent: DefaultTreeAdapterTypes.ParentNode,
): DefaultTreeAdapterTypes.Element[] {
    const elements: DefaultTreeAdapterTypes.Element[] = [];
    for (const node of parent.childNodes) {
        if (defaultTreeAdapter.isElementNode(node)) {
            elements.push(node, ...findElements(node));
        }
    }
    return elements;
}

function expectOnlyAllowedContent(result: string) {
    for (const element of findElements(parseFragment(result))) {
        expect(Object.keys(RichTextPolicy.elements)).toContain(element.tagName);
        expect(element.namespaceURI).toBe('http://www.w3.org/1999/xhtml');
        for (const attribute of element.attrs) {
            expect(RichTextPolicy.elements[element.tagName]).toContain(attribute.name);
            if (attribute.name === 'href') {
                expect(sanitizeRichTextUrl(attribute.value)).toBe(attribute.value);
            }
        }
    }
}

describe('RichTextSanitizer', () => {
    describe('editor output is unchanged', () => {
        // One fixture per node and mark of the WYSIWYGTextInput editor (TipTap StarterKit + WarningBox)
        const fixtures: [string, string][] = [
            ['paragraph', '<p>Hallo wereld</p>'],
            ['empty paragraph', '<p></p>'],
            ['hard break', '<p>Regel 1<br>Regel 2</p>'],
            ['headings', '<h2>Titel</h2><h3>Subtitel</h3>'],
            [
                'bold, italic, underline, strike',
                '<p><strong>vet</strong> <em>schuin</em> <u>onderlijnd</u> <s>doorstreept</s></p>',
            ],
            ['nested marks', '<p><strong><em><u>alles</u></em></strong></p>'],
            ['inline code', '<p><code>code</code></p>'],
            ['code block', '<pre><code>regel 1\nregel 2</code></pre>'],
            [
                'code block with language',
                '<pre><code class="language-js">const a = 1;</code></pre>',
            ],
            ['blockquote', '<blockquote><p>Citaat</p></blockquote>'],
            ['horizontal rule', '<p>Boven</p><hr><p>Onder</p>'],
            [
                'bullet list',
                '<ul><li><p>Een</p></li><li><p>Twee</p><ul><li><p>Genest</p></li></ul></li></ul>',
            ],
            ['ordered list', '<ol><li><p>Een</p></li><li><p>Twee</p></li></ol>'],
            [
                'ordered list with start and type',
                '<ol start="3" type="a"><li><p>Drie</p></li></ol>',
            ],
            [
                'link',
                '<p><a target="_blank" rel="noopener noreferrer nofollow" href="https://www.stamhoofd.be/docs?a=1&amp;b=2">Stamhoofd</a></p>',
            ],
            [
                'mailto link',
                '<p><a target="_blank" rel="noopener noreferrer nofollow" href="mailto:hallo@voorbeeld.be">Mail ons</a></p>',
            ],
            [
                'tel link',
                '<p><a target="_blank" rel="noopener noreferrer nofollow" href="tel:+3212345678">Bel ons</a></p>',
            ],
            ['warning box', '<p class="warning-box">Opgelet</p>'],
            ['info box', '<p class="info-box">Ter info</p>'],
            ['escaped text', '<p>1 &lt; 2 &amp; 3 &gt; 2 "quotes" &nbsp;é…</p>'],
            ['plain text without tags', 'Gewone tekst'],
        ];

        test.each(fixtures)('%s', (_, html) => {
            expect(sanitizeRichTextHtml(html)).toBe(html);
        });

        test('sanitizing twice gives the same result', () => {
            const html = fixtures.map((f) => f[1]).join('');
            expect(sanitizeRichTextHtml(sanitizeRichTextHtml(html))).toBe(html);
        });

        test('blank lines at the start of a pre are kept', () => {
            const html = '<pre>\n\ncode</pre>';
            expect(sanitizeRichTextHtml(html)).toBe(html);
        });
    });

    describe('links', () => {
        test('adds rel to links that open in a new tab', () => {
            expect(
                sanitizeRichTextHtml('<a href="https://example.com" target="_blank">x</a>'),
            ).toBe('<a href="https://example.com" target="_blank" rel="noopener noreferrer">x</a>');
            expect(
                sanitizeRichTextHtml(
                    '<a href="https://example.com" target="_blank" rel="nofollow opener">x</a>',
                ),
            ).toBe(
                '<a href="https://example.com" target="_blank" rel="nofollow noopener noreferrer">x</a>',
            );
        });

        test('only keeps the _blank target', () => {
            expect(sanitizeRichTextHtml('<a href="https://example.com" target="_top">x</a>')).toBe(
                '<a href="https://example.com">x</a>',
            );
        });

        test.each([
            'javascript:alert(1)',
            'JaVaScRiPt:alert(1)',
            '  javascript:alert(1)',
            '&#106;avascript:alert(1)',
            '&#x6A;avascript:alert(1)',
            'javascript&colon;alert(1)',
            'java&#9;script:alert(1)',
            'java&NewLine;script:alert(1)',
            'jav\tascript:alert(1)',
            'jav\nascript:alert(1)',
            '&#1;javascript:alert(1)',
            'data:text/html,<script>alert(1)</script>',
            'vbscript:msgbox(1)',
            'blob:https://example.com/id',
            'file:///etc/passwd',
            'ftp://example.com/bestand',
            'callto:+3212345678',
            '/relative',
            '#deel',
            '?pagina=2',
            '//example.com',
            'example.com',
            'www.example.com',
            '',
        ])('only keeps the text of a link to %j', (href) => {
            expect(sanitizeRichTextHtml(`<p><a href="${href}">klik</a></p>`)).toBe('<p>klik</p>');
        });

        test('keeps the allowed content of a link without an allowed address', () => {
            expect(sanitizeRichTextHtml('<p><a href="#x"><strong>a</strong></a></p>')).toBe(
                '<p><strong>a</strong></p>',
            );
            expect(
                sanitizeRichTextHtml('<p><a href="#x"><img src="x" onerror="alert(1)">a</a></p>'),
            ).toBe('<p>a</p>');
            expect(sanitizeRichTextHtml('<div>a</div><a href="#x">b</a>')).toBe('a<br>b');
        });

        test('accepts sms links', () => {
            const html = '<a href="sms:+32470123456">x</a>';
            expect(sanitizeRichTextHtml(html)).toBe(html);
        });

        test('keeps the title of a link as text, limited in length', () => {
            const html =
                '<a href="https://example.com" title="Meer &lt;b&gt;info&lt;/b&gt; &quot;hier&quot;">x</a>';
            expect(sanitizeRichTextHtml(html)).toBe(html);

            expect(
                sanitizeRichTextHtml(
                    `<a href="https://example.com" title="${'a'.repeat(500)}">x</a>`,
                ),
            ).toBe(`<a href="https://example.com" title="${'a'.repeat(200)}">x</a>`);
        });

        test('removes the class and other values of pasted links', () => {
            expect(
                sanitizeRichTextHtml(
                    '<a class="button" rel="external" target="_self" href="https://example.com">x</a>',
                ),
            ).toBe('<a href="https://example.com">x</a>');
        });

        test('accepts allowed schemes in any case', () => {
            expect(sanitizeRichTextHtml('<a href="HTTPS://example.com">x</a>')).toBe(
                '<a href="HTTPS://example.com">x</a>',
            );
        });

        test('removes tabs and newlines from allowed urls', () => {
            expect(sanitizeRichTextHtml('<a href=" ht\ttps://exa\nmple.com ">x</a>')).toBe(
                '<a href="https://example.com">x</a>',
            );
        });
    });

    describe('disallowed content is removed', () => {
        const payloads: [string, string, string][] = [
            ['script', '<p>a</p><script>alert(1)</script>', '<p>a</p>'],
            ['script in an allowed element', '<p>a<script>alert(1)</script>b</p>', '<p>ab</p>'],
            ['img with onerror', '<p>a</p><img src="x" onerror="alert(1)">', '<p>a</p>'],
            [
                'event handlers on allowed elements',
                '<p onclick="alert(1)" onmouseover="alert(1)">a</p>',
                '<p>a</p>',
            ],
            [
                'iframe',
                '<iframe src="https://example.com"></iframe><iframe srcdoc="<script>alert(1)</script>"></iframe>',
                '',
            ],
            [
                'form and inputs',
                '<form action="https://example.com"><input name="password"><button>ok</button><textarea>x</textarea><select><option>a</option></select></form>',
                '',
            ],
            [
                'meta refresh',
                '<meta http-equiv="refresh" content="0;url=https://example.com"><p>a</p>',
                '<p>a</p>',
            ],
            [
                'link',
                '<link rel="stylesheet" href="https://example.com/x.css"><p>a</p>',
                '<p>a</p>',
            ],
            ['style element', '<style>body{display:none}</style><p>a</p>', '<p>a</p>'],
            ['svg with onload', '<svg onload="alert(1)"><circle r="1"/></svg><p>a</p>', '<p>a</p>'],
            ['svg script', '<svg><script>alert(1)</script></svg><p>a</p>', '<p>a</p>'],
            ['base', '<base href="https://example.com/"><p>a</p>', '<p>a</p>'],
            ['object and embed', '<object data="x"></object><embed src="x"><p>a</p>', '<p>a</p>'],
            [
                'style attribute',
                '<p style="position:fixed;top:0;left:0;width:100%;height:100%">a</p>',
                '<p>a</p>',
            ],
            [
                'id and unknown classes',
                '<p id="app" class="st-view warning-box">a</p><p class="button primary">b</p>',
                '<p>a</p><p>b</p>',
            ],
            [
                'class on other elements',
                '<h2 class="warning-box">a</h2><a class="button" href="https://example.com">b</a>',
                '<h2>a</h2><a href="https://example.com">b</a>',
            ],
            ['data attributes', '<p data-foo="bar">a</p>', '<p>a</p>'],
            [
                'comments',
                '<p>a<!-- comment --></p><!--[if IE]><script>alert(1)</script><![endif]-->',
                '<p>a</p>',
            ],
            [
                'images, audio and video',
                '<img src="https://example.com/a.png"><video src="x"></video><audio src="x"></audio><p>a</p>',
                '<p>a</p>',
            ],
            ['template', '<template><script>alert(1)</script></template><p>a</p>', '<p>a</p>'],
            [
                'uppercase tags and attributes',
                '<SCRIPT>alert(1)</SCRIPT><P ONCLICK="alert(1)">a</P>',
                '<p>a</p>',
            ],
        ];

        test.each(payloads)('%s', (_, input, expected) => {
            expect(sanitizeRichTextHtml(input)).toBe(expected);
        });

        test('sanitizing twice gives the same result', () => {
            for (const [, input] of payloads) {
                const result = sanitizeRichTextHtml(input);
                expect(sanitizeRichTextHtml(result)).toBe(result);
            }
        });

        test('unwraps containers but keeps their content', () => {
            expect(
                sanitizeRichTextHtml(
                    '<div class="x"><span style="color:red"><b>vet</b> tekst</span><p>a</p></div>',
                ),
            ).toBe('<b>vet</b> tekst<p>a</p>');
        });
    });

    describe('mutation XSS payloads', () => {
        const payloads: string[] = [
            '<noscript><p title="</noscript><img src=x onerror=alert(1)>">',
            '<math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;/mglyph&gt;&lt;img src=1 onerror=alert(1)&gt;">',
            '<math><mi xlink:href="javascript:alert(1)">x</mi></math>',
            '<svg></p><style><a id="</style><img src=1 onerror=alert(1)>">',
            '<form><math><mtext></form><form><mglyph><style></math><img src onerror=alert(1)>',
            '<p><a href="https://example.com"><a href="javascript:alert(1)">x</a></a></p>',
            '<a href="https://example.com" href="javascript:alert(1)">x</a>',
            '<p title="<img src=x onerror=alert(1)>">a</p>',
            '<listing>&lt;img src=x onerror=alert(1)&gt;</listing>',
            '<xmp><img src=x onerror=alert(1)></xmp>',
            '<plaintext><img src=x onerror=alert(1)>',
            '<title><img src=x onerror=alert(1)></title>',
            '<textarea></textarea><img src=x onerror=alert(1)>',
            '<select><template><img src=x onerror=alert(1)></template></select>',
            '<table><td><img src=x onerror=alert(1)></td></table>',
            '<b><p><i></b><img src=x onerror=alert(1)></i></p>',
            '<p>a</p><script>alert(1)</script' + ' ',
            '<<script>script>alert(1)<</script>/script>',
            '<img src=x onerror=alert(1)//',
            '<p>' + '<div>'.repeat(5000) + '<img src=x onerror=alert(1)>',
        ];

        test.each(payloads)('%s', (payload) => {
            const result = sanitizeRichTextHtml(payload);

            // The result is stable when it is parsed and written again
            expect(sanitizeRichTextHtml(result)).toBe(result);

            expectOnlyAllowedContent(result);
        });

        test('text that looks like html stays escaped text', () => {
            expect(sanitizeRichTextHtml('<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>')).toBe(
                '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>',
            );
        });
    });

    describe('elements that are not allowed', () => {
        // Keep equal to the list in RichTextHtmlDirective.test.ts: the frontend renders the same html
        const sameInFrontend: [string, string][] = [
            ['<col><p>x</p>', '<p>x</p>'],
            ['<td>cel</td><p>x</p>', 'cel<p>x</p>'],
            ['<div>een</div><div>twee</div>', 'een<br>twee'],
            ['<div>een</div>\n<div>twee</div>', 'een\n<br>twee'],
            ['tekst<div>blok</div>meer', 'tekst<br>blok<br>meer'],
            ['<div><p>a</p></div><div><p>b</p></div>', '<p>a</p><p>b</p>'],
            ['<table><tr><td>a</td><td>b</td></tr><tr><td>c</td></tr></table>', 'a<br>b<br>c'],
            [
                '<p>a <del>b</del> <ins>c</ins> <strike>d</strike> <abbr title="x">e</abbr> <label>f</label></p>',
                '<p>a b c d e f</p>',
            ],
            [
                '<address>straat</address><figure><figcaption>foto</figcaption></figure>',
                'straat<br>foto',
            ],
            ['<dl><dt>term</dt><dd>uitleg</dd></dl>', 'term<br>uitleg'],
            ['<details><summary>titel</summary>inhoud</details>', 'titel<br>inhoud'],
            ['<ul><li><div>een</div><div>twee</div></li></ul>', '<ul><li>een<br>twee</li></ul>'],
            [
                '<p>a<span>b</span><b class="x">c</b><i style="color:red">d</i></p>',
                '<p>ab<b>c</b><i>d</i></p>',
            ],
            ['<onbekend-element onclick="alert(1)">tekst</onbekend-element><p>x</p>', '<p>x</p>'],
            ['<svg><p>x</p></svg>y', '<p>x</p>y'],
            ['<div>a<br></div><div>b</div>', 'a<br>b'],
            [
                '<p>a</p><img src="x" alt="tekst"><video>geen video</video><button>knop</button><p>b</p>',
                '<p>a</p><p>b</p>',
            ],
        ];

        test.each(sameInFrontend)('%s', (input, expected) => {
            expect(sanitizeRichTextHtml(input)).toBe(expected);
            expect(sanitizeRichTextHtml(expected)).toBe(expected);
        });

        // In none of the lists of RichTextPolicy
        const notListed = [
            'script',
            'style',
            'template',
            'noscript',
            'noembed',
            'noframes',
            'xmp',
            'plaintext',
            'listing',
            'title',
            'head',
            'iframe',
            'frame',
            'frameset',
            'object',
            'embed',
            'applet',
            'portal',
            'fencedframe',
            'meta',
            'link',
            'base',
            'img',
            'picture',
            'audio',
            'video',
            'source',
            'track',
            'canvas',
            'map',
            'area',
            'form',
            'input',
            'button',
            'select',
            'option',
            'optgroup',
            'datalist',
            'textarea',
            'output',
            'progress',
            'meter',
            'dialog',
            'marquee',
            'custom-tag',
        ];

        // Elements without content, or that the parser ignores inside a body
        const withoutContent = [
            'embed',
            'meta',
            'link',
            'base',
            'img',
            'source',
            'track',
            'area',
            'input',
            'head',
            'frame',
            'frameset',
        ];

        test.each(notListed)('removes <%s> with its content', (tagName) => {
            const result = sanitizeRichTextHtml(`<p>a</p><${tagName}>weg</${tagName}><p>b</p>`);
            if (!withoutContent.includes(tagName)) {
                expect(result).not.toContain('weg');
            }
            expect(result).not.toContain('<' + tagName);
            expectOnlyAllowedContent(result);
        });

        test('never keeps attributes or raw text of removed elements', () => {
            const result = sanitizeRichTextHtml(
                '<div onclick="alert(1)" style="position:fixed"><span onmouseover="alert(1)"><font color="red" onload="alert(1)">a</font></span></div>' +
                    '<template><p>in template</p></template>' +
                    '<svg><foreignObject><p>in svg</p></foreignObject><desc><b>desc</b></desc></svg>' +
                    '<math><annotation-xml encoding="text/html"><p>in math</p></annotation-xml></math>',
            );
            expect(result).toBe('a');
        });
    });

    describe('sanitizing again gives the same result', () => {
        test.each([
            ['<h1><div><h1>x</h1></div></h1>', '<h1></h1><h1>x</h1>'],
            ['<p>a<div><p>b</p></div>c</p>', '<p>a</p><p>b</p>c<p></p>'],
            [
                '<a href="https://example.com">a<div><a href="https://example.com/2">b</a></div></a>',
                null,
            ],
            ['<ul><li>a<div><li>b</li></div></li></ul>', null],
            ['<pre><div><pre>\n\nx</pre></div></pre>', null],
            ['<p><table><tr><td><p>a</td></tr></table>', null],
            ['<h2><span><h3><span><h4>x', null],
            ['<strong><p><em><div><strong><p>x', null],
        ])('%s', (input, expected) => {
            const result = sanitizeRichTextHtml(input);
            if (expected !== null) {
                expect(result).toBe(expected);
            }
            expect(sanitizeRichTextHtml(result)).toBe(result);
            expectOnlyAllowedContent(result);
        });
    });

    describe('limits', () => {
        // Every <p> makes the parser create all open <b> elements again: the tree grows with the square of the input
        function growingPayload(count: number) {
            let html = '';
            for (let index = 0; index < count; index++) {
                html += `<b a${index}><p>`;
            }
            return html + 'x';
        }

        test.each([1000, 3000, 5000])(
            'refuses html of %i tags that parses into too many nodes',
            (count) => {
                const html = growingPayload(count);
                expect(html.length).toBeLessThan(RichTextPolicy.maxLength);
                expect(() => sanitizeRichTextHtml(html)).toThrow(
                    STExpect.simpleError({
                        code: 'invalid_field',
                        message: 'Rich text has too many elements',
                    }),
                );
            },
        );

        test('stops parsing at the node limit', () => {
            const created = countParsedNodes(growingPayload(5000));
            expect(created).toBeLessThanOrEqual(RichTextPolicy.maxNodes + 1);
        });

        test('refuses html that is too long before parsing it', () => {
            const html = '<p>' + 'a'.repeat(RichTextPolicy.maxLength) + '</p>';
            expect(() => sanitizeRichTextHtml(html)).toThrow(
                STExpect.simpleError({ code: 'invalid_field', message: 'Rich text is too long' }),
            );
            expect(countParsedNodes(html)).toBe(0);
        });

        test('refuses html that becomes too long when it is written again', () => {
            const html = '<p>' + '&'.repeat(RichTextPolicy.maxLength / 2) + '</p>';
            expect(() => sanitizeRichTextHtml(html)).toThrow(
                STExpect.simpleError({ code: 'invalid_field', message: 'Rich text is too long' }),
            );
        });

        test('refuses a text that is too long', () => {
            const richText = RichText.create({
                html: '<p>a</p>',
                text: 'a'.repeat(RichTextPolicy.maxLength + 1),
            });
            expect(() => sanitizeRichText(richText)).toThrow(
                STExpect.simpleError({ code: 'invalid_field', message: 'Rich text is too long' }),
            );
        });

        test('accepts a long policy of 30 pages', () => {
            // A page: a title, 5 paragraphs of about 500 characters with some formatting, and a list
            const paragraph =
                '<p>' +
                'Wij verwerken je gegevens <strong>zorgvuldig</strong> en enkel voor de werking van onze vereniging. '.repeat(
                    5,
                ) +
                '<a target="_blank" rel="noopener noreferrer nofollow" href="https://www.stamhoofd.be/privacy">Lees meer</a></p>';
            const list =
                '<ul>' + '<li><p>Naam, adres en geboortedatum</p></li>'.repeat(8) + '</ul>';
            const page = '<h2>Artikel</h2>' + paragraph.repeat(5) + list;
            const html = page.repeat(30);

            expect(html.length).toBeGreaterThan(90_000);
            expect(countParsedNodes(html)).toBeLessThan(RichTextPolicy.maxNodes / 4);
            expect(sanitizeRichTextHtml(html)).toBe(html);
        });
    });

    describe('sanitizeRichText', () => {
        test('cleans the html and keeps the text', () => {
            const richText = RichText.create({
                html: '<p>Hallo</p><img src="x" onerror="alert(1)">',
                text: 'Hallo',
            });
            sanitizeRichText(richText);
            expect(richText.html).toBe('<p>Hallo</p>');
            expect(richText.text).toBe('Hallo');
        });
    });

    describe('sanitizeTranslatedRichText', () => {
        const unsafe = (text: string) =>
            RichText.create({ html: `<p>${text}</p><img src="x" onerror="alert(1)">`, text });

        test('cleans an untranslated value', () => {
            const value = TranslatedRichText.create(unsafe('Hallo'));
            sanitizeTranslatedRichText(value);
            expect(value.html).toBe('<p>Hallo</p>');
        });

        test('cleans every language, not only the one of the request', () => {
            const value = TranslatedRichText.create({
                [Language.Dutch]: unsafe('Hallo'),
                [Language.French]: unsafe('Bonjour'),
                [Language.English]: unsafe('Hello'),
            });
            sanitizeTranslatedRichText(value);
            expect(value.getIfExists(Language.Dutch)?.html).toBe('<p>Hallo</p>');
            expect(value.getIfExists(Language.French)?.html).toBe('<p>Bonjour</p>');
            expect(value.getIfExists(Language.English)?.html).toBe('<p>Hello</p>');
        });

        test('limits the length of every language', () => {
            const value = TranslatedRichText.create({
                [Language.Dutch]: RichText.create({ html: '<p>Hallo</p>', text: 'Hallo' }),
                [Language.French]: RichText.create({
                    html: `<p>${'a'.repeat(RichTextPolicy.maxLength)}</p>`,
                    text: 'a',
                }),
            });
            expect(() => sanitizeTranslatedRichText(value)).toThrow('Rich text is too long');
        });
    });
});
