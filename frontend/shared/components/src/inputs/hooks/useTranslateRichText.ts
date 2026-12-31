import { LanguageHelper } from '@stamhoofd/structures';
import { TranslateRequest } from '@stamhoofd/structures/endpoints/TranslateRequest.js';
import type { RichText } from '@stamhoofd/structures';
import { TranslatedRichTextPatch } from '@stamhoofd/structures/TranslatedRichText.js';
import type { TranslatedRichText } from '@stamhoofd/structures/TranslatedRichText.js';
import type { TipTapDocument } from '@stamhoofd/structures/endpoints/TranslateRequest.js';
import type { Language } from '@stamhoofd/types/Language';
import type { JSONContent } from '@tiptap/vue-3';
import type { Ref } from 'vue';
import { onBeforeUnmount, ref } from 'vue';

import { useTranslator } from '#hooks/useTranslator.ts';
import { CenteredMessage } from '../../overlays/CenteredMessage';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { RichTextEditorOptions } from '../../editor/richTextEditor';
import { richTextFromJSON, richTextToJSON } from '../../editor/richTextEditor';
import { getTranslationSourceLanguage, getTranslationTargetLanguages, hasContent } from './getTranslationSourceLanguage';

function getText(node: JSONContent): string {
    return (node.text ?? '') + (node.content ?? []).map(child => getText(child)).join('');
}

function isBlankParagraph(node: JSONContent) {
    return node.type === 'paragraph' && !getText(node).trim();
}

function getLinks(node: JSONContent): string[] {
    const marks = (node.content ?? []).flatMap(child => child.marks ?? []);
    return [...new Set(marks.filter(mark => mark.type === 'link').map(mark => String(mark.attrs?.href)))].sort();
}

/**
 * The blocks and links of a document without its text, to notice an answer that dropped or changed a part.
 * Blank paragraphs don't count: an answer can have other whitespace.
 */
function getLayout(node: JSONContent): unknown[] {
    const blocks = (node.content ?? []).filter(child => child.type !== 'text' && child.type !== 'hardBreak' && !isBlankParagraph(child));
    return [node.type, node.attrs?.level, node.attrs?.type, getLinks(node), ...blocks.map(block => getLayout(block))];
}

function hasSameLayout(a: JSONContent, b: JSONContent) {
    return JSON.stringify(getLayout(a)) === JSON.stringify(getLayout(b));
}

/**
 * Translates one language of a TranslatedRichText into every other available language with AI,
 * the same way as the automatic translation of an email.
 */
export function useTranslateRichText(model: Ref<TranslatedRichText>, options: RichTextEditorOptions = {}) {
    const translate = useTranslator();
    const translating = ref(false);

    /**
     * Compares what the editor shows, because it rewrites older html and adds an empty paragraph at the end
     * as soon as the user clicks in it. That is not a change by the user.
     */
    function hasSameContent(a: RichText | null, b: RichText | null) {
        const getContent = (text: RichText | null) => {
            const content = text ? [...richTextToJSON(text, options).content ?? []] : [];
            while (content.length > 0 && isBlankParagraph(content.at(-1)!)) {
                content.pop();
            }
            return JSON.stringify(content);
        };
        return a?.html === b?.html || getContent(a) === getContent(b);
    }

    let unmounted = false;

    onBeforeUnmount(() => {
        unmounted = true;
    });

    async function translateToOtherLanguages() {
        if (translating.value) {
            return;
        }
        translating.value = true;
        try {
            await run();
        } finally {
            translating.value = false;
        }
    }

    async function run() {
        const value = model.value;
        const source = getTranslationSourceLanguage(value);
        if (source === null) {
            return;
        }

        const targetLanguages = getTranslationTargetLanguages(source);
        if (targetLanguages.length === 0) {
            return;
        }

        const existing = targetLanguages.filter(language => hasContent(value, language));
        if (existing.length > 0 && !await CenteredMessage.confirm({
            title: $t('%Znj'),
            description: $t('%Znz', { languages: existing.map(language => LanguageHelper.getName(language)).join(', ') }),
            confirmText: $t('%ko'),
            destructive: true,
        })) {
            return;
        }

        const sourceDocument = richTextToJSON(value.getIfExists(source)!, options);
        const inputs = new Map([['body', sourceDocument as TipTapDocument]]);

        const toast = new Toast($t('%Znw'), 'spinner').setHide(null).setWithOffset().show();
        try {
            const response = await translate(TranslateRequest.create({
                inputs,
                sourceLanguage: source,
                targetLanguages,
            }));

            if (unmounted) {
                // The model can't be changed anymore
                new Toast($t('De automatische vertaling is niet toegepast, omdat het tekstveld niet meer open stond.'), 'info').setWithOffset().show();
                return;
            }

            // The user can keep editing while the translation is running
            const current = model.value;
            const changes: { [key in Language]?: RichText } = {};
            const failed: Language[] = [];
            const edited: Language[] = [];
            for (const language of current.languages.includes(source) ? targetLanguages : []) {
                if (value.languages.includes(language) && !current.languages.includes(language)) {
                    // Removed in the meantime
                    continue;
                }
                if (!hasSameContent(current.getIfExists(language), value.getIfExists(language))) {
                    edited.push(language);
                    continue;
                }
                const translation = richTextFromJSON(response.translations.get(language)?.get('body'), options);
                if (!translation || translation.isEmpty || !hasSameLayout(richTextToJSON(translation, options), sourceDocument)) {
                    failed.push(language);
                    continue;
                }
                changes[language] = translation;
            }

            const translated = targetLanguages.filter(language => changes[language]);
            if (translated.length > 0) {
                model.value = current.patch(new TranslatedRichTextPatch(changes));
                Toast.success($t('%Znk', { languages: translated.map(language => LanguageHelper.getName(language)).join(', ') })).setWithOffset().show();
            }
            if (failed.length > 0) {
                Toast.error($t('Het vertalen naar {languages} is mislukt. Probeer het opnieuw.', { languages: failed.map(language => LanguageHelper.getName(language)).join(', ') })).setWithOffset().show();
            }
            if (edited.length > 0) {
                new Toast($t('De vertaling naar {languages} is niet toegepast, omdat je die tekst intussen gewijzigd hebt.', { languages: edited.map(language => LanguageHelper.getName(language)).join(', ') }), 'info').setWithOffset().show();
            } else if (translated.length === 0 && failed.length === 0) {
                new Toast($t('De automatische vertaling is niet toegepast, omdat je de talen intussen gewijzigd hebt.'), 'info').setWithOffset().show();
            }
            if (translated.length > 0 && !hasSameContent(current.getIfExists(source), value.getIfExists(source))) {
                new Toast($t('Je hebt de tekst gewijzigd tijdens het vertalen. Kijk na of de vertaling nog klopt.'), 'info').setWithOffset().show();
            }
        } catch (e) {
            Toast.fromError(e).setWithOffset().show();
        } finally {
            toast.hide();
        }
    }

    return { translating, translateToOtherLanguages };
}
