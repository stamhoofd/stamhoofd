/* eslint-disable vue/one-component-per-file */
import { Platform, PlatformConfig, RichText } from '@stamhoofd/structures';
import { TranslatedRichText } from '@stamhoofd/structures/TranslatedRichText.js';
import { RichTextPolicy } from '@stamhoofd/utility/RichTextPolicy.js';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { defineComponent, nextTick, ref } from 'vue';
import PlatformFooter from '../auth/PlatformFooter.vue';
import { buildRichTextSanitizerConfig, renderRichTextHtml, RichTextHtmlDirective } from './RichTextHtmlDirective';

type SetHTML = (this: Element, html: string, options?: unknown) => void;

const editorHtml = '<h2>Titel</h2>'
    + '<p class="warning-box">Opgelet</p>'
    + '<p><strong>vet</strong> <em>schuin</em> <u>onderlijnd</u> <s>doorstreept</s> <code>code</code><br>regel 2</p>'
    + '<ul><li><p>Een</p></li></ul><ol start="3"><li><p>Drie</p></li></ol>'
    + '<blockquote><p>Citaat</p></blockquote><hr>'
    + '<pre><code class="language-js">const a = 1;</code></pre>'
    + '<p><a target="_blank" rel="noopener noreferrer nofollow" href="https://www.stamhoofd.be/?a=1&amp;b=2">link</a></p>';

const maliciousHtml = '<p onclick="window.__xss = true" style="position:fixed" id="app" class="st-view">Welkom</p>'
    + '<img src="x" onerror="window.__xss = true">'
    + '<script>window.__xss = true</' + 'script>'
    + '<svg onload="window.__xss = true"><circle r="1"/></svg>'
    + '<math><mi xlink:href="javascript:window.__xss = true">x</mi></math>'
    + '<iframe srcdoc="<script>parent.__xss = true</script>"></iframe>'
    + '<form action="https://example.com"><input name="attributes"><input name="childNodes"><input name="localName"><button>ok</button></form>'
    + '<meta http-equiv="refresh" content="0;url=https://example.com">'
    + '<base href="https://example.com/"><link rel="stylesheet" href="https://example.com/x.css">'
    + '<style>body { display: none }</style>'
    + '<object data="x"></object><embed src="x">'
    + '<div><span data-x="1">in een div</span></div>'
    + '<p><a href="javascript:window.__xss = true" target="_top">js</a>'
    + '<a href=" jav&#9;ascript:window.__xss = true">js2</a>'
    + '<a href="data:text/html,x">data</a>'
    + '<a href="https://example.com" target="_blank">ok</a></p>'
    + '<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>';

// Keep equal to the list in RichTextSanitizer.test.ts: the backend stores the same html
const sameAsBackend: [string, string][] = [
    ['<col><p>x</p>', '<p>x</p>'],
    ['<td>cel</td><p>x</p>', 'cel<p>x</p>'],
    ['<div>een</div><div>twee</div>', 'een<br>twee'],
    ['<div>een</div>\n<div>twee</div>', 'een\n<br>twee'],
    ['tekst<div>blok</div>meer', 'tekst<br>blok<br>meer'],
    ['<div><p>a</p></div><div><p>b</p></div>', '<p>a</p><p>b</p>'],
    ['<table><tr><td>a</td><td>b</td></tr><tr><td>c</td></tr></table>', 'a<br>b<br>c'],
    ['<p>a <del>b</del> <ins>c</ins> <strike>d</strike> <abbr title="x">e</abbr> <label>f</label></p>', '<p>a b c d e f</p>'],
    ['<address>straat</address><figure><figcaption>foto</figcaption></figure>', 'straat<br>foto'],
    ['<dl><dt>term</dt><dd>uitleg</dd></dl>', 'term<br>uitleg'],
    ['<details><summary>titel</summary>inhoud</details>', 'titel<br>inhoud'],
    ['<ul><li><div>een</div><div>twee</div></li></ul>', '<ul><li>een<br>twee</li></ul>'],
    ['<p>a<span>b</span><b class="x">c</b><i style="color:red">d</i></p>', '<p>ab<b>c</b><i>d</i></p>'],
    ['<onbekend-element onclick="alert(1)">tekst</onbekend-element><p>x</p>', '<p>x</p>'],
    ['<svg><p>x</p></svg>y', '<p>x</p>y'],
    ['<div>a<br></div><div>b</div>', 'a<br>b'],
    ['<p>a</p><img src="x" alt="tekst"><video>geen video</video><button>knop</button><p>b</p>', '<p>a</p><p>b</p>'],
];

const allowedTags = Object.keys(RichTextPolicy.elements);

