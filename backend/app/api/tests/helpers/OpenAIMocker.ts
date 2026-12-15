import nock from 'nock';
import { resetNock } from './resetNock.js';

export type OpenAIRequest = {
    model: string;
    instructions: string;
    input: string;
    text: { format: { type: string } };
};

export type OpenAIResponder = (request: OpenAIRequest) => unknown;

/**
 * Mocks the OpenAI Responses endpoint. The default responder mirrors the "inputs" of the
 * user message back as translations, prefixed with the target language, so tests can assert the
 * full request/response flow without a real model.
 */
export class OpenAIMocker {
    requests: OpenAIRequest[] = [];

    #responder: OpenAIResponder | null = null;
    #forceFailure = false;

    reset() {
        this.requests = [];
        this.#responder = null;
        this.#forceFailure = false;
    }

    /**
     * Override what the assistant message content will be (serialized as JSON).
     */
    respondWith(responder: OpenAIResponder) {
        this.#responder = responder;
    }

    forceFailure() {
        this.#forceFailure = true;
    }

    static defaultResponder(request: OpenAIRequest): unknown {
        const body = JSON.parse(request.input) as {
            targetLanguage: string;
            inputs: Record<string, unknown>;
        };
        const translations: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(body.inputs)) {
            translations[key] = OpenAIMocker.translateValue(value, body.targetLanguage);
        }
        return { translations };
    }

    private static translateValue(value: unknown, language: string): unknown {
        if (typeof value === 'string') {
            return `[${language}] ${value}`;
        }
        if (Array.isArray(value)) {
            return value.map((v) => this.translateValue(v, language));
        }
        if (typeof value === 'object' && value !== null) {
            const copy: Record<string, unknown> = {};
            for (const [key, v] of Object.entries(value)) {
                copy[key] =
                    key === 'text'
                        ? this.translateValue(v, language)
                        : typeof v === 'object'
                          ? this.translateValue(v, language)
                          : v;
            }
            return copy;
        }
        return value;
    }

    start() {
        nock('https://api.openai.com')
            .persist()
            .post('/v1/responses')
            .reply((uri: string, requestBody: nock.Body) => {
                if (this.#forceFailure) {
                    return [500, { error: { message: 'Forced failure' } }];
                }

                const request = (
                    typeof requestBody === 'string' ? JSON.parse(requestBody) : requestBody
                ) as OpenAIRequest;
                this.requests.push(request);

                const output = (this.#responder ?? OpenAIMocker.defaultResponder)(request);
                return [
                    200,
                    {
                        id: 'resp_test',
                        object: 'response',
                        status: 'completed',
                        created_at: 0,
                        model: request.model,
                        output: [
                            {
                                type: 'message',
                                role: 'assistant',
                                content: [
                                    {
                                        type: 'output_text',
                                        text:
                                            typeof output === 'string'
                                                ? output
                                                : JSON.stringify(output),
                                    },
                                ],
                            },
                        ],
                    },
                ];
            });
    }

    stop() {
        this.reset();
        resetNock();
    }

    get lastRequest(): OpenAIRequest | undefined {
        return this.requests[this.requests.length - 1];
    }
}
