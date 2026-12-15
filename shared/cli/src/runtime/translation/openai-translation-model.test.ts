import type OpenAI from 'openai';
import { describe, expect, it, vi } from 'vitest';
import { OpenAITranslationModel } from './openai-translation-model.js';

function setup() {
    const create = vi.fn().mockResolvedValue({
        status: 'completed',
        output: [],
        output_text: 'Done',
    });
    const client = { responses: { create } } as unknown as OpenAI;
    const model = new OpenAITranslationModel('gpt-4.1', client);
    const request = {
        systemPrompt: 'sys',
        userContent: 'notes',
        fetchCommitDiff: vi.fn(async () => 'the diff'),
        grepCodebase: vi.fn(async () => 'src/App.vue:3:Opslaan'),
        onToolCall: vi.fn(),
    };
    return { create, model, request };
}

describe('OpenAITranslationModel', () => {
    it('returns the translated text when no tool is called', async () => {
        const { create, model, request } = setup();
        expect(await model.translate(request)).toBe('Done');
        expect(create).toHaveBeenCalledTimes(1);
        expect(create.mock.calls[0][0]).toMatchObject({
            instructions: 'sys',
            input: [{ role: 'user', content: 'notes' }],
        });
    });

    it('preserves reasoning and matches every tool result to its call ID', async () => {
        const { create, model, request } = setup();
        const grep = { pattern: 'Opslaan', commit: 'abc123' };
        const output = [
            { type: 'reasoning', encrypted_content: 'encrypted', summary: [] },
            {
                type: 'function_call',
                id: 'fc_1',
                call_id: 'call_1',
                name: 'get_commit_diff',
                arguments: JSON.stringify({ hash: 'abc123' }),
            },
            {
                type: 'function_call',
                id: 'fc_2',
                call_id: 'call_2',
                name: 'grep_codebase',
                arguments: JSON.stringify(grep),
            },
        ];
        create.mockResolvedValueOnce({ status: 'completed', output, output_text: '' });

        expect(await model.translate(request)).toBe('Done');
        expect(request.fetchCommitDiff).toHaveBeenCalledWith('abc123');
        expect(request.grepCodebase).toHaveBeenCalledWith(grep);
        expect(request.onToolCall).toHaveBeenCalledWith({
            name: 'get_commit_diff',
            input: { hash: 'abc123' },
        });
        expect(request.onToolCall).toHaveBeenCalledWith({ name: 'grep_codebase', input: grep });
        expect(create.mock.calls[1][0].input).toEqual([
            { role: 'user', content: 'notes' },
            ...output,
            { type: 'function_call_output', call_id: 'call_1', output: 'the diff' },
            { type: 'function_call_output', call_id: 'call_2', output: 'src/App.vue:3:Opslaan' },
        ]);
    });

    it('rejects partial release notes', async () => {
        const { create, model, request } = setup();
        create.mockResolvedValueOnce({ status: 'incomplete', output: [], output_text: 'Partial' });
        await expect(model.translate(request)).rejects.toThrow('incomplete');
    });
});