function expectOnlyAllowedContent(root: Element) {
    for (const element of Array.from(root.querySelectorAll('*'))) {
        expect(allowedTags).toContain(element.localName);
        for (const attribute of Array.from(element.attributes)) {
            expect(RichTextPolicy.elements[element.localName]).toContain(attribute.name);
        }
    }
    for (const link of Array.from(root.querySelectorAll('a[href]'))) {
        expect(link.getAttribute('href')).toMatch(/^(https?|mailto|tel):/);
    }
    expect(root.innerHTML).not.toContain('<!--');
}

const TestView = defineComponent({
    directives: { richTextHtml: RichTextHtmlDirective },
    props: { html: { type: String, default: '' } },
    template: '<div class="style-wysiwyg gray" data-testid="box" v-rich-text-html="html" />',
});

const originalSetHTML = Object.getOwnPropertyDescriptor(Element.prototype, 'setHTML');
const hasSanitizerApi = !!originalSetHTML;

function stubSetHTML(value: SetHTML | undefined) {
    if (value === undefined) {
        delete (Element.prototype as { setHTML?: SetHTML }).setHTML;
        return;
    }
    Object.defineProperty(Element.prototype, 'setHTML', { value, configurable: true, writable: true });
}

const modes: [string, () => void][] = [
    ['without the Sanitizer API', () => stubSetHTML(undefined)],
    ['with a setHTML that throws', () => stubSetHTML(() => {
        throw new TypeError('Invalid configuration');
    })],
    // Worst case: a setHTML that does not sanitize at all
    ['with a setHTML that does not sanitize', () => stubSetHTML(function (this: Element, html: string) {
        const container = document.implementation.createHTMLDocument('').createElement('div');
        // eslint-disable-next-line no-unsanitized/property -- Parsed in a document without scripting, to test the worst case.
        container.innerHTML = html;
        this.replaceChildren(...Array.from(container.childNodes));
    })],
];
if (hasSanitizerApi) {
    modes.push(['with the Sanitizer API of this browser', () => {}]);
}

