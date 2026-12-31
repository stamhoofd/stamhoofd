import { I18nController } from '@stamhoofd/frontend-i18n/I18nController';
import type { TranslatedString } from '@stamhoofd/structures';
import type { TranslatedRichText } from '@stamhoofd/structures/TranslatedRichText.js';
import type { Language } from '@stamhoofd/types/Language';
import type { Ref } from 'vue';
import { computed } from 'vue';

export type TranslateableValue = TranslatedString | TranslatedRichText;

/**
 * The languages that get their own field, or only null when the text has no language.
 *
 * Also lists languages that are not available (anymore): readers can still get to see those texts, so it
 * should be possible to change and remove them.
 */
export function useListedLanguages(value: Readonly<Ref<TranslateableValue>>) {
    return computed<(Language | null)[]>(() => {
        if (value.value.isDefault) {
            return [null];
        }
        const languages = value.value.languages;
        const available = I18nController.shared.availableLanguages.filter(language => languages.includes(language));
        return [...available, ...languages.filter(language => !available.includes(language))];
    });
}
