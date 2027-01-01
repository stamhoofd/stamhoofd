import { PatchMap } from '@stamhoofd/common-encoding';
import { Email, EmailContent } from '@stamhoofd/structures';
import { TranslateResponse } from '@stamhoofd/structures/endpoints/TranslateRequest.js';
import type { TranslateRequest } from '@stamhoofd/structures/endpoints/TranslateRequest.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { Language } from '@stamhoofd/types/Language';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { SmartButtonInlineNode, SmartButtonNode } from '../../editor/EditorSmartButton';
import { CenteredMessage } from '../../overlays/CenteredMessage';
import { shallowRef } from 'vue';
import type { EmailContentHolder, EmailContentPatch } from './useEmailContentLanguage';
import { createAddLanguagePatch, createRemoveLanguagePatch, createSetDefaultLanguagePatch, getChangedEmailContentLanguages, getEmailContentFor, getStaleEmailContentLanguages, useEmailContentLanguage } from './useEmailContentLanguage';

// Without a listener, a toast tries to show itself again every second and is counted in later tests
const toastListener = {};
beforeAll(() => {
    Toast.addListener(toastListener, () => {});
});
afterAll(() => {
    Toast.removeListener(toastListener);
});

function buildContent(content: { subject?: string; json?: any } = {}): EmailContent {
    return EmailContent.create({
        subject: content.subject ?? 'Translated subject',
        html: '<p>html</p>',
        text: 'text',
        json: content.json ?? { type: 'doc' },
    });
}

function buildHolder(options: { subject?: string; json?: any; language?: Language | null; translations?: [Language, { subject?: string; json?: any }][] } = {}): EmailContentHolder {
    return {
        subject: options.subject ?? 'Default subject',
        html: '<p>html</p>',
        text: 'text',
        json: options.json ?? { type: 'doc' },
        language: options.language ?? null,
        translations: new Map((options.translations ?? []).map(([language, content]) => [language, buildContent(content)])),
    };
}

describe('getEmailContentFor', () => {
    test('null and the default language both read the root content', () => {
        const holder = buildHolder({ subject: 'Root subject', language: Language.Dutch, translations: [[Language.French, { subject: 'Sujet' }]] });
        expect(getEmailContentFor(holder, null).subject).toBe('Root subject');
        expect(getEmailContentFor(holder, Language.Dutch).subject).toBe('Root subject');
    });

    test('other languages read the translations map', () => {
        const holder = buildHolder({ language: Language.Dutch, translations: [[Language.French, { subject: 'Sujet' }]] });
        expect(getEmailContentFor(holder, Language.French).subject).toBe('Sujet');
    });

    test('a missing language returns empty content', () => {
        const holder = buildHolder({ language: Language.Dutch });
        expect(getEmailContentFor(holder, Language.French).subject).toBe('');
    });
});

describe('createAddLanguagePatch', () => {
    test('the first language only marks the content, without creating a translation', () => {
        const holder = buildHolder();
        const patch = createAddLanguagePatch(holder, getEmailContentFor(holder, null), Language.French);
        expect(patch).toEqual({ language: Language.French });
    });

    test('the next languages become translations seeded with the displayed content', () => {
        const holder = buildHolder({ subject: 'Root subject', language: Language.Dutch });
        const patch = createAddLanguagePatch(holder, getEmailContentFor(holder, Language.Dutch), Language.French);
        expect(patch.language).toBeUndefined();
        expect(patch.translations!.get(Language.French)).toMatchObject({ subject: 'Root subject' });
    });
});

describe('createRemoveLanguagePatch', () => {
    test('a translation is removed from the map', () => {
        const holder = buildHolder({ language: Language.Dutch, translations: [[Language.French, {}]] });
        const patch = createRemoveLanguagePatch(holder, Language.French);
        expect(patch.language).toBeUndefined();
        expect(patch.subject).toBeUndefined();
        expect([...patch.translations!.entries()]).toEqual([[Language.French, null]]);
    });

    test('removing the default language moves the first remaining translation into the default content', () => {
        const holder = buildHolder({ subject: 'Root subject', language: Language.Dutch, translations: [[Language.French, { subject: 'Sujet' }], [Language.English, { subject: 'English' }]] });
        const patch = createRemoveLanguagePatch(holder, Language.Dutch);
        expect(patch.language).toBe(Language.French);
        expect(patch.subject).toBe('Sujet');
        expect([...patch.translations!.entries()]).toEqual([[Language.French, null]]);
    });

    test('removing the last language keeps the content and only clears the language', () => {
        const holder = buildHolder({ subject: 'Root subject', language: Language.Dutch });
        const patch = createRemoveLanguagePatch(holder, Language.Dutch);
        expect(patch).toEqual({ language: null });
        expect(patch.subject).toBeUndefined();
    });
});

