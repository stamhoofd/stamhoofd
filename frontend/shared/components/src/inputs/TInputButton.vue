<template>
    <template v-if="hasLanguages">
        <button class="button icon translate small gray" type="button" @click="showMenu" />
    </template>
</template>

<script setup lang="ts" generic="T extends TranslateableValue">
import { LanguageHelper, RichText, TranslatedRichText, TranslatedRichTextPatch, TranslatedString } from '@stamhoofd/structures';
import type { Language } from '@stamhoofd/types/Language';
import type { TranslateableValue } from './hooks/useEditorContext';
import { ContextMenu, ContextMenuItem } from '../overlays/ContextMenu';
import { I18nController } from '@stamhoofd/frontend-i18n/I18nController';
import { useSwitchLanguage } from '../views/hooks/useSwitchLanguage';

const value = defineModel<T>({ required: true });
const { hasLanguages } = useSwitchLanguage();

function untranslated(): TranslateableValue {
    const v: TranslateableValue = value.value;
    if (v instanceof TranslatedRichText) {
        return new TranslatedRichText(v.toRichText());
    }
    return new TranslatedString(v.toString());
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

async function showMenu(event: MouseEvent) {
    const menu = new ContextMenu([
        [
            new ContextMenuItem({
                name: $t('%14n'),
                selected: value.value.isDefault,
                action: () => {
                    value.value = untranslated() as T;
                },
            }),
        ],
        I18nController.shared.availableLanguages.map(lang => new ContextMenuItem({
            name: LanguageHelper.getName(lang),
            selected: value.value.languages.includes(lang),
            action: () => {
                const included = value.value.languages.includes(lang);
                if (!included) {
                    value.value = withLanguage(lang) as T;
                } else {
                    if (value.value.languages.length > 1) {
                        // Remove the language
                        value.value = withoutLanguage(lang) as T;
                    } else {
                        // Set as untranslated
                        value.value = untranslated() as T;
                    }
                }
                return false; // Do not close
            },
        })),
    ]);
    await menu.show({
        button: event.currentTarget as HTMLButtonElement,
    });
}

</script>
