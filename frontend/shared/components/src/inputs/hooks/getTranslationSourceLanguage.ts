import { I18nController } from '@stamhoofd/frontend-i18n/I18nController';
import type { TranslatedRichText } from '@stamhoofd/structures/TranslatedRichText.js';
import type { Language } from '@stamhoofd/types/Language';

import { getSelectableLanguages } from './useListedLanguages';

export function hasContent(value: TranslatedRichText, language: Language) {
    return !(value.getIfExists(language)?.isEmpty ?? true);
}

/**
 * The language a translation starts from: the interface language when it has content, otherwise the
 * first language that has content.
 *
 * In its own file, because the menu of every translatable input needs it and should not load the editor.
 */
export function getTranslationSourceLanguage(value: TranslatedRichText): Language | null {
    if (value.isDefault) {
        return null;
    }
    const languages = getSelectableLanguages(value).filter(language => hasContent(value, language));
    if (languages.length === 0) {
        return null;
    }
    return languages.includes($getLanguage()) ? $getLanguage() : languages[0];
}

export function getTranslationTargetLanguages(source: Language): Language[] {
    return I18nController.shared.availableLanguages.filter(language => language !== source);
}
