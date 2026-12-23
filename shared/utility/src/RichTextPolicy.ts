/**
 * The allowlist for RichText html (event and webshop descriptions, platform footers and policies).
 *
 * It contains everything the WYSIWYGTextInput editor writes with its own controls, so that html is kept as is.
 * Links are stricter than TipTap's defaults (absolute urls with an allowed scheme only): the editor uses
 * the same rule (see EditorRichTextLink), so it does not write links that are removed here.
 *
 * Shared by the backend sanitizer (on write) and the frontend renderer (on read), so both stay equal.
 */

export type RichTextAttribute = { name: string; value: string };

const linkRelTokens = ['noopener', 'noreferrer', 'nofollow'];
const requiredBlankRelTokens = ['noopener', 'noreferrer'];

export const RichTextPolicy = {
    /**
     * Allowed elements with the attribute names they can keep.
     * Attribute values are checked in sanitizeRichTextAttributes.
     */
    elements: {
        p: ['class'],
        br: [],
        hr: [],
        h1: [],
        h2: [],
        h3: [],
        h4: [],
        h5: [],
        h6: [],
        strong: [],
        em: [],
        // Not written by the editor, kept for older content
        b: [],
        i: [],
        u: [],
        s: [],
        code: ['class'],
        pre: [],
        blockquote: [],
        ul: [],
        ol: ['start', 'type'],
        li: [],
        a: ['href', 'target', 'rel', 'title'],
    } as Record<string, string[]>,

    /**
     * Allowed elements that start on a new line.
     */
    blockElements: [
        'p',
        'hr',
        'h1',
        'h2',
        'h3',
        'h4',
        'h5',
        'h6',
        'pre',
        'blockquote',
        'ul',
        'ol',
        'li',
    ],

    /**
     * Elements that are removed together with their content.
     * Elements outside the html namespace (svg, math) are always removed with their content.
     * Every other element that is not allowed is removed while its children are kept.
     */
    removedElements: [
        // Scripts, styles and content that is not parsed as html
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
        // Elements that load, embed or change how the document resolves urls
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
        // Media
        'img',
        'picture',
        'audio',
        'video',
        'source',
        'track',
        'canvas',
        'map',
        'area',
        // Forms and other controls: their content is no text of the description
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
    ],

    /**
     * Not allowed elements that start on a new line. When they are removed, their content is
     * separated from the surrounding text with a line break.
     */
    blockContainers: [
        'address',
        'article',
        'aside',
        'body',
        'caption',
        'center',
        'dd',
        'details',
        'dir',
        'div',
        'dl',
        'dt',
        'fieldset',
        'figcaption',
        'figure',
        'footer',
        'header',
        'hgroup',
        'html',
        'legend',
        'main',
        'menu',
        'nav',
        'search',
        'section',
        'summary',
        'table',
        'tbody',
        'td',
        'tfoot',
        'th',
        'thead',
        'tr',
    ],

    urlSchemes: ['http', 'https', 'mailto', 'tel', 'sms'],

    paragraphClasses: ['warning-box', 'info-box'],

    maxTitleLength: 200,

    /**
     * Content nested deeper than this is removed.
     */
    maxDepth: 100,

    /**
     * The maximum number of characters of the html (and of the text) the backend accepts.
     * A page of text is about 3 000 characters, so this is more than 60 pages.
     */
    maxLength: 200_000,

    /**
     * The maximum number of nodes (elements and texts) in the parsed html.
     * A long policy of 30 pages has a few thousand nodes. Html can be written so that a parser creates
     * many more nodes than it has tags, so the length alone does not limit the work of sanitizing.
     * The backend refuses html with more nodes, the frontend renders the first nodes.
     */
    maxNodes: 20_000,
};

export function isAllowedRichTextElement(tagName: string): boolean {
    return Object.keys(RichTextPolicy.elements).includes(tagName);
}

/**
 * Returns the url when it is absolute and uses an allowed scheme, null otherwise.
 * Browsers ignore tabs, newlines and surrounding control characters or spaces in urls, so those are removed first.
 */
export function sanitizeRichTextUrl(url: string): string | null {
    let cleaned = '';
    for (const char of url) {
        if (char !== '\t' && char !== '\n' && char !== '\r') {
            cleaned += char;
        }
    }

    let start = 0;
    let end = cleaned.length;
    while (start < end && cleaned.charCodeAt(start) <= 0x20) {
        start++;
    }
    while (end > start && cleaned.charCodeAt(end - 1) <= 0x20) {
        end--;
    }
    cleaned = cleaned.substring(start, end);

    const colon = cleaned.indexOf(':');
    if (colon === -1) {
        return null;
    }

    const scheme = cleaned.substring(0, colon).toLowerCase();
    if (!RichTextPolicy.urlSchemes.includes(scheme)) {
        return null;
    }
    return cleaned;
}