describe('createSetDefaultLanguagePatch', () => {
    test('swaps the translation and the default content', () => {
        const holder = buildHolder({ subject: 'Root subject', language: Language.Dutch, translations: [[Language.French, { subject: 'Sujet' }], [Language.English, { subject: 'English' }]] });
        const patch = createSetDefaultLanguagePatch(holder, Language.French);
        expect(patch.language).toBe(Language.French);
        expect(patch.subject).toBe('Sujet');
        expect([...patch.translations!.entries()]).toEqual([[Language.Dutch, expect.objectContaining({ subject: 'Root subject' })], [Language.French, null]]);
    });

    test('does nothing for the current default or an unknown language', () => {
        const holder = buildHolder({ language: Language.Dutch, translations: [[Language.French, {}]] });
        expect(createSetDefaultLanguagePatch(holder, Language.Dutch)).toEqual({});
        expect(createSetDefaultLanguagePatch(holder, Language.English)).toEqual({});
        expect(createSetDefaultLanguagePatch(buildHolder(), Language.French)).toEqual({});
    });
});

describe('useEmailContentLanguage', () => {
    function createHook(initial: Email) {
        const email = shallowRef(initial);
        const hook = useEmailContentLanguage({
            editor: () => null,
            patched: () => email.value,
            addPatch: (patch: EmailContentPatch) => {
                email.value = email.value.patch(Email.patch(patch));
            },
        });
        return { email, hook };
    }

    test('selecting the first language stores it as the default language without translations', async () => {
        const { email, hook } = createHook(Email.create({ subject: 'Root subject', json: { type: 'doc' } }));
        expect(hook.currentLanguage.value).toBeNull();
        expect(hook.languages.value).toEqual([]);

        await hook.addLanguage(Language.Dutch);

        expect(email.value.language).toBe(Language.Dutch);
        expect(email.value.translations.size).toBe(0);
        expect(email.value.subject).toBe('Root subject');
        expect(hook.currentLanguage.value).toBe(Language.Dutch);
        expect(hook.languages.value).toEqual([Language.Dutch]);
    });

    test('the second language becomes a translation seeded with the displayed content', async () => {
        const { email, hook } = createHook(Email.create({ subject: 'Root subject', json: { type: 'doc' }, language: Language.Dutch }));
        expect(hook.currentLanguage.value).toBe(Language.Dutch);

        await hook.addLanguage(Language.French);

        expect(email.value.language).toBe(Language.Dutch);
        expect(email.value.translations.get(Language.French)!.subject).toBe('Root subject');
        expect(hook.currentLanguage.value).toBe(Language.French);
        expect(hook.languages.value).toEqual([Language.Dutch, Language.French]);
    });

    test('editing the default language writes to the root fields, other languages to the map', async () => {
        const { email, hook } = createHook(Email.create({ subject: 'Root subject', json: { type: 'doc' }, language: Language.Dutch }));

        hook.subject.value = 'Nieuw onderwerp';
        expect(email.value.subject).toBe('Nieuw onderwerp');
        expect(email.value.translations.size).toBe(0);

        await hook.addLanguage(Language.French);
        hook.subject.value = 'Sujet français';
        expect(email.value.subject).toBe('Nieuw onderwerp');
        expect(email.value.translations.get(Language.French)!.subject).toBe('Sujet français');
    });

    test('an untouched seeded language is removed again when switching away', async () => {
        const { email, hook } = createHook(Email.create({ subject: 'Root subject', json: { type: 'doc' }, language: Language.Dutch }));

        await hook.addLanguage(Language.French);
        expect(email.value.translations.has(Language.French)).toBe(true);

        // Switch back without changing anything: the French copy should not linger
        await hook.switchTo(Language.Dutch);
        expect(email.value.translations.has(Language.French)).toBe(false);
        expect(hook.currentLanguage.value).toBe(Language.Dutch);
    });

    test('a changed seeded language is kept when switching away', async () => {
        const { email, hook } = createHook(Email.create({ subject: 'Root subject', json: { type: 'doc' }, language: Language.Dutch }));

        await hook.addLanguage(Language.French);
        hook.subject.value = 'Sujet français';

        await hook.switchTo(Language.Dutch);
        expect(email.value.translations.get(Language.French)!.subject).toBe('Sujet français');
    });

    test('adding another language also cleans up an untouched seeded language', async () => {
        const { email, hook } = createHook(Email.create({ subject: 'Root subject', json: { type: 'doc' }, language: Language.Dutch }));

        await hook.addLanguage(Language.French);
        await hook.addLanguage(Language.English);

        // French was never changed: only the English copy remains, seeded with the displayed content
        expect(email.value.translations.has(Language.French)).toBe(false);
        expect(email.value.translations.get(Language.English)!.subject).toBe('Root subject');
        expect(hook.currentLanguage.value).toBe(Language.English);
    });

    test('a language that was seeded, changed and reverted is still removed when switching away', async () => {
        const { email, hook } = createHook(Email.create({ subject: 'Root subject', json: { type: 'doc' }, language: Language.Dutch }));

        await hook.addLanguage(Language.French);
        hook.subject.value = 'Sujet français';
        hook.subject.value = 'Root subject';

        await hook.switchTo(Language.Dutch);
        expect(email.value.translations.has(Language.French)).toBe(false);
    });

    test('switching to null goes to the default language', async () => {
        const { hook } = createHook(Email.create({ subject: 'Root subject', json: { type: 'doc' }, language: Language.Dutch, translations: new Map([[Language.French, buildContent()]]) }));

        await hook.switchTo(Language.French);
        expect(hook.currentLanguage.value).toBe(Language.French);

        // The stale-translations review uses null for the default content
        await hook.switchTo(null);
        expect(hook.currentLanguage.value).toBe(Language.Dutch);
    });

    test('an existing translation is never cleaned up on switching', async () => {
        const { email, hook } = createHook(Email.create({ subject: 'Root subject', json: { type: 'doc' }, language: Language.Dutch, translations: new Map([[Language.French, buildContent({ subject: 'Sujet' })]]) }));

        await hook.switchTo(Language.French);
        await hook.switchTo(Language.Dutch);
        expect(email.value.translations.get(Language.French)!.subject).toBe('Sujet');
    });
});

