import { Request } from '@stamhoofd/node-endpoints';
import type { Token } from '@stamhoofd/models';
import { OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { Permissions } from '@stamhoofd/structures';
import type { TranslatableValue } from '@stamhoofd/structures/endpoints/TranslateRequest.js';
import { TranslateRequest } from '@stamhoofd/structures/endpoints/TranslateRequest.js';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { Language } from '@stamhoofd/types/Language';
import { OpenAIMocker } from '../../../../tests/helpers/OpenAIMocker.js';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { initOpenAIApi } from '../../../../tests/init/initOpenAIApi.js';
import { initPlatformAdmin } from '../../../../tests/init/initPlatformAdmin.js';
import { SessionService } from '../../../services/SessionService.js';
import { TRANSLATION_MODEL } from '../../../services/TranslationService.js';
import { TranslateEndpoint } from './TranslateEndpoint.js';

const baseUrl = '/translate';
const endpoint = new TranslateEndpoint();

const tiptapDoc = {
    type: 'doc',
    content: [
        {
            type: 'paragraph',
            content: [
                { type: 'text', text: 'Hallo ' },
                { type: 'smartVariable', attrs: { id: 'firstName' } },
                { type: 'text', text: ', welkom!', marks: [{ type: 'bold' }] },
            ],
        },
    ],
};

describe('Endpoint.Translate', () => {
    let adminToken: Token;
    let mocker: OpenAIMocker;

    beforeAll(async () => {
        TestUtils.setPermanentEnvironment('userMode', 'platform');
        ({ adminToken } = await initPlatformAdmin());
    });

    beforeEach(() => {
        mocker = initOpenAIApi();
    });

    const translate = async (body: TranslateRequest, token: Token = adminToken) => {
        const request = Request.buildJson('POST', baseUrl, undefined, body);
        request.headers.authorization = 'Bearer ' + token.accessToken;
        return await testServer.test(endpoint, request);
    };

    test('translates strings and TipTap documents into multiple languages', async () => {
        const response = await translate(
            TranslateRequest.create({
                inputs: new Map<string, any>([
                    ['name', 'Zomerkamp'],
                    ['description', tiptapDoc],
                ]),
                sourceLanguage: Language.Dutch,
                targetLanguages: [Language.French, Language.English],
            }),
        );

        expect(response.body.translations.size).toBe(2);

        const french = response.body.translations.get(Language.French)!;
        expect(french.get('name')).toBe('[French] Zomerkamp');
        expect(french.get('description')).toEqual({
            type: 'doc',
            content: [
                {
                    type: 'paragraph',
                    content: [
                        { type: 'text', text: '[French] Hallo ' },
                        { type: 'smartVariable', attrs: { id: 'firstName' } },
                        { type: 'text', text: '[French] , welkom!', marks: [{ type: 'bold' }] },
                    ],
                },
            ],
        });

        expect(response.body.translations.get(Language.English)!.get('name')).toBe(
            '[English] Zomerkamp',
        );

        // One request per language, all inputs sent together so the model has context
        expect(mocker.requests).toHaveLength(2);
        for (const request of mocker.requests) {
            expect(request.model).toBe(TRANSLATION_MODEL);
            expect(request.text.format.type).toBe('json_object');
            const userMessage = JSON.parse(OpenAIMocker.getMessage(request, 'user'));
            expect(Object.keys(userMessage.inputs)).toEqual(['name', 'description']);
            expect(OpenAIMocker.getMessage(request, 'system')).toContain('written in Dutch');
        }
    });

    test('passes the context prompt to the model', async () => {
        await translate(
            TranslateRequest.create({
                inputs: new Map([['name', 'Zomerkamp']]),
                targetLanguages: [Language.French],
                context: 'Use informal language (tutoyer).',
            }),
        );

        const system = OpenAIMocker.getMessage(mocker.lastRequest!, 'system');
        expect(system).toContain('Use informal language (tutoyer).');
        expect(system).toContain('Detect the source language');
    });

    test('rejects an organization admin without full platform access', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = await SessionService.createSession(user);

        await expect(
            translate(
                TranslateRequest.create({
                    inputs: new Map([['name', 'Zomerkamp']]),
                    targetLanguages: [Language.French],
                }),
                token,
            ),
        ).rejects.toThrow(STExpect.errorWithCode('permission_denied'));
        expect(mocker.requests).toHaveLength(0);
    });

    test('rejects empty inputs and missing target languages', async () => {
        await expect(
            translate(
                TranslateRequest.create({
                    inputs: new Map(),
                    targetLanguages: [Language.French],
                }),
            ),
        ).rejects.toThrow(STExpect.errorWithCode('invalid_field'));

        await expect(
            translate(
                TranslateRequest.create({
                    inputs: new Map([['name', 'Zomerkamp']]),
                    targetLanguages: [],
                }),
            ),
        ).rejects.toThrow(STExpect.errorWithCode('invalid_field'));
    });

    test('rejects input values that are neither a string nor a TipTap document', async () => {
        const request = Request.buildJson('POST', baseUrl, undefined, {
            inputs: { name: 123 },
            sourceLanguage: null,
            targetLanguages: [Language.French],
            context: null,
        });
        request.headers.authorization = 'Bearer ' + adminToken.accessToken;

        await expect(testServer.test(endpoint, request)).rejects.toThrow(
            STExpect.errorWithCode('invalid_field'),
        );
    });

    test('removes text that is empty in the translation, because the editor can not load it', async () => {
        const text = (text: string, type?: string) => ({
            type: 'text',
            text,
            ...(type ? { marks: [{ type }] } : {}),
        });
        const paragraph = (...content: unknown[]) => ({ type: 'paragraph', content });
        const doc = (...content: unknown[]) => ({ type: 'doc', content });
        mocker.respondWith(() => ({
            translations: {
                body: doc(
                    paragraph(text('Inscrivez-vous '), text('maintenant', 'bold'), text('')),
                    paragraph(text('Un '), text('', 'bold'), text('deux')),
                    {
                        type: 'bulletList',
                        content: [{ type: 'listItem', content: [paragraph(text(''))] }],
                    },
                ),
            },
        }));

        const response = await translate(
            TranslateRequest.create({
                inputs: new Map([['body', doc(paragraph(text('Schrijf je nu in')))]]),
                targetLanguages: [Language.French],
            }),
        );

        expect(response.body.translations.get(Language.French)!.get('body')).toEqual(
            doc(
                paragraph(text('Inscrivez-vous '), text('maintenant', 'bold')),
                paragraph(text('Un '), text('deux')),
                { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph()] }] },
            ),
        );
    });

    describe('Lost texts', () => {
        const button = (type: string, content?: string[]) => ({
            type,
            attrs: { id: 'unsubscribeUrl' },
            ...(content ? { content: content.map((text) => ({ type: 'text', text })) } : {}),
        });
        const doc = (text: string, ...content: unknown[]) => ({
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text }] }, ...content],
        });

        async function translateBody(original: TranslatableValue, translated: unknown) {
            mocker.respondWith(() => ({ translations: { body: translated } }));
            const response = await translate(
                TranslateRequest.create({
                    inputs: new Map([['body', original]]),
                    targetLanguages: [Language.French],
                }),
            );
            return response.body.translations.get(Language.French)!.get('body');
        }

        test.each([
            ['a subject', 'Onderwerp', ' '],
            ['a document', doc('Hallo'), doc('')],
            [
                'a smartButton',
                doc('Hallo', button('smartButton', ['Uitschrijven'])),
                doc('Bonjour', button('smartButton', [''])),
            ],
            [
                'a smartButtonInline without content',
                doc('Hallo', button('smartButtonInline', ['Uitschrijven'])),
                doc('Bonjour', button('smartButtonInline')),
            ],
            [
                'a removed smartButton',
                doc('Hallo', button('smartButton', ['Uitschrijven'])),
                doc('Bonjour'),
            ],
        ])(
            'fails when the text of %s is empty in the translation',
            async (_, original, translated) => {
                await expect(translateBody(original, translated)).rejects.toThrow(
                    STExpect.errorWithCode('translation_invalid_output'),
                );
            },
        );

        test('accepts a button that was empty in the original', async () => {
            const original = doc('Hallo', button('smartButtonInline'));
            const translated = doc('Bonjour', button('smartButtonInline', []));
            expect(await translateBody(original, translated)).toEqual(translated);
        });

        test('accepts an original without a text', async () => {
            expect(await translateBody(doc(' '), doc(' '))).toEqual(doc(' '));
        });
    });

    test('fails when the model output does not match the inputs', async () => {
        mocker.respondWith(() => ({ translations: { name: { type: 'doc' } } }));

        await expect(
            translate(
                TranslateRequest.create({
                    inputs: new Map([['name', 'Zomerkamp']]),
                    targetLanguages: [Language.French],
                }),
            ),
        ).rejects.toThrow(STExpect.errorWithCode('translation_invalid_output'));
    });

    test('fails when OpenAI is unavailable', async () => {
        mocker.forceFailure();

        await expect(
            translate(
                TranslateRequest.create({
                    inputs: new Map([['name', 'Zomerkamp']]),
                    targetLanguages: [Language.French],
                }),
            ),
        ).rejects.toThrow(STExpect.errorWithCode('translation_failed'));
    });

    test('fails when OPENAI_API_KEY is not configured', async () => {
        TestUtils.setEnvironment('OPENAI_API_KEY', undefined);
        const { adminToken: token } = await initPlatformAdmin();

        await expect(
            translate(
                TranslateRequest.create({
                    inputs: new Map([['name', 'Zomerkamp']]),
                    targetLanguages: [Language.French],
                }),
                token,
            ),
        ).rejects.toThrow(STExpect.errorWithCode('translation_not_configured'));
    });
});
