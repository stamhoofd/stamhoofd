<template>
    <template v-if="hasLanguages || value.languages.length > 0">
        <button class="button icon translate small gray" type="button" :aria-label="$t('%14d')" @click="showMenu" />
    </template>
</template>

<script setup lang="ts" generic="T extends TranslateableValue">
import { LanguageHelper, RichText, TranslatedString } from '@stamhoofd/structures';
import { TranslatedRichText, TranslatedRichTextPatch } from '@stamhoofd/structures/TranslatedRichText.js';
import type { Language } from '@stamhoofd/types/Language';
import { getSelectableLanguages } from './hooks/useListedLanguages';
import type { TranslateableValue } from './hooks/useListedLanguages';
import { Formatter } from '@stamhoofd/utility';
import { CenteredMessage } from '../overlays/CenteredMessage';
import { ContextMenu, ContextMenuItem } from '../overlays/ContextMenu';
import { useSwitchLanguage } from '../views/hooks/useSwitchLanguage';

const value = defineModel<T>({ required: true });
const { hasLanguages } = useSwitchLanguage();

function untranslated(): TranslateableValue {
    const v: TranslateableValue = value.value;
    if (v instanceof TranslatedRichText) {
        return new TranslatedRichText(v.toRichText());
    }
    // The interface language can still be empty
    return new TranslatedString(v.toString() || (v.languages.map(lang => v.getIfExists(lang)).find(text => text) ?? ''));
}

function withLanguage(lang: Language): TranslateableValue {
    // On an untranslated value, getIfExists returns the untranslated content and patch converts it into a language map
    const v: TranslateableValue = value.value;
    if (v instanceof TranslatedRichText) {
        return v.patch(new TranslatedRichTextPatch({ [lang]: v.getIfExists(lang) ?? RichText.create({}) }));
    }
    return v.patch({ [lang]: v.getIfExists(lang) ?? '' });
}

function withoutLanguage(lang: Language): TranslateableValue {
    const v: TranslateableValue = value.value;
    if (v instanceof TranslatedRichText) {
        return v.patch(new TranslatedRichTextPatch({ [lang]: null }));
    }
    return v.patch({ [lang]: null });
}

/**
 * A rich text can be long and can't be restored, so the user has to confirm that it is removed
 */
async function confirmRemoval(languages: Language[]) {
    const v: TranslateableValue = value.value;
    const removed = v instanceof TranslatedRichText ? languages.filter(lang => !(v.getIfExists(lang)?.isEmpty ?? true)) : [];
    return removed.length === 0 || await CenteredMessage.confirm({
        title: $t('Vertaling verwijderen?'),
        description: $t('Je verwijdert de tekst in het {languages}.', { languages: Formatter.joinLast(removed.map(lang => LanguageHelper.getName(lang)), ', ', ' ' + $t('%M1') + ' ') }),
        confirmText: $t('%CJ'),
        destructive: true,
    });
}

async function showMenu(event: MouseEvent) {
    const menu = new ContextMenu([
        [
            new ContextMenuItem({
                name: $t('%14n'),
                selected: value.value.isDefault,
                action: async () => {
                    const v: TranslateableValue = value.value;
                    if (v instanceof TranslatedRichText && !await confirmRemoval(v.languages.filter(lang => v.getIfExists(lang) !== v.toRichText()))) {
                        return;
                    }
                    value.value = untranslated() as T;
                },
            }),
        ],
        getSelectableLanguages(value.value).map(lang => new ContextMenuItem({
            name: LanguageHelper.getName(lang),
            selected: value.value.languages.includes(lang),
            action: async () => {
                const included = value.value.languages.includes(lang);
                if (!included) {
                    value.value = withLanguage(lang) as T;
                } else {
                    if (value.value.languages.length > 1) {
                        // Remove the language
                        if (await confirmRemoval([lang])) {
                            value.value = withoutLanguage(lang) as T;
                        }
                    } else {
                        // Set as untranslated
                        value.value = untranslated() as T;
                    }
                }
            },
        })),
    ]);
    await menu.show({
        button: event.currentTarget as HTMLButtonElement,
    });
}

</script>
