import type { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { I18nController } from '@stamhoofd/frontend-i18n/I18nController';
import { RichText } from '@stamhoofd/structures';
import { TranslatedRichText, TranslatedRichTextPatch } from '@stamhoofd/structures/TranslatedRichText.js';
import { TranslateResponse } from '@stamhoofd/structures/endpoints/TranslateRequest.js';
import type { TranslateRequest } from '@stamhoofd/structures/endpoints/TranslateRequest.js';
import { Country } from '@stamhoofd/types/Country';
import { Language } from '@stamhoofd/types/Language';
import { userEvent } from 'vitest/browser';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { reactive, shallowRef } from 'vue';

import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { richTextToJSON } from '../editor/richTextEditor';
import { Validator } from '../errors/Validator';
import { CenteredMessage } from '../overlays/CenteredMessage';
import type { ContextMenu, ContextMenuItem } from '../overlays/ContextMenu';
import { ModalStackEventBus } from '../overlays/ModalStackEventBus';
import TWYSIWYGTextInput from './TWYSIWYGTextInput.vue';

// Without a listener, a toast tries to show itself again every second and is counted in later tests
const toastListener = {};
beforeAll(() => {
    Toast.addListener(toastListener, () => {});
});
afterAll(() => {
    Toast.removeListener(toastListener);
});

function renderInput(modelValue: TranslatedRichText, context?: object, onUpdate?: (value: TranslatedRichText) => unknown, props: { validator?: Validator } = {}) {
    return render(TWYSIWYGTextInput, {
        props: {
            'title': 'Beschrijving',
            modelValue,
            'onUpdate:modelValue': onUpdate,
            'validator': null,
            ...props,
        },
        global: {
            provide: {
                $context: context,
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                    $isMobile: false,
                } as any,
            },
            directives: {
                tooltip: {},
            },
        },
    });
}

/**
 * Feeds every update back into the input, like the v-model of a view
 */
function renderControlledInput(modelValue: TranslatedRichText, context?: object, props: { validator?: Validator } = {}) {
    const value = shallowRef(modelValue);
    const result = renderInput(modelValue, context, async (updated) => {
        value.value = updated;
        await result.rerender({ modelValue: updated });
    }, props);
    return { result, value };
}

function lastModelValue(result: ReturnType<typeof renderInput>) {
    return result.emitted<[TranslatedRichText]>('update:modelValue')?.at(-1)?.[0];
}

async function loadLanguages(languages = [Language.Dutch, Language.English]) {
    await I18nController.loadDefault({
        defaultCountry: Country.Belgium,
        defaultLanguage: Language.Dutch,
        preferredLanguage: Language.Dutch,
        country: Country.Belgium,
        locales: {
            [Country.Belgium]: languages,
        },
    });
}

function editors() {
    return Array.from(document.querySelectorAll<HTMLElement>('.t-wysiwyg-text-input .ProseMirror'));
}

test('TWYSIWYGTextInput shows one editor per language in the configured order', async () => {
    await loadLanguages();
    const result = renderInput(new TranslatedRichText({
        [Language.English]: RichText.create({ text: 'Hello', html: '<p>Hello</p>' }),
        [Language.Dutch]: RichText.create({ text: 'Hallo', html: '<p>Hallo</p>' }),
    }));

    await vi.waitFor(() => {
        expect(editors().map(e => e.textContent)).toEqual(['Hallo', 'Hello']);
    });
    expect(Array.from(document.querySelectorAll('.t-wysiwyg-text-input > span')).map(s => s.textContent?.trim())).toEqual(['NL', 'EN']);
    await result.unmount();
});

