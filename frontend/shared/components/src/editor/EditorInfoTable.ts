import type { JSONContent } from '@tiptap/core';
import { mergeAttributes, Node } from '@tiptap/core';

export interface InfoTableRow {
    label: string;
    value: string;
    /** Smaller gray text below the value. */
    description?: string;
}

/**
 * Rows with a label and a value in a frame, such as when and where an event is. Filled in by the app: a user can
 * remove it, but not edit its text. EmailStyler adds the styles for email.
 */
export const InfoTable = Node.create({
    name: 'infoTable',
    group: 'block',
    atom: true,
    selectable: true,
    draggable: true,

    addAttributes() {
        return {
            rows: {
                default: [],
                parseHTML: (element: HTMLElement) => [...element.querySelectorAll('tr')].map((row): InfoTableRow => {
                    const text = (selector: string) => row.querySelector(selector)?.textContent ?? '';
                    const description = text('.info-description');
                    return { label: text('.info-label'), value: text('.info-value'), ...(description ? { description } : {}) };
                }),
                renderHTML: () => ({}),
            },
        };
    },

    parseHTML() {
        return [{ tag: 'table[data-type="infoTable"]' }];
    },

    renderHTML({ node, HTMLAttributes }) {
        return ['table', mergeAttributes(HTMLAttributes, { 'data-type': 'infoTable', 'class': 'info-table', 'width': '100%', 'cellspacing': '0', 'cellpadding': '0' }),
            ['tbody', ...(node.attrs.rows as InfoTableRow[]).map(row => ['tr',
                ['td', { class: 'info-label' }, row.label],
                ['td', {},
                    ['div', { class: 'info-value' }, row.value],
                    ...(row.description ? [['div', { class: 'info-description' }, row.description]] : []),
                ],
            ])],
        ];
    },
});

export function createInfoTable(rows: InfoTableRow[]): JSONContent {
    return { type: 'infoTable', attrs: { rows } };
}