describe('getChangedEmailContentLanguages', () => {
    test('returns nothing when nothing changed', () => {
        const original = buildHolder({ language: Language.Dutch, translations: [[Language.French, {}]] });
        const patched = buildHolder({ language: Language.Dutch, translations: [[Language.French, {}]] });
        expect(getChangedEmailContentLanguages(original, patched)).toEqual([]);
    });

    test('detects a changed default subject as null', () => {
        const original = buildHolder();
        const patched = buildHolder({ subject: 'Other subject' });
        expect(getChangedEmailContentLanguages(original, patched)).toEqual([null]);
    });

    test('only marking the first language does not count as a change', () => {
        const original = buildHolder();
        const patched = buildHolder({ language: Language.Dutch });
        expect(getChangedEmailContentLanguages(original, patched)).toEqual([]);
    });

    test('detects changed, added and removed translations', () => {
        const original = buildHolder({ language: Language.Dutch, translations: [[Language.French, {}], [Language.English, {}]] });
        const patched = buildHolder({ language: Language.Dutch, translations: [[Language.French, { subject: 'Nouveau sujet' }]] });
        expect(getChangedEmailContentLanguages(original, patched).sort()).toEqual([Language.English, Language.French].sort());
    });

    test('ignores html and text differences: only subject and json are compared', () => {
        const original = buildHolder();
        const patched = buildHolder();
        patched.html = '<p>different derived html</p>';
        patched.text = 'different derived text';
        expect(getChangedEmailContentLanguages(original, patched)).toEqual([]);
    });
});