test('TWYSIWYGTextInput keeps the editor of a cleared language, so its text can be rewritten', async () => {
    await loadLanguages();
    const { result, value } = renderControlledInput(new TranslatedRichText({
        [Language.Dutch]: RichText.create({ text: 'Hallo', html: '<p>Hallo</p>' }),
        [Language.English]: RichText.create({ text: 'Hello', html: '<p>Hello</p>' }),
    }));

    await vi.waitFor(() => expect(editors()).toHaveLength(2));
    for (const [index, language] of [Language.English, Language.Dutch].entries()) {
        const editor = editors()[1 - index];
        await userEvent.fill(editor, '');
        await vi.waitFor(() => expect(value.value.getIfExists(language)?.text).toBe(''));

        expect(editors()[1 - index]).toBe(editor);
        expect(document.activeElement).toBe(editor);
        await userEvent.keyboard('Nieuw');
        await vi.waitFor(() => expect(value.value.getIfExists(language)?.text).toBe('Nieuw'));
    }
    expect(value.value.languages).toEqual([Language.Dutch, Language.English]);
    await result.unmount();
});

test('TWYSIWYGTextInput edits an untranslated value without adding languages', async () => {
    await loadLanguages();
    const result = renderInput(new TranslatedRichText(RichText.create({ text: 'Hallo', html: '<p>Hallo</p>' })));

    await vi.waitFor(() => expect(editors().map(e => e.textContent)).toEqual(['Hallo']));
    await userEvent.fill(editors()[0], 'Dag');

    await vi.waitFor(() => {
        const value = lastModelValue(result);
        expect(value?.isDefault).toBe(true);
        expect(value?.text).toBe('Dag');
    });
    await result.unmount();
});

test('TWYSIWYGTextInput shows every language of a translated text when only one is available', async () => {
    await loadLanguages([Language.Dutch]);
    const { result, value } = renderControlledInput(new TranslatedRichText({
        [Language.French]: RichText.create({ text: 'Bonjour', html: '<p>Bonjour</p>' }),
        [Language.Dutch]: RichText.create({ text: 'Hallo', html: '<p>Hallo</p>' }),
    }));

    await vi.waitFor(() => expect(editors().map(e => e.textContent)).toEqual(['Hallo', 'Bonjour']));

    // Readers would get the French text, so it has to stay visible
    await userEvent.fill(editors()[0], '');
    await vi.waitFor(() => expect(value.value.getIfExists(Language.Dutch)?.text).toBe(''));
    expect(editors().map(e => e.textContent)).toEqual(['', 'Bonjour']);
    await result.unmount();
});

test('TWYSIWYGTextInput keeps showing a language that is not available next to one that is', async () => {
    await loadLanguages();
    const result = renderInput(new TranslatedRichText({
        [Language.French]: RichText.create({ text: 'Bonjour', html: '<p>Bonjour</p>' }),
        [Language.Dutch]: RichText.create({}),
    }));
    await vi.waitFor(() => expect(editors().map(e => e.textContent)).toEqual(['', 'Bonjour']));
    expect(editors().map(e => e.getAttribute('aria-label'))).toEqual(['Beschrijving (NL)', 'Beschrijving (FR)']);
    await result.unmount();
});

test('TWYSIWYGTextInput shows a text that was changed outside the editor', async () => {
    await loadLanguages();
    const text = reactive(RichText.create({ text: 'Hallo', html: '<p>Hallo</p>' })) as RichText;
    const { result, value } = renderControlledInput(new TranslatedRichText({ [Language.Dutch]: text }));
    await vi.waitFor(() => expect(editors().map(e => e.textContent)).toEqual(['Hallo']));
    const editor = editors()[0];

    // What happens to the edited structure after a save
    text.deepSet(RichText.create({ text: 'Van een collega', html: '<p>Van een collega</p>' }));
    await vi.waitFor(() => expect(editor.textContent).toBe('Van een collega'));

    await userEvent.click(editor);
    await userEvent.keyboard('{End}!');
    await vi.waitFor(() => expect(value.value.getIfExists(Language.Dutch)?.text).toBe('Van een collega!'));
    expect(editors()).toEqual([editor]);
    await result.unmount();
});

