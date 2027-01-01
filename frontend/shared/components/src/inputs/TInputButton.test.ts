import { ComponentWithProperties, ComponentWithPropertiesInstance } from '@stamhoofd/browser-navigation';
import { LanguageHelper, RichText, TranslatedString } from '@stamhoofd/structures';
import { TranslatedRichText } from '@stamhoofd/structures/TranslatedRichText.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { Language } from '@stamhoofd/types/Language';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { ref } from 'vue';

import { CenteredMessage } from '../overlays/CenteredMessage';
import type { ContextMenu, ContextMenuItem } from '../overlays/ContextMenu';
import { ModalStackEventBus } from '../overlays/ModalStackEventBus';
import type { TranslateableValue } from './hooks/useListedLanguages';
import TInputButton from './TInputButton.vue';

afterEach(() => {
    vi.restoreAllMocks();
});

function setLanguages(languages = [Language.Dutch, Language.French, Language.English]) {
    TestUtils.setEnvironment('locales', { BE: languages });
}

function renderButton(modelValue: TranslateableValue, options: { platformAdmin?: boolean; translatable?: boolean; onTranslate?: () => void; onUpdate?: (value: TranslateableValue) => void } = {}) {
    return render(TInputButton, {
        props: {
            modelValue,
            'onTranslate': options.onTranslate,
            'onUpdate:modelValue': options.onUpdate,
        },
        global: {
            provide: {
                $context: { auth: { hasPlatformFullAccess: () => options.platformAdmin ?? false } },
                inputs_translatable: ref(options.translatable ?? true),
            },
            config: { globalProperties: { $t } as any },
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

test('the button has an accessible name', () => {
    setLanguages();
    const result = renderButton(new TranslatedString('Hallo'));
    expect(result.getByRole('button', { name: $t('%14d') }).query()).toBe(queryButton());
});

test('[Regression] a view of the navigation has the button by default', () => {
    setLanguages();
    render(ComponentWithPropertiesInstance, {
        props: { component: new ComponentWithProperties(TInputButton, { modelValue: new TranslatedString('Hallo') }) },
        global: {
            provide: { $context: null },
            config: { globalProperties: { $t } as any },
        },
    });
    expect(queryButton()).not.toBeNull();
});

const dutch = RichText.create({ html: '<p>Hallo</p>', text: 'Hallo' });

function findTranslateItem(items: ContextMenuItem[]) {
    return items.find(item => item.icon === 'wand');
}

test('is hidden when readers can not choose their language, unless there are translations to change', () => {
    setLanguages();
    renderButton(new TranslatedString('Taart'), { translatable: false });
    expect(queryButton()).toBeNull();

    renderButton(new TranslatedString({ nl: 'Taart', fr: 'Tarte' }), { translatable: false });
    expect(queryButton()).not.toBeNull();
});

test('offers AI translation of a rich text to a platform admin', async () => {
    setLanguages();
    renderButton(TranslatedRichText.create({ [Language.Dutch]: dutch }), { platformAdmin: true });
    expect(findTranslateItem(await openMenu())).toBeDefined();
});

test('hides AI translation for users without full platform access', async () => {
    setLanguages();
    renderButton(TranslatedRichText.create({ [Language.Dutch]: dutch }));
    expect(findTranslateItem(await openMenu())).toBeUndefined();
});

test('explains that AI translation first needs the language of an untranslated rich text', async () => {
    setLanguages();
    renderButton(TranslatedRichText.create(dutch), { platformAdmin: true });
    const item = findTranslateItem(await openMenu());
    expect(item?.disabled).toBe(true);
    expect(item?.description).toBeTruthy();
});

test('offers AI translation of a text in a language that is not available', async () => {
    setLanguages([Language.Dutch, Language.French]);
    renderButton(TranslatedRichText.create({ [Language.English]: dutch }), { platformAdmin: true });
    expect(findTranslateItem(await openMenu())?.disabled).toBe(false);
});

test('hides AI translation when there is no other language', async () => {
    setLanguages([Language.Dutch]);
    renderButton(TranslatedRichText.create({ [Language.Dutch]: dutch }), { platformAdmin: true });
    expect(findTranslateItem(await openMenu())).toBeUndefined();
});

test('hides AI translation while there is no text to translate', async () => {
    setLanguages();
    renderButton(TranslatedRichText.create(), { platformAdmin: true });
    expect(findTranslateItem(await openMenu())).toBeUndefined();
});

test('hides AI translation for a translated string', async () => {
    setLanguages();
    renderButton(new TranslatedString({ [Language.Dutch]: 'Hallo' }), { platformAdmin: true });
    expect(findTranslateItem(await openMenu())).toBeUndefined();
});

test('the AI translation item emits translate', async () => {
    setLanguages();
    const emitted: string[] = [];
    renderButton(TranslatedRichText.create({ [Language.Dutch]: dutch }), { platformAdmin: true, onTranslate: () => emitted.push('translate') });

    findTranslateItem(await openMenu())!.action!();

    expect(emitted).toEqual(['translate']);
});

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

describe.each(types)('the language menu of a $name', ({ name, create }) => {
    async function choose(texts: Texts, item: () => string, { confirmed = true, languages }: { confirmed?: boolean; languages?: Language[] } = {}) {
        setLanguages(languages);
        const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(confirmed);
        const callsBefore = confirm.mock.calls.length;
        const updates: TranslateableValue[] = [];
        const result = renderButton(create(texts), { onUpdate: value => updates.push(value) });
        await (await openMenu()).find(i => i.name === item())!.action!();
        await result.unmount();

        const value = updates.at(-1);
        return {
            confirmed: confirm.mock.calls.length > callsBefore,
            texts: !value || value.isDefault
                ? value?.toString()
                : Object.fromEntries(value.languages.map(language => [language, value.getIfExists(language)!.toString()])),
        };
    }
    // Functions, because the texts are only loaded when a test runs
    const french = () => LanguageHelper.getName(Language.French);
    const noTranslation = () => $t('%14n');

    // Only a long text that can't be restored has to be confirmed
    const isRichText = name === 'TranslatedRichText';

    test('keeps an untranslated text in the chosen language', async () => {
        expect(await choose('Bonjour', french)).toEqual({ texts: { fr: 'Bonjour' }, confirmed: false });
    });

    test('adds an empty language and keeps the others', async () => {
        expect(await choose({ nl: 'Hallo' }, french)).toEqual({ texts: { nl: 'Hallo', fr: '' }, confirmed: false });
    });

    test('removes only the chosen language', async () => {
        expect(await choose({ nl: 'Hallo', fr: 'Bonjour' }, french)).toEqual({ texts: { nl: 'Hallo' }, confirmed: isRichText });
        expect(await choose({ nl: 'Hallo', fr: '' }, french)).toMatchObject({ texts: { nl: 'Hallo' } });
    });

    test('removes a language when it is not available', async () => {
        const languages = [Language.Dutch];
        expect(await choose({ nl: 'Hallo', fr: 'Bonjour' }, french, { languages })).toMatchObject({ texts: { nl: 'Hallo' } });
    });

    test('keeps the text of the last language as untranslated', async () => {
        expect(await choose({ fr: 'Bonjour' }, french)).toEqual({ texts: 'Bonjour', confirmed: false });
    });

    test('keeps the only text without a language when the interface language is still empty', async () => {
        expect(await choose({ [$getLanguage()]: '', fr: 'Bonjour' }, noTranslation)).toEqual({ texts: 'Bonjour', confirmed: false });
    });

    test.runIf(isRichText)('changes nothing when the user does not confirm', async () => {
        for (const item of [french, noTranslation]) {
            expect(await choose({ nl: 'Hallo', fr: 'Bonjour' }, item, { confirmed: false })).toEqual({ texts: undefined, confirmed: true });
        }
    });
});
