import { RichTextPolicy, sanitizeRichTextUrl } from '@stamhoofd/utility/RichTextPolicy.js';
import { Link } from '@tiptap/extension-link';

/**
 * Whether the editor can turn this into a link.
 *
 * TipTap also asks this for text that is typed or pasted, before it adds a scheme (www.stamhoofd.be, an email address),
 * so text without a scheme is accepted. The href attribute of pasted or loaded html is checked in parseHTML.
 * A colon only separates a scheme when it comes before the path, query or fragment.
 */
export function isAllowedRichTextLinkInput(url: string | null | undefined): boolean {
    if (!url) {
        return true;
    }

    const colon = url.indexOf(':');
    const rest = url.search(/[/?#]/);
    if (colon === -1 || (rest !== -1 && rest < colon)) {
        return true;
    }
    return sanitizeRichTextUrl(url) !== null;
}

/**
 * The link mark for RichText editors. It only keeps what the RichTextPolicy allows, so the backend never
 * has to remove a link or its attributes after saving:
 * - a link with a url that is not allowed (relative, or another scheme) is not parsed as a link
 * - target, rel and class of pasted links are replaced by the defaults
 *
 * Known differences that remain for pasted html: the editor keeps an unknown list type (<ol type="disc">)
 * and an unusual code language (<code class="language-a&b">), the backend removes those attributes.
 */
export const RichTextLink = Link.extend({
    addAttributes() {
        const defaults = this.options.HTMLAttributes as { target?: string | null; rel?: string | null };

        return {
            href: {
                default: null,
                parseHTML: (element: HTMLElement) => sanitizeRichTextUrl(element.getAttribute('href') ?? ''),
            },
            target: {
                default: defaults.target ?? null,
                parseHTML: () => defaults.target ?? null,
            },
            rel: {
                default: defaults.rel ?? null,
                parseHTML: () => defaults.rel ?? null,
            },
            class: {
                default: null,
                parseHTML: () => null,
            },
            title: {
                default: null,
                parseHTML: (element: HTMLElement) => {
                    const title = element.getAttribute('title');
                    return title ? Array.from(title).slice(0, RichTextPolicy.maxTitleLength).join('') : null;
                },
            },
        };
    },

    parseHTML() {
        return [
            {
                tag: 'a[href]',
                getAttrs: (element: HTMLElement) => {
                    return sanitizeRichTextUrl(element.getAttribute('href') ?? '') === null ? false : null;
                },
            },
        ];
    },
}).configure({
    openOnClick: false,
    protocols: ['mailto'],
    isAllowedUri: url => isAllowedRichTextLinkInput(url),
    // Also used when a url is pasted over selected text, which does not ask isAllowedUri
    shouldAutoLink: url => Link.options.shouldAutoLink(url) && isAllowedRichTextLinkInput(url),
});