describe('getStaleEmailContentLanguages', () => {
    test('empty when nothing changed', () => {
        const original = buildHolder({ language: Language.Dutch, translations: [[Language.French, {}]] });
        const patched = buildHolder({ language: Language.Dutch, translations: [[Language.French, {}]] });
        expect(getStaleEmailContentLanguages(original, patched)).toEqual([]);
    });

    test('reports untouched translations when only the default content changed', () => {
        const original = buildHolder({ language: Language.Dutch, translations: [[Language.French, {}]] });
        const patched = buildHolder({ subject: 'Updated default', language: Language.Dutch, translations: [[Language.French, {}]] });
        expect(getStaleEmailContentLanguages(original, patched)).toEqual([Language.French]);
    });

    test('reports the default content when only a translation changed', () => {
        const original = buildHolder({ language: Language.Dutch, translations: [[Language.French, {}]] });
        const patched = buildHolder({ language: Language.Dutch, translations: [[Language.French, { subject: 'Nouveau sujet' }]] });
        expect(getStaleEmailContentLanguages(original, patched)).toEqual([null]);
    });

    test('empty when every existing language was updated', () => {
        const original = buildHolder({ language: Language.Dutch, translations: [[Language.French, {}]] });
        const patched = buildHolder({ subject: 'Updated default', language: Language.Dutch, translations: [[Language.French, { subject: 'Nouveau sujet' }]] });
        expect(getStaleEmailContentLanguages(original, patched)).toEqual([]);
    });

    test('adding a new translation does not make other languages stale', () => {
        const original = buildHolder({ language: Language.Dutch, translations: [[Language.French, {}]] });
        const patched = buildHolder({ language: Language.Dutch, translations: [[Language.French, {}], [Language.English, {}]] });
        expect(getStaleEmailContentLanguages(original, patched)).toEqual([]);
    });

    test('removing a translation does not make other languages stale', () => {
        const original = buildHolder({ language: Language.Dutch, translations: [[Language.French, {}], [Language.English, {}]] });
        const patched = buildHolder({ language: Language.Dutch, translations: [[Language.French, {}]] });
        expect(getStaleEmailContentLanguages(original, patched)).toEqual([]);
    });

    test('removing the default language with a move-over does not make other languages stale', () => {
        // Dutch (default) is removed: French moves into the default content and becomes the default language
        const original = buildHolder({ subject: 'Root subject', language: Language.Dutch, translations: [[Language.French, { subject: 'Sujet' }]] });
        const patched = buildHolder({ subject: 'Sujet', language: Language.French });
        expect(getStaleEmailContentLanguages(original, patched)).toEqual([]);
    });

    test('changing the default and adding a translation still reports untouched translations', () => {
        const original = buildHolder({ language: Language.Dutch, translations: [[Language.French, {}]] });
        const patched = buildHolder({ subject: 'Updated default', language: Language.Dutch, translations: [[Language.French, {}], [Language.English, {}]] });
        expect(getStaleEmailContentLanguages(original, patched)).toEqual([Language.French]);
    });
});

describe('useEmailContentLanguage setDefaultLanguage', () => {
    function createHook(initial: Email) {
        const email = shallowRef(initial);
        const hook = useEmailContentLanguage({
            editor: () => null,
            patched: () => email.value,
            addPatch: (patch: EmailContentPatch) => {
                email.value = email.value.patch(Email.patch(patch));
            },
        });
        return { email, hook };
    }

    test('moves the translation into the default content and keeps editing the same language', async () => {
        const { email, hook } = createHook(Email.create({
            subject: 'Root subject',
            json: { type: 'doc' },
            language: Language.Dutch,
            translations: new Map([[Language.French, buildContent({ subject: 'Sujet' })]]),
        }));
        await hook.switchTo(Language.French);

        await hook.setDefaultLanguage(Language.French);

        expect(email.value.language).toBe(Language.French);
        expect(email.value.subject).toBe('Sujet');
        expect(email.value.translations.get(Language.Dutch)!.subject).toBe('Root subject');
        expect(email.value.translations.has(Language.French)).toBe(false);
        expect(hook.currentLanguage.value).toBe(Language.French);
        expect(hook.defaultLanguage.value).toBe(Language.French);
        expect(hook.languages.value).toEqual([Language.French, Language.Dutch]);
    });

    test('an untouched seeded language is kept once it became the default', async () => {
        const { email, hook } = createHook(Email.create({ subject: 'Root subject', json: { type: 'doc' }, language: Language.Dutch }));
        await hook.addLanguage(Language.French);

        await hook.setDefaultLanguage(Language.French);
        await hook.switchTo(Language.Dutch);

        expect(email.value.language).toBe(Language.French);
        expect(email.value.translations.has(Language.Dutch)).toBe(true);
    });
});

