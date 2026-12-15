import OpenAI from 'openai';
import { COMMIT_DIFF_TOOL, GREP_TOOL, MAX_TOOL_ITERATIONS } from './translation-model.js';
import type { TranslationModel, TranslationRequest } from './translation-model.js';

export const DEFAULT_OPENAI_MODEL = 'gpt-6.3-astra';

/**
 * OpenAI-backed translation model. Uses Responses with function calling so the model
 * can request a commit diff mid-translation. This is the active backend; swap to Claude by
 * setting RELEASE_NOTES_AI_PROVIDER=claude (see ClaudeTranslationModel).
 */
export class OpenAITranslationModel implements TranslationModel {
    readonly name: string;
    private readonly client: OpenAI;
    private readonly model: string;

    constructor(model: string = DEFAULT_OPENAI_MODEL, client?: OpenAI) {
        this.model = model;
        this.name = `openai:${model}`;
        this.client = client ?? new OpenAI();
    }

    async translate(request: TranslationRequest): Promise<string> {
        const tools: OpenAI.Responses.FunctionTool[] = [COMMIT_DIFF_TOOL, GREP_TOOL].map(
            (tool) => ({
                ...tool,
                type: 'function',
                strict: false,
            }),
        );

        const input: OpenAI.Responses.ResponseInput = [
            { role: 'user', content: request.userContent },
        ];

        for (let iteration = 0; iteration < MAX_TOOL_ITERATIONS; iteration++) {
            const response = await this.client.responses.create({
                model: this.model,
                store: false,
                include: ['reasoning.encrypted_content'],
                instructions: request.systemPrompt,
                input,
                tools,
            });

            if (response.status !== 'completed') {
                throw new Error(`OpenAI translation status: ${response.status}`);
            }

            const toolCalls = response.output.filter((item) => item.type === 'function_call');
            if (toolCalls.length === 0) {
                if (!response.output_text) {
                    throw new Error('OpenAI returned no message');
                }
                return response.output_text;
            }

            input.push(...response.output);
            for (const toolCall of toolCalls) {
                input.push({
                    type: 'function_call_output',
                    call_id: toolCall.call_id,
                    output: await this.runToolCall(toolCall, request),
                });
            }
        }

        throw new Error(`Translation did not finish within ${MAX_TOOL_ITERATIONS} tool iterations`);
    }

    private async runToolCall(
        toolCall: OpenAI.Responses.ResponseFunctionToolCall,
        request: TranslationRequest,
    ): Promise<string> {
        const input = parseArguments(toolCall.arguments);
        request.onToolCall?.({ name: toolCall.name, input });

        if (toolCall.name === COMMIT_DIFF_TOOL.name) {
            const hash = typeof input.hash === 'string' ? input.hash : '';
            return await request.fetchCommitDiff(hash);
        }
        if (toolCall.name === GREP_TOOL.name) {
            return await request.grepCodebase(input);
        }
        return `Unknown tool: ${toolCall.name}`;
    }
}

function parseArguments(rawArguments: string): Record<string, unknown> {
    try {
        const parsed = JSON.parse(rawArguments) as unknown;
        return typeof parsed === 'object' && parsed !== null
            ? (parsed as Record<string, unknown>)
            : {};
    } catch {
        return {};
    }
}