test('TWYSIWYGTextInput edits a translation that is not an available language', async () => {
    await loadLanguages([Language.Dutch, Language.English]);
    const { result, value } = renderControlledInput(new TranslatedRichText({
        [Language.French]: RichText.create({ text: 'Bonjour', html: '<p>Bonjour</p>' }),
    }));
    await vi.waitFor(() => expect(editors().map(e => e.textContent)).toEqual(['Bonjour']));
    const editor = editors()[0];
    await userEvent.click(editor);
    await userEvent.keyboard('{End} Marie');

    await vi.waitFor(() => expect(value.value.getIfExists(Language.French)?.text).toBe('Bonjour Marie'));
    expect(value.value.languages).toEqual([Language.French]);
    expect(editors()).toEqual([editor]);
    expect(document.activeElement).toBe(editor);
    await result.unmount();
});

/**
 * Opens the language menu and returns the item that starts the automatic translation
 */
async function openTranslateItem(): Promise<ContextMenuItem | undefined> {
    const owner = {};
    const presented = new Promise<ContextMenuItem[]>((resolve) => {
        ModalStackEventBus.addListener(owner, 'present', (options) => {
            const component = ('components' in options ? options.components[0] : options) as ComponentWithProperties;
            resolve((component.properties.menu as ContextMenu).items.flat());
            return Promise.resolve();
        });
    });
    (document.querySelector('button.icon.translate') as HTMLButtonElement).click();
    try {
        return (await presented).find(item => item.icon === 'wand');
    } finally {
        ModalStackEventBus.removeListener(owner);
    }
}

function doc(text: string) {
    return { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] };
}

function translationContext(
    translate: (request: TranslateRequest) => Promise<void> = () => Promise.resolve(),
    getBody: (language: Language) => unknown = language => doc(`${language}: vertaald`),
) {
    return {
        auth: { hasPlatformFullAccess: () => true },
        authenticatedServer: {
            request: async (options: { body: TranslateRequest }) => {
                await translate(options.body);
                return { data: TranslateResponse.create({
                    translations: new Map(options.body.targetLanguages.map(language => [language, new Map<string, any>([['body', getBody(language)]])])),
                }) };
            },
        },
    };
}

function gate() {
    let release = () => {};
    const opened = new Promise<void>((resolve) => {
        release = resolve;
    });
    return { opened, release: () => release() };
}

test('TWYSIWYGTextInput fills the other languages with an automatic translation', async () => {
    await loadLanguages();
    const requests: TranslateRequest[] = [];
    const result = renderInput(
        new TranslatedRichText({ [Language.Dutch]: RichText.create({ text: 'Hallo', html: '<p>Hallo</p>' }) }),
        translationContext((request) => {
            requests.push(request);
            return Promise.resolve();
        }, language => doc(`${language}: Hallo`)),
    );

    await vi.waitFor(() => expect(editors()).toHaveLength(1));
    const item = await openTranslateItem();
    expect(item).toBeDefined();
    await item!.action!();

    await vi.waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0].sourceLanguage).toBe(Language.Dutch);
    expect(requests[0].targetLanguages).toEqual([Language.English]);
    expect(requests[0].inputs.get('body')).toEqual(doc('Hallo'));

    await vi.waitFor(() => {
        const value = lastModelValue(result);
        expect(value?.languages).toEqual([Language.Dutch, Language.English]);
        expect(value?.getIfExists(Language.English)?.text).toBe('en: Hallo');
        expect(value?.getIfExists(Language.English)?.html).toBe('<p>en: Hallo</p>');
    });
    await result.unmount();
});

