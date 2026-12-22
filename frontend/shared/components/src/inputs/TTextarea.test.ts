import { I18nController } from '@stamhoofd/frontend-i18n/I18nController';
import { TranslatedString } from '@stamhoofd/structures';
import { Language } from '@stamhoofd/types/Language';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h, ref } from 'vue';
import { EditorContext } from './hooks/useEditorContext';
import TTextarea from './TTextarea.vue';

function renderTextarea(initial: TranslatedString) {
    const value = ref(initial);
    const screen = render(() => h(TTextarea, {
        'title': 'Beschrijving',
        'placeholder': 'Optioneel',
        'modelValue': value.value,
        'onUpdate:modelValue': (newValue: TranslatedString) => {
            value.value = newValue;
        },
    }), {
        global: {
            provide: { 'editor-context': new EditorContext(), '$context': null },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
            directives: { tooltip: {} },
        },
    });
    return { screen, value };
}

afterEach(() => {
    vi.restoreAllMocks();
});

test('typing replaces a text without translations', async () => {
    const { screen, value } = renderTextarea(TranslatedString.create('Oude tekst'));

    const textarea = screen.getByRole('textbox', { name: 'Beschrijving' });
    await expect.element(textarea).toHaveValue('Oude tekst');
    expect(textarea.element().getAttribute('placeholder')).toBe('Optioneel');

    await textarea.fill('Nieuwe tekst\nop twee regels');
    expect(value.value.toString()).toBe('Nieuwe tekst\nop twee regels');
    expect(value.value.isDefault).toBe(true);
});

test('shows a named textarea per language and only changes that language', async () => {
    vi.spyOn(I18nController.shared, 'availableLanguages', 'get').mockReturnValue([Language.Dutch, Language.English]);
    const { screen, value } = renderTextarea(TranslatedString.create({ [Language.Dutch]: 'Nederlandse tekst', [Language.English]: 'English text' }));

    await expect.element(screen.getByRole('textbox', { name: 'Beschrijving (NL)' })).toHaveValue('Nederlandse tekst');
    const english = screen.getByRole('textbox', { name: 'Beschrijving (EN)' });
    await expect.element(english).toHaveValue('English text');

    await english.fill('Other text');
    expect(value.value.getIfExists(Language.English)).toBe('Other text');
    expect(value.value.getIfExists(Language.Dutch)).toBe('Nederlandse tekst');
});
