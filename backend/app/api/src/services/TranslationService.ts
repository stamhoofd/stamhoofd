import { logs } from '@opentelemetry/api';
import { reportException, SimpleError } from '@stamhoofd/common-errors';
import type {
    TipTapDocument,
    TranslatableValue,
} from '@stamhoofd/structures/endpoints/TranslateRequest.js';
import { isTipTapDocument } from '@stamhoofd/structures/endpoints/TranslateRequest.js';
import { Language } from '@stamhoofd/types/Language';
import OpenAI from 'openai';

const logger = logs.getLogger('@stamhoofd/backend');

export const TRANSLATION_MODEL = 'gpt-6.3-astra';

const LANGUAGE_NAMES: Record<Language, string> = {
    [Language.Dutch]: 'Dutch',
    [Language.English]: 'English',
    [Language.French]: 'French',
};

export type TranslationRequest = {
    inputs: Map<string, TranslatableValue>;
    sourceLanguage: Language | null;
    targetLanguages: Language[];
    context: string | null;
};

type ModelOutput = {
    translations?: Record<string, unknown>;
};

export class TranslationService {
    static get isConfigured(): boolean {
        return !!STAMHOOFD.OPENAI_API_KEY;
    }

    private static createClient(): OpenAI {
        const apiKey = STAMHOOFD.OPENAI_API_KEY;
        if (!apiKey) {
            throw new SimpleError({
                code: 'translation_not_configured',
                message: 'OpenAI is not configured',
                human: $t('%Znd'),
            });
        }
        return new OpenAI({ apiKey });
    }

    /**
     * Translates all inputs into every target language. Each language is a separate model call, so
     * one failing language fails the whole request.
     */
    static async translate(
        request: TranslationRequest,
    ): Promise<Map<Language, Map<string, TranslatableValue>>> {
        const client = this.createClient();
        const uniqueLanguages = [...new Set(request.targetLanguages)];

        const results = await Promise.all(
            uniqueLanguages.map(async (language) => {
                const translations = await this.translateToLanguage(client, request, language);
                return [language, translations] as const;
            }),
        );

        return new Map(results);
    }

    private static async translateToLanguage(
        client: OpenAI,
        request: TranslationRequest,
        targetLanguage: Language,
    ): Promise<Map<string, TranslatableValue>> {
        const inputs = Object.fromEntries(request.inputs);

        let response: OpenAI.Responses.Response;
        try {
            response = await client.responses.create({
                model: TRANSLATION_MODEL,
                store: false,
                text: { format: { type: 'json_object' } },
                // Not in `instructions`: json_object requires the word "JSON" in the input messages
                input: [
                    { role: 'system', content: this.buildSystemPrompt(request, targetLanguage) },
                    {
                        role: 'user',
                        content: JSON.stringify({
                            targetLanguage: LANGUAGE_NAMES[targetLanguage],
                            inputs,
                        }),
                    },
                ],
            });
        } catch (e) {
            void reportException({
                error: e,
                boundary: 'backend.translation.request',
                logger,
                body: 'OpenAI translation request failed',
            });
            throw new SimpleError({
                code: 'translation_failed',
                message: 'Translation request to OpenAI failed',
                human: $t('%Znh'),
            });
        }

        if (response.status !== 'completed') {
            throw this.invalidOutputError(`OpenAI translation status: ${response.status}`);
        }
        const parsed = this.parseOutput(response.output_text);

        const result = new Map<string, TranslatableValue>();
        for (const [key, original] of request.inputs) {
            result.set(key, this.validateTranslation(key, original, parsed.translations?.[key]));
        }
        return result;
    }