test('TWYSIWYGTextInput shows a new translation in an editor that already had text', async () => {
    await loadLanguages();
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
    const { result, value } = renderControlledInput(new TranslatedRichText({
        [Language.Dutch]: RichText.create({ text: 'Hallo', html: '<p>Hallo</p>' }),
        [Language.English]: RichText.create({ text: 'Old', html: '<p>Old</p>' }),
    }), translationContext());

    await vi.waitFor(() => expect(editors()).toHaveLength(2));
    const dutchEditor = editors()[0];
    await (await openTranslateItem())!.action!();

    await vi.waitFor(() => expect(editors().map(e => e.textContent)).toEqual(['Hallo', 'en: vertaald']));
    expect(value.value.getIfExists(Language.English)?.text).toBe('en: vertaald');
    expect(editors()[0]).toBe(dutchEditor);
    confirm.mockRestore();
    await result.unmount();
});

test('TWYSIWYGTextInput keeps what is typed while a translation is running', async () => {
    await loadLanguages();
    const { opened, release } = gate();
    let started = false;
    const show = vi.spyOn(Toast.prototype, 'show').mockClear();
    const { result, value } = renderControlledInput(new TranslatedRichText({
        [Language.Dutch]: RichText.create({ text: 'Hallo', html: '<p>Hallo</p>' }),
    }), translationContext(() => {
        started = true;
        return opened;
    }));

    await vi.waitFor(() => expect(editors()).toHaveLength(1));
    await (await openTranslateItem())!.action!();
    await vi.waitFor(() => expect(started).toBe(true));
    await userEvent.fill(editors()[0], 'Hallo daar');
    release();

    await vi.waitFor(() => expect(value.value.getIfExists(Language.English)?.text).toBe('en: vertaald'));
    expect(value.value.getIfExists(Language.Dutch)?.text).toBe('Hallo daar');
    // The spinner, the success message and the advice to check the translation
    expect(show).toHaveBeenCalledTimes(3);
    vi.restoreAllMocks();
    await result.unmount();
});

test('TWYSIWYGTextInput does not overwrite a translation that is typed while a translation is running', async () => {
    await loadLanguages([Language.Dutch, Language.English, Language.French]);
    const show = vi.spyOn(Toast.prototype, 'show').mockClear();
    const { opened, release } = gate();
    let started = false;
    const { result, value } = renderControlledInput(new TranslatedRichText({
        [Language.Dutch]: RichText.create({ text: 'Hallo', html: '<p>Hallo</p>' }),
        [Language.English]: RichText.create({}),
    }), translationContext(() => {
        started = true;
        return opened;
    }));

    await vi.waitFor(() => expect(editors()).toHaveLength(2));
    const action = (await openTranslateItem())!.action!();
    await vi.waitFor(() => expect(started).toBe(true));
    await userEvent.fill(editors()[1], 'Typed');
    release();
    await action;
    await vi.waitFor(() => expect(value.value.getIfExists(Language.French)?.text).toBe('fr: vertaald'));

    expect(value.value.getIfExists(Language.English)?.text).toBe('Typed');
    expect(editors().map(e => e.textContent)).toEqual(['Hallo', 'Typed', 'fr: vertaald']);
    // The user is told which language was skipped
    const messages = show.mock.contexts.map(toast => (toast as Toast).message);
    expect(messages.filter(message => message.includes('niet toegepast'))).toEqual([expect.stringContaining('Engels')]);
    vi.restoreAllMocks();
    await result.unmount();
});

test('TWYSIWYGTextInput keeps the text when it is marked as untranslated while a translation is running', async () => {
    await loadLanguages();
    const { opened, release } = gate();
    let started = false;
    const dutch = RichText.create({ text: 'Hallo', html: '<p>Hallo</p>' });
    const { result, value } = renderControlledInput(new TranslatedRichText({ [Language.Dutch]: dutch }), translationContext(() => {
        started = true;
        return opened;
    }));

    await vi.waitFor(() => expect(editors()).toHaveLength(1));
    await (await openTranslateItem())!.action!();
    await vi.waitFor(() => expect(started).toBe(true));
    value.value = new TranslatedRichText(dutch);
    await result.rerender({ modelValue: value.value });
    release();
    await new Promise(resolve => setTimeout(resolve, 200));

    expect(value.value.isDefault).toBe(true);
    expect(value.value.text).toBe('Hallo');
    await result.unmount();
});

