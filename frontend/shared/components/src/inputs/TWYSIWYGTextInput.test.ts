import { I18nController } from '@stamhoofd/frontend-i18n/I18nController';
import { RichText } from '@stamhoofd/structures';
import { TranslatedRichText } from '@stamhoofd/structures/TranslatedRichText.js';
import { Country } from '@stamhoofd/types/Country';
import { Language } from '@stamhoofd/types/Language';
import { userEvent } from 'vitest/browser';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { reactive, shallowRef } from 'vue';

import TWYSIWYGTextInput from './TWYSIWYGTextInput.vue';

function renderInput(modelValue: TranslatedRichText, onUpdate?: (value: TranslatedRichText) => unknown) {
    return render(TWYSIWYGTextInput, {
        props: {
            'title': 'Beschrijving',
            modelValue,
            'onUpdate:modelValue': onUpdate,
        },
        global: {
            provide: {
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
function renderControlledInput(modelValue: TranslatedRichText) {
    const value = shallowRef(modelValue);
    const result = renderInput(modelValue, async (updated) => {
        value.value = updated;
        await result.rerender({ modelValue: updated });
    });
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
