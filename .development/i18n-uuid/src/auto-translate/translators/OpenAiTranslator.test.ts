import { expect, it, vi } from 'vitest';
import { TranslatorType } from '../../enums/TranslatorType.js';
import type { TranslationManager } from '../TranslationManager.js';
import { OpenAiTranslator } from './OpenAiTranslator.js';

const create = vi.hoisted(() => vi.fn());
vi.mock('openai', () => ({ default: class {
    responses = { create };
} }));

it('requests strict translations through Responses and reads the translated text', async () => {
    class TestTranslator extends OpenAiTranslator {
        override generateResponse(prompt: string) {
            return super.generateResponse(prompt);
        }
    }

    const translator = new TestTranslator({} as TranslationManager, {
        translatorType: TranslatorType.OpenAi,
        locales: ['fr'],
        fake: false,
    });
    const text = JSON.stringify({ translations: [{ id: 0, value: 'Bonjour' }] });
    create.mockResolvedValueOnce({ output_text: text, status: 'completed' });

    expect(await translator.generateResponse('Hallo')).toBe(text);
    expect(create.mock.calls[0][0]).toMatchObject({
        input: 'Hallo',
        text: { format: { type: 'json_schema', name: 'translations', strict: true } },
    });
});
