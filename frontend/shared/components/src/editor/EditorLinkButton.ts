import type { JSONContent } from '@tiptap/core';
import { Node } from '@tiptap/core';

/** A button with a fixed link, as wide as the text. Users can edit its text. A smart button has a link per recipient instead. */
export const LinkButton = Node.create({
    name: 'linkButton',
    group: 'block',
    content: 'text*',
    marks: '',
    selectable: true,
    draggable: true,

    addAttributes() {
        return {
            href: {
                default: '',
                parseHTML: (element: HTMLElement) => element.querySelector('.button')?.getAttribute('href') ?? '',
                renderHTML: () => ({}),
            },
        };
    },

    parseHTML() {
        return [{ tag: 'div[data-type="linkButton"]', contentElement: '.button' }];
    },

    renderHTML({ node }) {
        // A span in the editor, like a smart button, so a click on it edits the text. EmailStyler makes it a link.
        return ['div', { 'data-type': 'linkButton' }, ['span', { href: node.attrs.href as string, class: 'button primary full-width' }, 0]];
    },
});

export function createLinkButton(text: string, href: string): JSONContent {
    return { type: 'linkButton', attrs: { href }, content: [{ type: 'text', text }] };
}
