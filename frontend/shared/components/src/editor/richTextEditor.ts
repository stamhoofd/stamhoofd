import { RichText } from '@stamhoofd/structures';
import Placeholder from '@tiptap/extension-placeholder';
import Typography from '@tiptap/extension-typography';
import StarterKit from '@tiptap/starter-kit';
import type { Extensions, JSONContent } from '@tiptap/vue-3';
import { Editor, getHTMLFromFragment, getSchema } from '@tiptap/vue-3';

import { RichTextLink } from './EditorRichTextLink';
import { WarningBox } from './EditorWarningBox';

export interface RichTextEditorOptions {
    headingStartLevel?: number;
    placeholder?: string;
}

export function buildRichTextExtensions({ headingStartLevel = 2, placeholder = '' }: RichTextEditorOptions = {}): Extensions {
    return [
        StarterKit.configure({
            heading: {
                levels: [headingStartLevel as any, headingStartLevel + 1 as any],
            },
            link: false,
        }),
        RichTextLink,
        Placeholder.configure({
            placeholder,
        }),
        WarningBox.configure({}),
        Typography.configure({}),
    ];
}

/**
 * What an editor has to load to show this text: older content can have only text
 */
export function getEditorContent(richText: { html: string; text: string }): string {
    if (!richText.html && richText.text) {
        return RichText.fromText(richText.text).html;
    }
    return richText.html;
}

/**
 * The TipTap document of a text
 */
export function richTextToJSON(richText: RichText, options: RichTextEditorOptions = {}): JSONContent {
    const editor = new Editor({ content: getEditorContent(richText), extensions: buildRichTextExtensions(options) });

    try {
        return editor.getJSON();
    } finally {
        editor.destroy();
    }
}

/**
 * Null for a json the editor can't load: TipTap would show an empty editor
 */
function getHTMLFromJSON(json: unknown, extensions: Extensions): string | null {
    try {
        const schema = getSchema(extensions);
        const node = schema.nodeFromJSON(json);
        node.check();
        if (node.type !== schema.topNodeType) {
            return null;
        }
        // The check does not look at attributes, but writing the html throws for a link that is not a string
        return getHTMLFromFragment(node.content, schema);
    } catch {
        return null;
    }
}

/**
 * Derives the html and text of a TipTap document, so a document that was not typed in an editor
 * (e.g. an automatic translation) becomes a complete RichText. Null when it is not a valid document.
 */
export function richTextFromJSON(json: unknown, options: RichTextEditorOptions = {}): RichText | null {
    const extensions = buildRichTextExtensions(options);
    const html = getHTMLFromJSON(json, extensions);
    if (html === null) {
        return null;
    }
    // Loaded as html, because the rules for links and classes are only applied when the editor reads html
    const editor = new Editor({ content: html, extensions });

    try {
        return RichText.create({ html: editor.getHTML(), text: editor.getText() });
    } finally {
        editor.destroy();
    }
}