function sanitizeAttributeValue(tagName: string, name: string, value: string): string | null {
    switch (tagName + '.' + name) {
        case 'a.href':
            return sanitizeRichTextUrl(value);
        case 'a.target':
            return value === '_blank' ? value : null;
        case 'a.title':
            return Array.from(value).slice(0, RichTextPolicy.maxTitleLength).join('');
        case 'a.rel': {
            const tokens = value.split(' ').filter((token) => linkRelTokens.includes(token));
            return tokens.length ? tokens.join(' ') : null;
        }
        case 'p.class':
            return RichTextPolicy.paragraphClasses.includes(value) ? value : null;
        case 'code.class':
            return /^language-[\w+#.-]+$/.test(value) ? value : null;
        case 'ol.start':
            return /^-?\d{1,9}$/.test(value) ? value : null;
        case 'ol.type':
            return ['1', 'a', 'A', 'i', 'I'].includes(value) ? value : null;
    }
    return null;
}

/**
 * Returns the attributes an allowed element can keep, in their original order.
 * Links that open in a new tab always get rel="noopener noreferrer".
 */
export function sanitizeRichTextAttributes(
    tagName: string,
    attributes: Iterable<RichTextAttribute>,
): RichTextAttribute[] {
    const allowedNames = isAllowedRichTextElement(tagName) ? RichTextPolicy.elements[tagName] : [];
    const result: RichTextAttribute[] = [];

    for (const { name, value } of attributes) {
        if (!allowedNames.includes(name) || result.some((a) => a.name === name)) {
            continue;
        }
        const cleaned = sanitizeAttributeValue(tagName, name, value);
        if (cleaned !== null) {
            result.push({ name, value: cleaned });
        }
    }

    if (tagName === 'a' && result.some((a) => a.name === 'target')) {
        const rel = result.find((a) => a.name === 'rel');
        if (!rel) {
            result.push({ name: 'rel', value: requiredBlankRelTokens.join(' ') });
        } else {
            const tokens = rel.value.split(' ');
            for (const token of requiredBlankRelTokens) {
                if (!tokens.includes(token)) {
                    tokens.push(token);
                }
            }
            rel.value = tokens.join(' ');
        }
    }

    return result;
}

/**
 * How copyAllowedRichTextNodes reads the parsed html and writes the sanitized tree.
 */
export type RichTextTreeAdapter<N> = {
    getChildren(parent: N): Iterable<N>;
    /**
     * The text of a text node, null for other nodes.
     */
    getText(node: N): string | null;
    /**
     * The lowercase name of an element in the html namespace, null for every other node.
     */
    getTagName(node: N): string | null;
    getAttributes(element: N): Iterable<RichTextAttribute>;
    appendText(parent: N, text: string): void;
    /**
     * Creates a new element, appends it and returns it.
     */
    appendElement(parent: N, tagName: string, attributes: RichTextAttribute[]): N;
};

type InlineState = {
    /**
     * Text or inline elements were written since the last block or line break.
     */
    hasInline: boolean;
    /**
     * A line break is needed before the next text or inline element.
     */
    pendingBreak: boolean;
};

function isBlank(text: string) {
    for (const char of text) {
        if (char !== ' ' && char !== '\t' && char !== '\n' && char !== '\f' && char !== '\r') {
            return false;
        }
    }
    return true;
}

type NodeBudget = { remaining: number };

function copyNodes<N>(
    adapter: RichTextTreeAdapter<N>,
    source: N,
    target: N,
    state: InlineState,
    depth: number,
    budget: NodeBudget,
) {
    if (depth > RichTextPolicy.maxDepth) {
        return;
    }

    function beforeInline() {
        if (state.pendingBreak) {
            adapter.appendElement(target, 'br', []);
        }
        state.pendingBreak = false;
        state.hasInline = true;
    }

    for (const node of adapter.getChildren(source)) {
        if (budget.remaining <= 0) {
            return;
        }
        budget.remaining--;

        const text = adapter.getText(node);
        if (text !== null) {
            if (!isBlank(text)) {
                beforeInline();
            }
            adapter.appendText(target, text);
            continue;
        }

        const tagName = adapter.getTagName(node);
        if (tagName === null || RichTextPolicy.removedElements.includes(tagName)) {
            continue;
        }

        if (isAllowedRichTextElement(tagName)) {
            const attributes = sanitizeRichTextAttributes(tagName, adapter.getAttributes(node));

            if (tagName === 'a' && !attributes.some((a) => a.name === 'href')) {
                // A link without an allowed address would still look like a link: only keep its text
                copyNodes(adapter, node, target, state, depth + 1, budget);
                continue;
            }

            if (tagName === 'br' || RichTextPolicy.blockElements.includes(tagName)) {
                state.pendingBreak = false;
                state.hasInline = false;
            } else {
                beforeInline();
            }

            const element = adapter.appendElement(target, tagName, attributes);
            copyNodes(
                adapter,
                node,
                element,
                { hasInline: false, pendingBreak: false },
                depth + 1,
                budget,
            );
            continue;
        }

        // Not allowed: only the children are kept. The attributes of the element are never read.
        const isBlock = RichTextPolicy.blockContainers.includes(tagName);
        if (isBlock && state.hasInline) {
            state.pendingBreak = true;
        }
        copyNodes(adapter, node, target, state, depth + 1, budget);
        if (isBlock && state.hasInline) {
            state.pendingBreak = true;
        }
    }
}

/**
 * Copies the allowed nodes of a parsed html tree into target, as new nodes.
 * The backend and the frontend both sanitize with this function, each with their own parser.
 *
 * Stops after reading RichTextPolicy.maxNodes nodes of source.
 */
export function copyAllowedRichTextNodes<N>(adapter: RichTextTreeAdapter<N>, source: N, target: N) {
    copyNodes(adapter, source, target, { hasInline: false, pendingBreak: false }, 0, {
        remaining: RichTextPolicy.maxNodes,
    });
}
