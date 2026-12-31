import { I18nController } from '@stamhoofd/frontend-i18n/I18nController';
import type { TranslatedString } from '@stamhoofd/structures';
import type { TranslatedRichText } from '@stamhoofd/structures/TranslatedRichText.js';
import type { Language } from '@stamhoofd/types/Language';
import type { Ref } from 'vue';
import { computed } from 'vue';

export type TranslateableValue = TranslatedString | TranslatedRichText;

/**
 * The available languages, and the languages of the value that are not available (anymore): readers can
 * still get to see those texts, so it should be possible to change and remove them.
 */
export function getSelectableLanguages(value: TranslateableValue): Language[] {
    return [...new Set([...I18nController.shared.availableLanguages, ...value.languages])];
}

/**
 * The languages that get their own field, or only null when the text has no language.
 */
export function useListedLanguages(value: Readonly<Ref<TranslateableValue>>) {
    return computed<(Language | null)[]>(() => {
        const languages = value.value.languages;
        if (languages.length === 0) {
            return [null];
        }
        return getSelectableLanguages(value.value).filter(language => languages.includes(language));
    });
}