describe('TWYSIWYGTextInput automatic translation', () => {
    const texts = (dutch: string, english?: string) => new TranslatedRichText({
        [Language.Dutch]: RichText.create({ text: dutch, html: `<p>${dutch}</p>` }),
        ...(english === undefined ? {} : { [Language.English]: RichText.create({ text: english, html: `<p>${english}</p>` }) }),
    });

    test.each([
        ['an empty text node', { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '' }] }] }],
        ['an unknown node', { type: 'doc', content: [{ type: 'unknown' }] }],
        ['no content', { type: 'doc' }],
        ['only blank lines', { type: 'doc', content: [{ type: 'paragraph' }, { type: 'paragraph' }] }],
        ['a string', 'Hello'],
    ])('keeps the translation when the answer has %s', async (_, body) => {
        await loadLanguages();
        vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
        const success = vi.spyOn(Toast, 'success');
        const error = vi.spyOn(Toast, 'error');
        const { result, value } = renderControlledInput(texts('Hallo', 'Hello'), translationContext(undefined, () => body));

        await vi.waitFor(() => expect(editors()).toHaveLength(2));
        await (await openTranslateItem())!.action!();
        await vi.waitFor(() => expect(error).toHaveBeenCalledOnce());

        expect(success).not.toHaveBeenCalled();
        expect(value.value.getIfExists(Language.English)?.text).toBe('Hello');
        vi.restoreAllMocks();
        await result.unmount();
    });

    test('stores the languages that were translated when another one failed', async () => {
        await loadLanguages([Language.Dutch, Language.English, Language.French]);
        const error = vi.spyOn(Toast, 'error');
        const { result, value } = renderControlledInput(texts('Hallo'), translationContext(undefined, language => language === Language.French ? { type: 'doc' } : doc('Hello')));

        await vi.waitFor(() => expect(editors()).toHaveLength(1));
        await (await openTranslateItem())!.action!();
        await vi.waitFor(() => expect(value.value.languages).toEqual([Language.Dutch, Language.English]));
        expect(error).toHaveBeenCalledOnce();
        vi.restoreAllMocks();
        await result.unmount();
    });

    test('keeps everything when the request fails', async () => {
        await loadLanguages();
        const fromError = vi.spyOn(Toast, 'fromError');
        const { result, value } = renderControlledInput(texts('Hallo'), translationContext(() => Promise.reject(new Error('Failed'))));

        await vi.waitFor(() => expect(editors()).toHaveLength(1));
        await (await openTranslateItem())!.action!();
        await vi.waitFor(() => expect(fromError).toHaveBeenCalledOnce());
        expect(value.value.languages).toEqual([Language.Dutch]);

        // It can be tried again
        expect((await openTranslateItem())!.disabled).toBe(false);
        vi.restoreAllMocks();
        await result.unmount();
    });

    test('does not translate when overwriting is not confirmed', async () => {
        await loadLanguages();
        const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(false);
        const request = vi.fn(() => Promise.resolve());
        const { result, value } = renderControlledInput(texts('Hallo', 'Hello'), translationContext(request));

        await vi.waitFor(() => expect(editors()).toHaveLength(2));
        await (await openTranslateItem())!.action!();
        await vi.waitFor(() => expect(confirm).toHaveBeenCalledOnce());
        await new Promise(resolve => setTimeout(resolve, 50));

        expect(request).not.toHaveBeenCalled();
        expect(value.value.getIfExists(Language.English)?.text).toBe('Hello');
        vi.restoreAllMocks();
        await result.unmount();
    });

    test('does not say it was translated when the view was closed in the meantime', async () => {
        await loadLanguages();
        const success = vi.spyOn(Toast, 'success');
        const show = vi.spyOn(Toast.prototype, 'show');
        const { opened, release } = gate();
        const request = vi.fn(() => opened);
        const { result, value } = renderControlledInput(texts('Hallo'), translationContext(request));

        await vi.waitFor(() => expect(editors()).toHaveLength(1));
        await (await openTranslateItem())!.action!();
        await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
        await result.unmount();
        release();

        // The spinner, and the message that it was not applied
        await vi.waitFor(() => expect(show).toHaveBeenCalledTimes(2));
        expect(success).not.toHaveBeenCalled();
        expect(value.value.languages).toEqual([Language.Dutch]);
        vi.restoreAllMocks();
    });

    test('runs one translation at a time', async () => {
        await loadLanguages();
        const { opened, release } = gate();
        const request = vi.fn(() => opened);
        const { result, value } = renderControlledInput(texts('Hallo'), translationContext(request));

        await vi.waitFor(() => expect(editors()).toHaveLength(1));
        const item = (await openTranslateItem())!;
        await item.action!();
        await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());

        expect((await openTranslateItem())!.disabled).toBe(true);
        await item.action!();
        release();
        await vi.waitFor(() => expect(value.value.getIfExists(Language.English)?.text).toBe('en: vertaald'));
        expect(request).toHaveBeenCalledOnce();
        expect((await openTranslateItem())!.disabled).toBe(false);
        await result.unmount();
    });

    test('does not translate from a language with only blank lines', async () => {
        await loadLanguages();
        const requests: TranslateRequest[] = [];
        const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
        const { result, value } = renderControlledInput(new TranslatedRichText({
            [Language.Dutch]: RichText.create({ text: '\n\n', html: '<p></p><p></p>' }),
            [Language.English]: RichText.create({ text: 'Hello', html: '<p>Hello</p>' }),
        }), translationContext((request) => {
            requests.push(request);
            return Promise.resolve();
        }));

        await vi.waitFor(() => expect(editors()).toHaveLength(2));
        await (await openTranslateItem())!.action!();
        await vi.waitFor(() => expect(value.value.getIfExists(Language.Dutch)?.text).toBe('nl: vertaald'));
        expect(requests[0].sourceLanguage).toBe(Language.English);
        expect(value.value.getIfExists(Language.English)?.text).toBe('Hello');
        // There was nothing to overwrite
        expect(confirm).not.toHaveBeenCalled();
        vi.restoreAllMocks();
        await result.unmount();
    });

    test('keeps the layout of the text', async () => {
        await loadLanguages();
        const requests: TranslateRequest[] = [];
        const { result } = renderControlledInput(new TranslatedRichText({
            [Language.Dutch]: RichText.create({ text: 'Titel\n\nTekst', html: '<h2>Titel</h2><p><strong>Tekst</strong></p>' }),
        }), translationContext((request) => {
            requests.push(request);
            return Promise.resolve();
        }));

        await vi.waitFor(() => expect(editors()).toHaveLength(1));
        await (await openTranslateItem())!.action!();
        await vi.waitFor(() => expect(requests).toHaveLength(1));
        expect(requests[0].inputs.get('body')).toEqual({
            type: 'doc',
            content: [
                { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Titel' }] },
                { type: 'paragraph', content: [{ type: 'text', text: 'Tekst', marks: [{ type: 'bold' }] }] },
            ],
        });
        await result.unmount();
    });

    test('keeps a translation while typing in it', async () => {
        await loadLanguages();
        const { result, value } = renderControlledInput(texts('Hallo'), translationContext());

        await vi.waitFor(() => expect(editors()).toHaveLength(1));
        await (await openTranslateItem())!.action!();
        await vi.waitFor(() => expect(editors()).toHaveLength(2));
        await userEvent.click(editors()[1]);
        await userEvent.keyboard('{End}!');

        await vi.waitFor(() => expect(value.value.getIfExists(Language.English)?.text).toBe('en: vertaald!'));
        expect(value.value.getIfExists(Language.Dutch)?.text).toBe('Hallo');
        await result.unmount();
    });

    test('does not bring back a language that was removed while a translation is running', async () => {
        await loadLanguages();
        const { opened, release } = gate();
        const request = vi.fn(() => opened);
        const show = vi.spyOn(Toast.prototype, 'show').mockClear();
        const { result, value } = renderControlledInput(new TranslatedRichText({
            [Language.Dutch]: RichText.create({ text: 'Hallo', html: '<p>Hallo</p>' }),
            [Language.English]: RichText.create({}),
        }), translationContext(request));

        await vi.waitFor(() => expect(editors()).toHaveLength(2));
        await (await openTranslateItem())!.action!();
        await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
        value.value = texts('Hallo');
        await result.rerender({ modelValue: value.value });
        release();

        // The spinner, and the message that it was not applied
        await vi.waitFor(() => expect(show).toHaveBeenCalledTimes(2));
        expect(value.value.languages).toEqual([Language.Dutch]);
        vi.restoreAllMocks();
        await result.unmount();
    });

    test.each([
        ['a relative link', { href: '/admin' }, '<p>Hello</p>'],
        ['a script', { href: 'javascript:alert(1)' }, '<p>Hello</p>'],
        ['another class', { href: 'https://www.stamhoofd.be', class: 'button', target: '_top' }, '<p><a target="_blank" rel="noopener noreferrer nofollow" href="https://www.stamhoofd.be">Hello</a></p>'],
    ])('applies the rules of the editor to an answer with %s', async (_, attrs, html) => {
        await loadLanguages();
        const body = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello', marks: [{ type: 'link', attrs }] }] }] };
        const dutch = RichText.create({ text: 'Hallo', html: html.replace('Hello', 'Hallo') });
        const { result, value } = renderControlledInput(new TranslatedRichText({ [Language.Dutch]: dutch }), translationContext(undefined, () => body));

        await vi.waitFor(() => expect(editors()).toHaveLength(1));
        await (await openTranslateItem())!.action!();
        await vi.waitFor(() => expect(value.value.getIfExists(Language.English)?.html).toBe(html));
        await result.unmount();
    });

    test.each([
        ['dropped a paragraph', '<p>Een</p><p>Twee</p>', '<p>One</p>'],
        ['dropped a list item', '<ul><li><p>Een</p></li><li><p>Twee</p></li></ul>', '<ul><li><p>One</p></li></ul>'],
        ['changed a title', '<h2>Een</h2>', '<h3>One</h3>'],
        ['changed a box', '<p class="warning-box">Een</p>', '<p class="info-box">One</p>'],
        ['changed a link', '<p><a href="https://www.stamhoofd.be">Een</a></p>', '<p><a href="https://www.example.com">One</a></p>'],
        ['dropped one of two equal links', '<p><a href="https://www.stamhoofd.be">Een</a></p><p><a href="https://www.stamhoofd.be">Twee</a></p>', '<p><a href="https://www.stamhoofd.be">One</a></p><p>Two</p>'],
    ])('refuses an answer that %s', async (_, html, answer) => {
        await loadLanguages();
        const error = vi.spyOn(Toast, 'error').mockClear();
        const { result, value } = renderControlledInput(new TranslatedRichText({
            [Language.Dutch]: RichText.create({ text: 'Een', html }),
        }), translationContext(undefined, () => richTextToJSON(RichText.create({ text: 'One', html: answer }))));

        await vi.waitFor(() => expect(editors()).toHaveLength(1));
        await (await openTranslateItem())!.action!();
        await vi.waitFor(() => expect(error).toHaveBeenCalledOnce());
        expect(value.value.languages).toEqual([Language.Dutch]);
        vi.restoreAllMocks();
        await result.unmount();
    });

    test('accepts an answer that spreads a link over several texts', async () => {
        await loadLanguages();
        const html = '<p><a href="https://www.stamhoofd.be">One <strong>two</strong></a></p>';
        const { result, value } = renderControlledInput(new TranslatedRichText({
            [Language.Dutch]: RichText.create({ text: 'Een', html: '<p><a href="https://www.stamhoofd.be">Een</a></p>' }),
        }), translationContext(undefined, () => richTextToJSON(RichText.create({ text: 'One two', html }))));

        await vi.waitFor(() => expect(editors()).toHaveLength(1));
        await (await openTranslateItem())!.action!();
        await vi.waitFor(() => expect(value.value.getIfExists(Language.English)?.text).toBe('One two'));
        await result.unmount();
    });

    test('accepts an answer with other whitespace in a blank paragraph', async () => {
        await loadLanguages();
        const { result, value } = renderControlledInput(new TranslatedRichText({
            [Language.Dutch]: RichText.create({ text: 'Een', html: '<p>Een</p><p>&nbsp;</p>' }),
        }), translationContext());

        await vi.waitFor(() => expect(editors()).toHaveLength(1));
        await (await openTranslateItem())!.action!();
        await vi.waitFor(() => expect(value.value.getIfExists(Language.English)?.text).toBe('en: vertaald'));
        await result.unmount();
    });

    test.each([
        ['ends with a list', '<ul><li><p>Old</p></li></ul>'],
        ['was not written by this editor', '<ul><li>Old</li></ul>'],
    ])('still applies a translation after a click in a text that %s', async (_, html) => {
        await loadLanguages();
        const list = (text: string) => RichText.create({ text, html: `<ul><li><p>${text}</p></li></ul>` });
        const { opened, release } = gate();
        const request = vi.fn(() => opened);
        vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
        const { result, value } = renderControlledInput(new TranslatedRichText({
            [Language.Dutch]: list('Een'),
            [Language.English]: RichText.create({ text: 'Old', html }),
        }), translationContext(request, () => richTextToJSON(list('One'))));

        await vi.waitFor(() => expect(editors()).toHaveLength(2));
        await (await openTranslateItem())!.action!();
        await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
        await userEvent.click(editors()[1]);
        // The editor added a paragraph
        await vi.waitFor(() => expect(value.value.getIfExists(Language.English)?.html).toMatch(/<p><\/p>$/));
        release();

        await vi.waitFor(() => expect(value.value.getIfExists(Language.English)?.text).toContain('One'));
        vi.restoreAllMocks();
        await result.unmount();
    });

    test('is not applied when the language of the text is removed in the meantime', async () => {
        await loadLanguages();
        const { opened, release } = gate();
        const request = vi.fn(() => opened);
        const show = vi.spyOn(Toast.prototype, 'show').mockClear();
        vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
        const { result, value } = renderControlledInput(texts('Hallo', 'Hello'), translationContext(request));

        await vi.waitFor(() => expect(editors()).toHaveLength(2));
        await (await openTranslateItem())!.action!();
        await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
        value.value = value.value.patch(new TranslatedRichTextPatch({ [Language.Dutch]: null }));
        await result.rerender({ modelValue: value.value });
        release();

        await vi.waitFor(() => expect(show).toHaveBeenCalledTimes(2));
        expect(value.value.getIfExists(Language.English)?.text).toBe('Hello');
        vi.restoreAllMocks();
        await result.unmount();
    });

    test('can not be saved while a translation is running', async () => {
        await loadLanguages();
        const { opened, release } = gate();
        const validator = new Validator();
        const { result, value } = renderControlledInput(texts('Hallo'), translationContext(() => opened), { validator });

        await vi.waitFor(() => expect(editors()).toHaveLength(1));
        expect(await validator.validate()).toBe(true);
        await (await openTranslateItem())!.action!();
        await vi.waitFor(async () => expect(await validator.validate()).toBe(false));

        release();
        await vi.waitFor(() => expect(value.value.getIfExists(Language.English)?.text).toBe('en: vertaald'));
        await vi.waitFor(async () => expect(await validator.validate()).toBe(true));
        await result.unmount();
    });
});