describe('RichTextHtmlDirective', () => {
    beforeEach(() => {
        (window as { __xss?: boolean }).__xss = false;
    });

    afterEach(() => {
        if (originalSetHTML) {
            Object.defineProperty(Element.prototype, 'setHTML', originalSetHTML);
        } else {
            stubSetHTML(undefined);
        }
        vi.restoreAllMocks();
    });

    describe.each(modes)('%s', (_, setup) => {
        beforeEach(() => {
            vi.spyOn(console, 'warn').mockImplementation(() => {});
            setup();
        });

        test('keeps html written by the editor', () => {
            const screen = render(TestView, { props: { html: editorHtml } });
            const box = screen.getByTestId('box').element();

            expect(box.innerHTML).toBe(editorHtml);
            expect(box.className).toBe('style-wysiwyg gray');
        });

        test('removes everything that is not allowed', async () => {
            const screen = render(TestView, { props: { html: maliciousHtml } });
            const box = screen.getByTestId('box').element();

            expectOnlyAllowedContent(box);
            expect(box.innerHTML).toBe(
                '<p>Welkom</p>in een div'
                + '<p>jsjs2data<a href="https://example.com" target="_blank" rel="noopener noreferrer">ok</a></p>',
            );

            // Give handlers the time to run if they were inserted
            await new Promise(resolve => setTimeout(resolve, 50));
            expect((window as { __xss?: boolean }).__xss).toBe(false);
        });

        test('renders again when the value changes', async () => {
            const html = ref('<p>Eerste</p>');
            const Parent = defineComponent({
                components: { TestView },
                setup: () => ({ html }),
                template: '<TestView :html="html" />',
            });
            const screen = render(Parent);
            const box = screen.getByTestId('box').element();
            expect(box.innerHTML).toBe('<p>Eerste</p>');

            html.value = '<p>Tweede</p><img src="x" onerror="window.__xss = true">';
            await nextTick();
            expect(box.innerHTML).toBe('<p>Tweede</p>');

            html.value = '';
            await nextTick();
            expect(box.innerHTML).toBe('');
        });

        test.each([
            '<img name="body"><p>visible</p>',
            '<img name="body"><img name="body"><p>visible</p>',
            '<form name="body"></form><form name="body"></form><p>visible</p>',
            '<img name="childNodes"><img id="implementation"><img name="createElement"><p>visible</p>',
        ])('renders the rest of %s', (html) => {
            const box = document.createElement('div');
            renderRichTextHtml(box, html);
            expect(box.innerHTML).toBe('<p>visible</p>');
        });

        test.each(sameAsBackend)('renders %s like the backend stores it', (input, expected) => {
            const box = document.createElement('div');
            renderRichTextHtml(box, input);
            expect(box.innerHTML).toBe(expected);

            renderRichTextHtml(box, expected);
            expect(box.innerHTML).toBe(expected);
        });

        test('renders the first nodes of html with too many nodes', () => {
            const box = document.createElement('div');
            expect(() => renderRichTextHtml(box, '<p>x</p>'.repeat(30_000))).not.toThrow();

            // Every paragraph is an element and a text
            expect(box.querySelectorAll('p').length).toBe(RichTextPolicy.maxNodes / 2);
            expect(box.querySelectorAll('*').length).toBe(RichTextPolicy.maxNodes / 2);
        });

        test('limits the nodes of html that grows while it is parsed', () => {
            let html = '';
            // 300 tags parse into about 45 000 elements
            for (let index = 0; index < 300; index++) {
                html += `<b a${index}><p>`;
            }

            const box = document.createElement('div');
            expect(() => renderRichTextHtml(box, html + 'x')).not.toThrow();
            const elements = Array.from(box.querySelectorAll('*'));
            expect(elements.length).toBeGreaterThan(0);
            expect(elements.length).toBeLessThanOrEqual(RichTextPolicy.maxNodes);
            expect(elements.every(element => ['b', 'p'].includes(element.localName) && element.attributes.length === 0)).toBe(true);
        });

        test('does not render deeply nested content', () => {
            const box = document.createElement('div');
            renderRichTextHtml(box, '<blockquote>'.repeat(300) + '<p>diep</p>');

            expect(box.querySelectorAll('blockquote').length).toBeLessThanOrEqual(RichTextPolicy.maxDepth + 1);
            expect(box.textContent).toBe('');
        });
    });

    test('does not read the body of a parsed document, which html can replace in WebKit', () => {
        stubSetHTML(undefined);
        // What WebKit returns for <img name="body"><img name="body">
        vi.spyOn(Document.prototype, 'body', 'get').mockReturnValue(
            document.getElementsByName('body') as unknown as HTMLElement,
        );

        const box = document.createElement('div');
        expect(() => renderRichTextHtml(box, '<img name="body"><img name="body"><p>visible</p>')).not.toThrow();
        expect(box.innerHTML).toBe('<p>visible</p>');
    });

    test('renders nothing when sanitizing fails', () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.spyOn(document.implementation, 'createHTMLDocument').mockImplementation(() => {
            throw new Error('Not available');
        });

        const box = document.createElement('div');
        box.textContent = 'oud';
        expect(() => renderRichTextHtml(box, '<p>nieuw</p><img src="x" onerror="window.__xss = true">')).not.toThrow();
        expect(box.innerHTML).toBe('');
    });

    // Chromium has the Sanitizer API: without this check its tests above would be skipped unnoticed
    test.runIf(navigator.userAgent.includes('Chrome/'))('the test browser has the Sanitizer API', () => {
        expect(hasSanitizerApi).toBe(true);
    });

    test('uses setHTML with the allowlist when the browser supports it', () => {
        const setHTML = vi.fn<SetHTML>(function (this: Element) {
            this.replaceChildren(document.createElement('p'));
        });
        stubSetHTML(setHTML);

        const box = document.createElement('div');
        renderRichTextHtml(box, '<p>Hallo</p>');

        expect(setHTML).toHaveBeenCalledWith('<p>Hallo</p>', { sanitizer: buildRichTextSanitizerConfig() });
        expect(box.innerHTML).toBe('<p></p>');
    });

    test.runIf(hasSanitizerApi)('the browser only keeps listed elements and attributes', () => {
        const element = document.createElement('div');
        const setHTML = originalSetHTML!.value as SetHTML;
        setHTML.call(element, maliciousHtml + '<onbekend-element>tekst</onbekend-element>', { sanitizer: buildRichTextSanitizerConfig() });

        const listed = [...allowedTags, ...RichTextPolicy.blockContainers, ...RichTextPolicy.inlineContainers];
        const names = Array.from(element.querySelectorAll('*'), e => e.localName);
        expect(names).toContain('div');
        expect(names.filter(name => !listed.includes(name))).toEqual([]);
        expect(element.querySelector('[onclick], [style], [id], [data-x]')).toBeNull();
        expect(element.textContent).not.toContain('tekst');
    });

    test.runIf(hasSanitizerApi)('the browser accepts the sanitizer configuration', () => {
        const warn = vi.spyOn(console, 'warn');
        const box = document.createElement('div');
        renderRichTextHtml(box, editorHtml);

        expect(warn).not.toHaveBeenCalled();
        expect(box.innerHTML).toBe(editorHtml);
    });

    test('a view that shows rich text does not render disallowed html', () => {
        const context = {
            platform: Platform.create({
                config: PlatformConfig.create({
                    footerText: TranslatedRichText.create(RichText.create({ html: maliciousHtml })),
                }),
            }),
            user: null,
        };
        const screen = render(PlatformFooter, {
            global: {
                provide: { $context: context },
                config: {
                    globalProperties: {
                        $t: (globalThis as any).$t,
                        $isNative: false,
                    } as any,
                },
            },
        });

        const footer = screen.container.querySelector('aside.style-wysiwyg')!;
        expect(footer.textContent).toContain('Welkom');
        expectOnlyAllowedContent(footer);
    });
});
