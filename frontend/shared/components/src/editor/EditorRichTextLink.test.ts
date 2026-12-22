import { sanitizeRichTextAttributes } from '@stamhoofd/utility/RichTextPolicy.js';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { afterEach, describe, expect, test } from 'vitest';
import { isAllowedRichTextLinkInput, RichTextLink } from './EditorRichTextLink';

describe('EditorRichTextLink', () => {
    let editor: Editor | null = null;

    function getHTML(content: string) {
        editor = new Editor({
            content,
            extensions: [StarterKit.configure({ link: false }), RichTextLink],
        });
        return editor.getHTML();
    }

    afterEach(() => {
        editor?.destroy();
        editor = null;
    });

    test.each([
        'https://www.stamhoofd.be/docs?a=1&amp;b=2',
        'http://example.com',
        'mailto:hallo@voorbeeld.be',
        'tel:+3212345678',
        'sms:+32470123456',
    ])('keeps a link to %s', (href) => {
        const html = `<p><a target="_blank" rel="noopener noreferrer nofollow" href="${href}">link</a></p>`;
        expect(getHTML(html)).toBe(html);
    });

    test.each([
        '/shop',
        '#deel',
        '?pagina=2',
        'www.x.be',
        '//x.be',
        'ftp://x.be/bestand',
        'callto:+3212345678',
        'javascript:alert(1)',
        'data:text/html,x',
    ])('does not keep a link to %s', (href) => {
        expect(getHTML(`<p>voor <a href="${href}">tekst</a> na</p>`)).toBe('<p>voor tekst na</p>');
    });

    test('replaces the target, rel and class of a pasted link and keeps its title', () => {
        expect(
            getHTML('<p><a class="button" rel="external" target="_self" title="Meer info" href="https://example.com">link</a></p>'),
        ).toBe('<p><a target="_blank" rel="noopener noreferrer nofollow" href="https://example.com" title="Meer info">link</a></p>');
    });

    test('limits the length of a title', () => {
        const html = getHTML(`<p><a title="${'a'.repeat(500)}" href="https://example.com">link</a></p>`);
        expect(html).toContain(`title="${'a'.repeat(200)}"`);
        expect(html).not.toContain('a'.repeat(201));
    });

    test('writes links that the RichTextPolicy keeps unchanged', () => {
        const html = getHTML(
            '<p><a href=" HTTPS://example.com/a b ">een</a> <a class="x" rel="external" target="_top" title="t" href="mailto:hallo@voorbeeld.be">twee</a> <a href="/weg">drie</a></p>',
        );
        const container = document.implementation.createHTMLDocument('').createElement('div');
        // eslint-disable-next-line no-unsanitized/property -- Editor output, parsed in a document without scripting.
        container.innerHTML = html;

        const links = Array.from(container.querySelectorAll('a'));
        expect(links).toHaveLength(2);
        for (const link of links) {
            const attributes = Array.from(link.attributes).map(a => ({ name: a.name, value: a.value }));
            expect(sanitizeRichTextAttributes('a', attributes)).toEqual(attributes);
        }
    });

    test('the link command refuses urls that are not allowed', () => {
        getHTML('<p>tekst</p>');
        editor!.commands.selectAll();

        expect(editor!.commands.setLink({ href: 'javascript:alert(1)' })).toBe(false);
        expect(editor!.commands.setLink({ href: 'ftp://x.be' })).toBe(false);
        expect(editor!.getHTML()).toBe('<p>tekst</p>');

        expect(editor!.commands.setLink({ href: 'https://example.com' })).toBe(true);
        expect(editor!.getHTML()).toBe('<p><a target="_blank" rel="noopener noreferrer nofollow" href="https://example.com">tekst</a></p>');
    });

    test.each(['ftp://x.be/file', 'file:///etc/passwd', 'javascript:alert(1)'])('pasting %s over selected text does not create a link', (url) => {
        getHTML('<p>tekst</p>');
        editor!.commands.selectAll();
        editor!.view.pasteText(url);

        expect(editor!.getHTML()).not.toContain('<a');
    });

    test('pasting an allowed url over selected text creates a link', () => {
        getHTML('<p>tekst</p>');
        editor!.commands.selectAll();
        editor!.view.pasteText('https://www.stamhoofd.be/docs');

        expect(editor!.getHTML()).toBe('<p><a target="_blank" rel="noopener noreferrer nofollow" href="https://www.stamhoofd.be/docs">tekst</a></p>');
    });

    test('a link without a url does not break the editor', () => {
        getHTML('<p>tekst</p>');
        editor!.commands.selectAll();

        expect(() => editor!.commands.toggleLink()).not.toThrow();
        expect(() => editor!.commands.setMark('link')).not.toThrow();
        expect(() => editor!.getHTML()).not.toThrow();
        expect(isAllowedRichTextLinkInput(null)).toBe(true);
        expect(isAllowedRichTextLinkInput(undefined)).toBe(true);
        expect(isAllowedRichTextLinkInput('')).toBe(true);
    });

    test('a colon in the path or query is not a scheme', () => {
        expect(isAllowedRichTextLinkInput('www.stamhoofd.be/a:b')).toBe(true);
        expect(isAllowedRichTextLinkInput('stamhoofd.be/?t=10:30')).toBe(true);
        expect(isAllowedRichTextLinkInput('stamhoofd.be#deel:1')).toBe(true);
        expect(isAllowedRichTextLinkInput('javascript:alert(1)//x')).toBe(false);
        expect(isAllowedRichTextLinkInput('ftp://x.be/a:b')).toBe(false);
    });

    test.each(['www.stamhoofd.be/a:b', 'stamhoofd.be/?t=10:30'])('typing %s creates a link', (text) => {
        getHTML('<p></p>');
        editor!.commands.focus();
        // Typed like a user: the editor links the word when a space follows
        editor!.commands.insertContent(text);
        editor!.view.dispatch(editor!.state.tr.insertText(' '));

        expect(editor!.getHTML()).toContain(`href="http://${text.replaceAll('&', '&amp;')}"`);
    });

    test('typed text without a scheme can still become a link', () => {
        expect(isAllowedRichTextLinkInput('www.stamhoofd.be')).toBe(true);
        expect(isAllowedRichTextLinkInput('hallo@voorbeeld.be')).toBe(true);
        expect(isAllowedRichTextLinkInput('https://www.stamhoofd.be')).toBe(true);
        expect(isAllowedRichTextLinkInput('ftp://x.be')).toBe(false);
        expect(isAllowedRichTextLinkInput('javascript:alert(1)')).toBe(false);
    });
});
