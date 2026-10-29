import type { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { LanguageHelper, RichText, TranslatedRichText, TranslatedString } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { Language } from '@stamhoofd/types/Language';
import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';

import type { ContextMenu, ContextMenuItem } from '../overlays/ContextMenu';
import { ModalStackEventBus } from '../overlays/ModalStackEventBus';
import type { TranslateableValue } from './hooks/useEditorContext';
import TInputButton from './TInputButton.vue';

const dutch = RichText.create({ html: '<p>Hallo</p>', text: 'Hallo' });

function enableMultipleLanguages() {
    TestUtils.setEnvironment('locales', { BE: [Language.Dutch, Language.French, Language.English] });
}

function renderButton(modelValue: TranslateableValue, options: { onUpdate?: (value: TranslateableValue) => void } = {}) {
    render(TInputButton, {
        props: {
            modelValue,
            'onUpdate:modelValue': options.onUpdate,
        },
    });
}

function queryButton() {
    return document.querySelector('button.icon.translate') as HTMLButtonElement;
}

/**
 * Opening the menu presents a GeneralContextMenuView on the modal stack: capture it and return
 * the flattened menu items so the tests can assert on the menu without rendering it.
 */
async function openMenu(): Promise<ContextMenuItem[]> {
    const owner = {};
    const presented = new Promise<ContextMenuItem[]>((resolve) => {
        ModalStackEventBus.addListener(owner, 'present', (options) => {
            const component = ('components' in options ? options.components[0] : options) as ComponentWithProperties;
            resolve((component.properties.menu as ContextMenu).items.flat());
            return Promise.resolve();
        });
    });
    queryButton().click();
    try {
        return await presented;
    } finally {
        ModalStackEventBus.removeListener(owner);
    }
}

type Texts = string | { [key in Language]?: string };

function richText(text: string) {
    return RichText.create({ html: `<p>${text}</p>`, text });
}

const types = [
    {
        name: 'TranslatedString',
        create: (texts: Texts) => new TranslatedString(texts),
    },
    {
        name: 'TranslatedRichText',
        create: (texts: Texts) => new TranslatedRichText(
            typeof texts === 'string'
                ? richText(texts)
                : Object.fromEntries(Object.entries(texts).map(([language, text]) => [language, richText(text)])),
        ),
    },
];

describe.each(types)('the language menu of a $name', ({ create }) => {
    async function toggle(texts: Texts, language: Language) {
        enableMultipleLanguages();
        const updates: TranslateableValue[] = [];
        renderButton(create(texts), { onUpdate: value => updates.push(value) });
        (await openMenu()).find(item => item.name === LanguageHelper.getName(language))!.action!();

        expect(updates).toHaveLength(1);
        const value = updates[0];
        return value.isDefault
            ? value.toString()
            : Object.fromEntries(value.languages.map(language => [language, value.getIfExists(language)!.toString()]));
    }

    test('keeps an untranslated text in the chosen language', async () => {
        expect(await toggle('Bonjour', Language.French)).toEqual({ fr: 'Bonjour' });
    });

    test('adds an empty language and keeps the others', async () => {
        expect(await toggle({ nl: 'Hallo' }, Language.French)).toEqual({ nl: 'Hallo', fr: '' });
    });

    test('removes only the chosen language', async () => {
        expect(await toggle({ nl: 'Hallo', fr: 'Bonjour' }, Language.French)).toEqual({ nl: 'Hallo' });
    });

    test('keeps the text of the last language as untranslated', async () => {
        expect(await toggle({ fr: 'Bonjour' }, Language.French)).toBe('Bonjour');
    });
});

test('switching to no translation keeps the text when the interface language is still empty', async () => {
    enableMultipleLanguages();
    const updates: TranslateableValue[] = [];
    renderButton(TranslatedRichText.create({ [$getLanguage()]: RichText.create({}), [Language.French]: dutch }), { onUpdate: value => updates.push(value) });

    (await openMenu())[0].action!();

    expect((updates[0] as TranslatedRichText).isDefault).toBe(true);
    expect((updates[0] as TranslatedRichText).text).toBe('Hallo');
});
