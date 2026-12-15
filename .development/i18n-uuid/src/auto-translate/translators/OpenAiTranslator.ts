import OpenAI from 'openai';
import type { AutoTranslateOptions } from '../../types/AutoTranslateOptions.js';
import type { Batch } from '../../types/Batch.js';
import { PromiseQueue } from '../PromiseQueue.js';
import type { TranslationManager } from '../TranslationManager.js';
import { Translator } from './Translator.js';

export class OpenAiTranslator extends Translator {
    protected readonly maxBatchLength = 5000;
    protected readonly queue = new PromiseQueue<Batch<any>>(2, 60 * 1000 / 45); // 500 requests per minute
    protected readonly openai: OpenAI | undefined;

    constructor(manager: TranslationManager, options: AutoTranslateOptions) {
        super(manager, options);

        this.openai = options.fake ? undefined : new OpenAI({ apiKey: options.apiKey });
    }

    protected async generateResponse(prompt: string): Promise<string> {
        const result = await this.openai!.responses.create({
            model: 'gpt-6.3-astra',
            store: true,
            input: prompt,
            text: {
                format: {
                    type: 'json_schema',
                    name: 'translations',
                    strict: true,
                    schema: {
                        type: 'object',
                        properties: {
                            translations: {
                                type: 'array',
                                items: {
                                    type: 'object',
                                    properties: {
                                        id: { type: 'integer' },
                                        value: { type: 'string' },
                                    },
                                    additionalProperties: false,
                                    required: ['id', 'value'],
                                },
                            },
                        },
                        additionalProperties: false,
                        required: ['translations'],
                    },
                },
            },
        });

        if (result.status !== 'completed') {
            throw new Error(`OpenAI translation status: ${result.status}`);
        }
        return result.output_text;
    }

    protected override validateJson(json: any): { isValid: boolean; message?: string } {
        return {
            isValid: true,
        };
    }

    protected override transformParsedJson<T>(parsedJson: T): T {
        if (typeof parsedJson !== 'object' || parsedJson === null) {
            throw new Error('Parsed JSON is not an object or is null');
        }
        if (!('translations' in parsedJson)) {
            throw new Error("Parsed JSON does not contain 'translations' property");
        }

        if (!Array.isArray((parsedJson).translations)) {
            throw new Error("'translations' property is not an array");
        }

        return parsedJson.translations.map((value) => {
            if (typeof value === 'string' && value.trim().length === 0) {
                return null;
            }

            return value;
        }) as T;
    }
}