    private static buildSystemPrompt(
        request: TranslationRequest,
        targetLanguage: Language,
    ): string {
        const lines = [
            `You are a professional translator. Translate the values of the "inputs" object in the user message into ${LANGUAGE_NAMES[targetLanguage]}.`,
            request.sourceLanguage
                ? `The inputs are written in ${LANGUAGE_NAMES[request.sourceLanguage]}.`
                : 'Detect the source language of the inputs.',
            'The inputs belong together (e.g. a name and a description of the same item): use them as context for each other, keep terminology consistent across them.',
            'Input values are either plain strings or TipTap/ProseMirror JSON documents.',
            '- Plain strings: return the translated string. Keep placeholders like {{name}} or {firstName} exactly as they are.',
            '- TipTap documents: return a document with exactly the same structure, node types, attrs and marks. Only translate the "text" property of text nodes. Never add, remove or reorder nodes, and never translate attrs such as ids, hrefs or smart variable names.',
            // Filled in by the app, so users can't translate it themselves
            '- Exception: in the "rows" attr of an "infoTable" node, translate the "label", "value" and "description" of every row. Keep names and addresses.',
            'Preserve the tone and formatting of the original. Do not add explanations.',
            'Respond with a JSON object of the form {"translations": {...}} where "translations" has exactly the same keys as "inputs", each mapped to its translated value.',
        ];

        if (request.context) {
            lines.push('', 'Additional requirements from the user:', request.context);
        }

        return lines.join('\n');
    }

    private static parseOutput(content: string | null | undefined): ModelOutput {
        if (!content) {
            throw this.invalidOutputError('OpenAI returned an empty response');
        }
        try {
            const parsed = JSON.parse(content) as unknown;
            if (typeof parsed !== 'object' || parsed === null) {
                throw new Error('not an object');
            }
            return parsed as ModelOutput;
        } catch {
            throw this.invalidOutputError('OpenAI returned invalid JSON');
        }
    }

    private static validateTranslation(
        key: string,
        original: TranslatableValue,
        translated: unknown,
    ): TranslatableValue {
        if (typeof original === 'string') {
            if (typeof translated !== 'string' || (original.trim() && !translated.trim())) {
                throw this.invalidOutputError(`Missing or invalid translation for "${key}"`);
            }
            return translated;
        }

        if (!isTipTapDocument(translated) || translated.type !== original.type) {
            throw this.invalidOutputError(`Missing or invalid document translation for "${key}"`);
        }

        const document = this.removeEmptyTexts(translated);
        if (this.getText(original).trim() && !this.getText(document).trim()) {
            throw this.invalidOutputError(`Empty document translation for "${key}"`);
        }
        // An email could be sent without a visible unsubscribe link when a button gets lost
        if (this.countButtonsWithText(document) < this.countButtonsWithText(original)) {
            throw this.invalidOutputError(
                `Missing text of a button in the translation for "${key}"`,
            );
        }
        return document;
    }

    private static getChildren(node: TipTapDocument): TipTapDocument[] {
        return Array.isArray(node.content) ? node.content.filter((c) => isTipTapDocument(c)) : [];
    }

    private static getText(node: TipTapDocument): string {
        const text = typeof node.text === 'string' ? node.text : '';
        return (
            text +
            this.getChildren(node)
                .map((child) => this.getText(child))
                .join('')
        );
    }

    private static countButtonsWithText(node: TipTapDocument): number {
        const isButton = node.type.startsWith('smartButton') && !!this.getText(node).trim();
        return this.getChildren(node).reduce(
            (count, child) => count + this.countButtonsWithText(child),
            isButton ? 1 : 0,
        );
    }

    /**
     * A text can become empty when the target language doesn't need it. The editor can't load a document
     * with an empty text node, and would show nothing at all.
     */
    private static removeEmptyTexts(node: TipTapDocument): TipTapDocument {
        if (!Array.isArray(node.content)) {
            return node;
        }
        const content = (node.content as TipTapDocument[])
            .filter((child) => !(child?.type === 'text' && child.text === ''))
            .map((child) => (isTipTapDocument(child) ? this.removeEmptyTexts(child) : child));
        return { ...node, content };
    }

    private static invalidOutputError(message: string): SimpleError {
        return new SimpleError({
            code: 'translation_invalid_output',
            message,
            human: $t('%Znh'),
        });
    }
}
