import type { RichTextAttribute, RichTextTreeAdapter } from '@stamhoofd/utility/RichTextPolicy.js';
import { copyAllowedRichTextNodes, RichTextPolicy } from '@stamhoofd/utility/RichTextPolicy.js';
import type { ObjectDirective } from 'vue';

const htmlNamespace = 'http://www.w3.org/1999/xhtml';
const svgNamespace = 'http://www.w3.org/2000/svg';
const mathNamespace = 'http://www.w3.org/1998/Math/MathML';

type SetHTML = (this: Element, html: string, options?: { sanitizer?: unknown }) => void;

/**
 * The configuration for the HTML Sanitizer API.
 *
 * The API cannot express 'keep the children of every unknown element', so it only gets the elements that are
 * removed with their content and the allowed attribute names. Next to that, setHTML always removes everything
 * that can run scripts. The allowlist itself is applied by copyAllowedRichTextNodes on the result.
 */
export function buildRichTextSanitizerConfig() {
    const attributes = new Set<string>();
    for (const names of Object.values(RichTextPolicy.elements)) {
        for (const name of names) {
            attributes.add(name);
        }
    }

    return {
        removeElements: [
            ...RichTextPolicy.removedElements,
            { name: 'svg', namespace: svgNamespace },
            { name: 'math', namespace: mathNamespace },
        ],
        attributes: Array.from(attributes),
        comments: false,
        dataAttributes: false,
    };
}

/**
 * Reads a property with the getter of the DOM interface. A form with a child named 'childNodes'
 * returns that child for form.childNodes, the getter of Node does not.
 */
function readProperty<T>(prototype: object, name: string, node: Node): T {
    return Object.getOwnPropertyDescriptor(prototype, name)!.get!.call(node) as T;
}

const treeAdapter: RichTextTreeAdapter<Node> = {
    getChildren(parent) {
        return Array.from(readProperty<NodeListOf<ChildNode>>(Node.prototype, 'childNodes', parent));
    },
    getText(node) {
        if (readProperty<number>(Node.prototype, 'nodeType', node) !== Node.TEXT_NODE) {
            return null;
        }
        return readProperty<string | null>(Node.prototype, 'nodeValue', node) ?? '';
    },
    getTagName(node) {
        if (readProperty<number>(Node.prototype, 'nodeType', node) !== Node.ELEMENT_NODE) {
            return null;
        }
        if (readProperty<string | null>(Element.prototype, 'namespaceURI', node) !== htmlNamespace) {
            return null;
        }
        return readProperty<string>(Element.prototype, 'localName', node);
    },
    getAttributes(element) {
        const attributes = readProperty<NamedNodeMap>(Element.prototype, 'attributes', element);
        const result: RichTextAttribute[] = [];
        for (let index = 0; index < attributes.length; index++) {
            const attribute = attributes.item(index);
            if (attribute) {
                result.push({ name: attribute.name, value: attribute.value });
            }
        }
        return result;
    },
    appendText(parent, text) {
        parent.appendChild(document.createTextNode(text));
    },
    appendElement(parent, tagName, attributes) {
        const element = document.createElement(tagName);
        for (const { name, value } of attributes) {
            element.setAttribute(name, value);
        }
        parent.appendChild(element);
        return element;
    },
};

/**
 * Parses html as the content of a div in a separate document: scripts do not run and nothing is loaded.
 *
 * Browsers with the HTML Sanitizer API parse with setHTML, which never returns anything that can run scripts.
 * Other browsers, or browsers that reject the configuration, parse with innerHTML.
 * The result is never inserted in the page, only copied by copyAllowedRichTextNodes.
 */
function parseInert(html: string): Element {
    const inertDocument = document.implementation.createHTMLDocument('');
    const setHTML = (Element.prototype as { setHTML?: SetHTML }).setHTML;

    if (typeof setHTML === 'function') {
        try {
            const container = inertDocument.createElement('div');
            setHTML.call(container, html, { sanitizer: buildRichTextSanitizerConfig() });
            return container;
        } catch (e) {
            console.warn('RichTextHtmlDirective: setHTML failed, using innerHTML in a separate document', e);
        }
    }

    const container = inertDocument.createElement('div');
    // eslint-disable-next-line no-unsanitized/property -- The container belongs to a document without scripting that is never shown, and only allowed nodes are copied out of it.
    container.innerHTML = html;
    return container;
}

function sanitizeToFragment(html: string): DocumentFragment {
    const fragment = document.createDocumentFragment();
    if (html) {
        copyAllowedRichTextNodes<Node>(treeAdapter, parseInert(html), fragment);
    }
    return fragment;
}

/**
 * Replaces the content of an element with RichText html, limited to the RichTextPolicy allowlist.
 * Renders nothing when sanitizing fails.
 */
export function renderRichTextHtml(element: Element, html: string) {
    let fragment: DocumentFragment | null = null;
    try {
        fragment = sanitizeToFragment(html);
    } catch (e) {
        console.error('RichTextHtmlDirective: could not sanitize html', e);
    }

    if (fragment) {
        element.replaceChildren(fragment);
    } else {
        element.replaceChildren();
    }
}

/**
 * Use instead of v-html to show the html of a RichText: v-rich-text-html="richText.html".
 */
export const RichTextHtmlDirective: ObjectDirective<Element, string | null | undefined> = {
    beforeMount(el, binding) {
        renderRichTextHtml(el, binding.value ?? '');
    },
    updated(el, binding) {
        if (binding.value !== binding.oldValue) {
            renderRichTextHtml(el, binding.value ?? '');
        }
    },
};
