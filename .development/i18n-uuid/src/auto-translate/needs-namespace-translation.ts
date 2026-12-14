import type { Translations } from '../types/Translations.js';

/** A namespace inherits the default translation unless its Dutch wording differs. */
export function needsNamespaceTranslation(key: string, texts: Translations, defaults?: Translations) {
    if (!defaults) return true;
    if (!defaults.has(key)) throw new Error(`Missing default translation for ${key} in default namespace`);
    if (!texts.has(key)) throw new Error(`Missing default translation for ${key} in namespace`);
    return texts.get(key) !== defaults.get(key);
}
