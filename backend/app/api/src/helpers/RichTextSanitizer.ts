import { SimpleError } from '@stamhoofd/common-errors';
import { RichText } from '@stamhoofd/structures';
import type { TranslatedRichText } from '@stamhoofd/structures/TranslatedRichText.js';
import type { RichTextTreeAdapter } from '@stamhoofd/utility/RichTextPolicy.js';
import { copyAllowedRichTextNodes, RichTextPolicy } from '@stamhoofd/utility/RichTextPolicy.js';
import { defaultTreeAdapter, html, parseFragment, serialize } from 'parse5';
import type { DefaultTreeAdapterTypes } from 'parse5';

type Node = DefaultTreeAdapterTypes.Node;

/**
 * A sanitized tree can still change when it is written and parsed again (for example a heading inside a heading).
 * Sanitizing is repeated until the html is stable, at most this many times.
 */
const maxPasses = 5;

const treeAdapter: RichTextTreeAdapter<Node> = {
    getChildren(parent) {
        return 'childNodes' in parent ? parent.childNodes : [];
    },
    getText(node) {
        return defaultTreeAdapter.isTextNode(node) ? node.value : null;
    },
    getTagName(node) {
        if (!defaultTreeAdapter.isElementNode(node) || node.namespaceURI !== html.NS.HTML) {
            return null;
        }
        return node.tagName;
    },
    getAttributes(element) {
        return defaultTreeAdapter.isElementNode(element) ? element.attrs : [];
    },
    appendText(parent, text) {
        if (!('childNodes' in parent)) {
            return;
        }

        // A parser drops one newline right after <pre>, so write it twice to keep it
        const startsPre =
            defaultTreeAdapter.isElementNode(parent) &&
            parent.tagName === 'pre' &&
            parent.childNodes.length === 0;
        defaultTreeAdapter.insertText(
            parent,
            startsPre && text.startsWith('\n') ? '\n' + text : text,
        );
    },
    appendElement(parent, tagName, attributes) {
        const element = defaultTreeAdapter.createElement(tagName, html.NS.HTML, attributes);
        if ('childNodes' in parent) {
            defaultTreeAdapter.appendChild(parent, element);
        }
        return element;
    },
};

function throwIfTooLong(value: string) {
    if (value.length > RichTextPolicy.maxLength) {
        throw new SimpleError({
            code: 'invalid_field',
            message: 'Rich text is too long',
            human: $t('%aNJ'),
            statusCode: 400,
        });
    }
}

/**
 * Parses html like the content of a div without scripting, the same way the frontend parses it.
 *
 * Html can be written so that the parser creates many more nodes than it has tags (it creates the open
 * formatting elements again for every new block). The parser is stopped when it has created
 * RichTextPolicy.maxNodes nodes, so the work stays limited.
 */
function parseLimited(input: string, onNode: () => void) {
    function count<T extends { childNodes: unknown[] }>(parent: T, insert: () => void) {
        const before = parent.childNodes.length;
        insert();
        if (parent.childNodes.length > before) {
            onNode();
        }
    }

    const countingAdapter: typeof defaultTreeAdapter = {
        ...defaultTreeAdapter,
        createElement(tagName, namespaceURI, attrs) {
            onNode();
            return defaultTreeAdapter.createElement(tagName, namespaceURI, attrs);
        },
        createCommentNode(data) {
            onNode();
            return defaultTreeAdapter.createCommentNode(data);
        },
        // The default adapter adds text to the previous text node when there is one
        insertText(parentNode, text) {
            count(parentNode, () => defaultTreeAdapter.insertText(parentNode, text));
        },
        insertTextBefore(parentNode, text, referenceNode) {
            count(parentNode, () =>
                defaultTreeAdapter.insertTextBefore(parentNode, text, referenceNode),
            );
        },
    };

    const context = defaultTreeAdapter.createElement('div', html.NS.HTML, []);
    return parseFragment(context, input, { scriptingEnabled: false, treeAdapter: countingAdapter });
}

function sanitizeOnce(input: string): string {
    throwIfTooLong(input);

    let nodes = 0;
    const parsed = parseLimited(input, () => {
        nodes++;
        if (nodes > RichTextPolicy.maxNodes) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Rich text has too many elements',
                human: $t('%aJu'),
                statusCode: 400,
            });
        }
    });

    const cleaned = parseFragment('');
    copyAllowedRichTextNodes<Node>(treeAdapter, parsed, cleaned);

    const result = serialize(cleaned);
    throwIfTooLong(result);
    return result;
}

/**
 * The number of nodes the parser creates for this html, at most RichTextPolicy.maxNodes + 1. 0 when the html is too long to parse.
 */
export function countParsedNodes(input: string): number {
    if (input.length > RichTextPolicy.maxLength) {
        return 0;
    }

    let nodes = 0;
    try {
        parseLimited(input, () => {
            nodes++;
            if (nodes > RichTextPolicy.maxNodes) {
                throw new Error('Too many nodes');
            }
        });
    } catch {
        // Stopped at the limit
    }
    return nodes;
}

/**
 * Removes everything from RichText html that is not in the RichTextPolicy allowlist.
 *
 * Html that only uses allowed elements, attributes and values (what the editor writes with its own
 * controls) is returned unchanged. Sanitizing the result again returns the same html.
 *
 * Throws when the html is longer than RichTextPolicy.maxLength or parses into more than
 * RichTextPolicy.maxNodes nodes. Both limits apply to every pass.
 */
export function sanitizeRichTextHtml(input: string): string {
    if (input === '') {
        return '';
    }

    let result = sanitizeOnce(input);
    for (let pass = 1; pass < maxPasses; pass++) {
        const next = sanitizeOnce(result);
        if (next === result) {
            break;
        }
        result = next;
    }
    return result;
}

/**
 * Sanitizes the html of a RichText in place. The text is left untouched, only its length is checked.
 */
export function sanitizeRichText(richText: RichText) {
    throwIfTooLong(richText.text);

    const cleaned = sanitizeRichTextHtml(richText.html);
    if (cleaned !== richText.html) {
        richText.html = cleaned;
    }
}

/**
 * Sanitizes every language of a TranslatedRichText in place.
 */
export function sanitizeTranslatedRichText(value: TranslatedRichText) {
    if (value.translations instanceof RichText) {
        sanitizeRichText(value.translations);
        return;
    }
    for (const richText of Object.values(value.translations)) {
        sanitizeRichText(richText);
    }
}