describe('EmailContentPatch on the Email structure', () => {
    test('a move-over patch applies atomically', () => {
        const email = Email.create({
            subject: 'Root subject',
            json: { type: 'doc' },
            language: Language.Dutch,
            translations: new Map([[Language.French, buildContent({ subject: 'Sujet' })]]),
        });

        const patch = createRemoveLanguagePatch(email, Language.Dutch);
        const patched = email.patch(Email.patch(patch));

        expect(patched.language).toBe(Language.French);
        expect(patched.subject).toBe('Sujet');
        expect(patched.translations.size).toBe(0);
    });
});

describe('useEmailContentLanguage translateToOtherLanguages', () => {
    function createHook(initial: Email, translate: (request: TranslateRequest) => Promise<TranslateResponse>, editor: Editor | null = null) {
        const email = shallowRef(initial);
        const hook = useEmailContentLanguage({
            editor: () => editor,
            patched: () => email.value,
            addPatch: (patch: EmailContentPatch) => {
                email.value = email.value.patch(Email.patch(patch));
            },
            translate,
        });
        return { email, hook };
    }

    test('translates the edited language into every other available language', async () => {
        TestUtils.setEnvironment('locales', { BE: [Language.Dutch, Language.French, Language.English] });
        const requests: TranslateRequest[] = [];
        const { email, hook } = createHook(
            Email.create({ subject: 'Onderwerp', json: { type: 'doc', content: [] }, language: Language.Dutch }),
            async (request) => {
                requests.push(request);
                return TranslateResponse.create({
                    translations: new Map(request.targetLanguages.map(language => [language, new Map<string, any>([
                        ['subject', `${language}: Onderwerp`],
                        ['body', { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: language }] }] }],
                    ])])),
                });
            },
        );

        await hook.translateToOtherLanguages();

        expect(requests).toHaveLength(1);
        expect(requests[0].sourceLanguage).toBe(Language.Dutch);
        expect(requests[0].targetLanguages).toEqual([Language.French, Language.English]);
        expect(requests[0].inputs.get('subject')).toBe('Onderwerp');
        expect(requests[0].inputs.get('body')).toEqual({ type: 'doc', content: [] });

        expect(email.value.language).toBe(Language.Dutch);
        expect(email.value.subject).toBe('Onderwerp');
        expect(email.value.translations.get(Language.French)!.subject).toBe('fr: Onderwerp');
        expect(email.value.translations.get(Language.French)!.json.content[0].content[0].text).toBe('fr');
        expect(email.value.translations.get(Language.English)!.subject).toBe('en: Onderwerp');
        expect(hook.currentLanguage.value).toBe(Language.Dutch);
        expect(hook.languages.value).toEqual([Language.Dutch, Language.French, Language.English]);
    });

    function createEditorHook(getBody: (language: Language) => unknown, text: object = { type: 'text', text: 'Hallo' }) {
        TestUtils.setEnvironment('locales', { BE: [Language.Dutch, Language.French, Language.English] });
        const editor = new Editor({ extensions: [StarterKit, SmartButtonNode, SmartButtonInlineNode] });
        const json = { type: 'doc', content: [{ type: 'paragraph', content: [text] }] };
        const { email, hook } = createHook(Email.create({ subject: 'Onderwerp', json, language: Language.Dutch }), request => Promise.resolve(TranslateResponse.create({
            translations: new Map(request.targetLanguages.map(language => [language, new Map<string, any>([
                ['subject', `${language}: Onderwerp`],
                ['body', getBody(language)],
            ])])),
        })), editor);
        return { email, hook, editor };
    }

    test('stores a translation like the editor writes it', async () => {
        const { email, hook, editor } = createEditorHook(language => ({
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: language }, { type: 'text', text: ' tekst' }] }, { type: 'paragraph', content: [] }],
        }));
        await hook.translateToOtherLanguages();

        const french = email.value.translations.get(Language.French)!;
        expect(french.text).toContain('fr tekst');
        expect(french.json.content).toEqual([
            { type: 'paragraph', content: [{ type: 'text', text: 'fr tekst' }] },
            { type: 'paragraph' },
        ]);
        expect(editor.getText()).toBe('Hallo');
        editor.destroy();
    });

    test('translates an email with an empty button, which the editor can make', async () => {
        const emptyButton = { type: 'smartButtonInline', attrs: { id: 'unsubscribeUrl' } };
        const { email, hook, editor } = createEditorHook(language => ({
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: language }, emptyButton] }],
        }), emptyButton);
        await hook.translateToOtherLanguages();

        expect(email.value.translations.get(Language.French)!.json.content[0].content).toEqual([
            { type: 'text', text: 'fr' },
            expect.objectContaining({ type: 'smartButtonInline' }),
        ]);
        editor.destroy();
    });

    test.each([
        ['is applied', (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })],
        ['fails', () => undefined],
    ])('keeps what is typed while a translation is running that %s', async (_, getBody) => {
        vi.spyOn(Toast, 'fromError').mockReturnValue(new Toast('', null));
        const during: unknown[] = [];
        const { email, hook, editor } = createEditorHook((language) => {
            editor.commands.setContent('<p>Hallo daar</p>');
            editor.commands.setTextSelection(3);
            // Already stored, for the auto save and the warning when the view is closed
            during.push(email.value.json);
            return getBody(language);
        });
        await hook.translateToOtherLanguages();

        expect(editor.getText()).toBe('Hallo daar');
        expect(editor.state.selection.from).toBe(3);
        expect(during).toEqual([editor.getJSON(), editor.getJSON()]);
        expect(email.value.json).toEqual(editor.getJSON());
        vi.restoreAllMocks();
        editor.destroy();
    });

    test.each([
        ['the text was changed', true],
        ['the same text was only stored by an auto save', false],
    ])('asks to check the translation when %s during the translation', async (_, changed) => {
        const show = vi.spyOn(Toast.prototype, 'show').mockReturnThis();
        const { email, hook, editor } = createEditorHook((language) => {
            if (changed) {
                editor.commands.setContent('<p>Hallo daar</p>');
            } else {
                // The database returns the keys in another order
                email.value = email.value.patch(Email.patch({ json: { content: [{ content: [{ text: 'Hallo', type: 'text' }], type: 'paragraph' }], type: 'doc' } }));
            }
            return { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: language }] }] };
        });
        await hook.translateToOtherLanguages();

        // The spinner, the success message and the question
        expect(show).toHaveBeenCalledTimes(changed ? 3 : 2);
        vi.restoreAllMocks();
        editor.destroy();
    });

    test('replaces the default content when it translates from another language', async () => {
        vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
        const doc = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
        const { email, hook, editor } = createEditorHook(doc);
        email.value = email.value.patch(Email.patch({ translations: new PatchMap([[Language.French, buildContent({ json: doc('Bonjour') })]]) }));
        await hook.switchTo(Language.French);
        await hook.translateToOtherLanguages();

        expect(email.value.subject).toBe('nl: Onderwerp');
        expect(email.value.text).toContain('nl');
        expect([...email.value.translations.keys()].sort()).toEqual([Language.English, Language.French]);
        expect(email.value.translations.get(Language.French)!.text).toContain('Bonjour');
        expect(editor.getText()).toBe('Bonjour');
        vi.restoreAllMocks();
        editor.destroy();
    });

    test('keeps the subject of the other languages when there is none to translate', async () => {
        vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
        TestUtils.setEnvironment('locales', { BE: [Language.Dutch, Language.French] });
        const { email, hook } = createHook(Email.create({
            subject: 'Onderwerp',
            json: { type: 'doc' },
            language: Language.Dutch,
            translations: new Map([[Language.French, buildContent({ subject: '' })]]),
        }), request => Promise.resolve(TranslateResponse.create({
            translations: new Map(request.targetLanguages.map(language => [language, new Map<string, any>([['body', { type: 'doc', content: [] }]])])),
        })));
        await hook.switchTo(Language.French);
        await hook.translateToOtherLanguages();

        expect(email.value.subject).toBe('Onderwerp');
        expect(email.value.json).toEqual({ type: 'doc', content: [] });
        vi.restoreAllMocks();
    });

    test('changes nothing when a translation is missing', async () => {
        const error = vi.spyOn(Toast, 'fromError').mockReturnValue(new Toast('', null));
        const body = { type: 'doc', content: [{ type: 'paragraph' }] };
        const { email, hook, editor } = createEditorHook(language => language === Language.French ? body : undefined);
        await hook.translateToOtherLanguages();

        expect(error).toHaveBeenCalledOnce();
        expect(email.value.translations.size).toBe(0);
        vi.restoreAllMocks();
        editor.destroy();
    });

    test('changes nothing when the editor can not load one of the translations', async () => {
        const error = vi.spyOn(Toast, 'fromError').mockReturnValue(new Toast('', null));
        const success = vi.spyOn(Toast, 'success');
        const { email, hook, editor } = createEditorHook(language => ({
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: language === Language.French ? 'Bonjour' : '' }] }],
        }));
        await hook.translateToOtherLanguages();

        expect(error).toHaveBeenCalledOnce();
        expect(success).not.toHaveBeenCalled();
        expect(email.value.translations.size).toBe(0);
        expect(editor.getText()).toBe('Hallo');
        vi.restoreAllMocks();
        editor.destroy();
    });

    function createTranslatedHook(translate: (request: TranslateRequest) => Promise<TranslateResponse>) {
        return createHook(Email.create({
            subject: 'Onderwerp',
            json: { type: 'doc' },
            language: Language.Dutch,
            translations: new Map([[Language.French, buildContent({ subject: 'Ancien sujet' })]]),
        }), translate);
    }

    test('overwrites existing translations after confirmation', async () => {
        TestUtils.setEnvironment('locales', { BE: [Language.Dutch, Language.French, Language.English] });
        const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
        const requests: TranslateRequest[] = [];
        const { email, hook } = createTranslatedHook(async (request) => {
            requests.push(request);
            return TranslateResponse.create({
                translations: new Map(request.targetLanguages.map(language => [language, new Map<string, any>([['subject', `${language}: Onderwerp`], ['body', { type: 'doc' }]])])),
            });
        });

        await hook.translateToOtherLanguages();

        expect(confirm).toHaveBeenCalledTimes(1);
        expect(requests[0].targetLanguages).toEqual([Language.French, Language.English]);
        expect(email.value.translations.get(Language.French)!.subject).toBe('fr: Onderwerp');
        expect(email.value.translations.get(Language.English)!.subject).toBe('en: Onderwerp');
        confirm.mockRestore();
    });

    test('keeps existing translations when overwriting is declined', async () => {
        TestUtils.setEnvironment('locales', { BE: [Language.Dutch, Language.French, Language.English] });
        const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(false);
        let called = 0;
        const { email, hook } = createTranslatedHook(async () => {
            called++;
            return TranslateResponse.create({});
        });

        await hook.translateToOtherLanguages();

        expect(called).toBe(0);
        expect(email.value.translations.get(Language.French)!.subject).toBe('Ancien sujet');
        expect(email.value.translations.has(Language.English)).toBe(false);
        confirm.mockRestore();
    });

    test('does nothing without a language or without a translator', async () => {
        TestUtils.setEnvironment('locales', { BE: [Language.Dutch, Language.French] });
        let called = 0;
        const { email, hook } = createHook(Email.create({ subject: 'Onderwerp', json: { type: 'doc' } }), async () => {
            called++;
            return TranslateResponse.create({});
        });

        await hook.translateToOtherLanguages();

        expect(called).toBe(0);
        expect(email.value.translations.size).toBe(0);
    });
});
